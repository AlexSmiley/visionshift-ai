import io, os, secrets, threading
from fastapi import FastAPI, Request, HTTPException, Response
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image, UnidentifiedImageError
import numpy as np
import torch
from model import StyleNet

LOCAL_CLIENTS = {"127.0.0.1", "::1", "localhost", "testclient"}


def denial(method, path, headers, client_host):
    """POST /infer costs GPU time: require X-Access-Key == WORKER_ACCESS_KEY (16+ chars), or, with no key set,
    a request from this machine (or ALLOW_UNAUTHENTICATED=true behind a proxy that authenticates)."""
    if method != "POST" or path != "/infer":
        return None
    key = os.getenv("WORKER_ACCESS_KEY", "")
    if key:
        if len(key) < 16:
            return 503, "WORKER_ACCESS_KEY must be at least 16 characters"
        if not secrets.compare_digest(headers.get("x-access-key", "").encode(), key.encode()):
            return 401, "A valid X-Access-Key header is required"
        return None
    if os.getenv("ALLOW_UNAUTHENTICATED", "").lower() == "true" or client_host in LOCAL_CLIENTS:
        return None
    return 403, "Set WORKER_ACCESS_KEY on the worker to accept frames from other machines"


class AccessMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = {
                k.decode("latin-1").lower(): v.decode("latin-1")
                for k, v in scope.get("headers", [])
            }
            client = scope.get("client")
            refused = denial(scope["method"], scope["path"], headers, client[0] if client else None)
            if refused:
                await JSONResponse({"detail": refused[1]}, status_code=refused[0])(
                    scope, receive, send
                )
                return
        await self.app(scope, receive, send)


MAX_INFLIGHT = max(1, int(os.getenv("MAX_INFLIGHT", "2")))
slots = threading.BoundedSemaphore(MAX_INFLIGHT)
app = FastAPI()
app.add_middleware(AccessMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ORIGINS", "http://localhost:8080").split(","),
    allow_methods=["POST", "GET"],
    allow_headers=["Content-Type", "X-Access-Key"],
)
device = "cuda" if torch.cuda.is_available() else "cpu"
model = None
path = os.getenv("MODEL_PATH", "style.pt")
if os.path.isfile(path):
    model = StyleNet().to(device)
    model.load_state_dict(torch.load(path, map_location=device, weights_only=True))
    model.eval()


@app.get("/health")
def health():
    return {"ready": model is not None, "device": device}


@app.post("/infer")
async def infer(request: Request):
    if model is None:
        raise HTTPException(503, "Trained model required")
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > 5_000_000:
            raise HTTPException(413, "Frame too large")
    if not slots.acquire(blocking=False):
        raise HTTPException(429, "Worker busy, retry shortly")
    try:
        return Response(await run_in_threadpool(stylize, bytes(data)), media_type="image/jpeg")
    finally:
        slots.release()


def stylize(data):
    """CPU/GPU-bound work runs off the event loop so /health and uploads stay responsive."""
    try:
        im = Image.open(io.BytesIO(data))
        im.thumbnail((1280, 720))
        im = im.convert("RGB")
        size = im.size
    except (UnidentifiedImageError, OSError):
        raise HTTPException(400, "Invalid image")
    x = (
        torch.from_numpy(np.array(im.resize((256, 256))).copy())
        .permute(2, 0, 1)
        .float()
        .unsqueeze(0)
        .to(device)
        / 255
    )
    with torch.inference_mode():
        y = model(x)[0].permute(1, 2, 0).cpu().numpy()
    out = io.BytesIO()
    Image.fromarray((y.clip(0, 1) * 255).astype("uint8")).resize(size).save(out, format="JPEG")
    return out.getvalue()
