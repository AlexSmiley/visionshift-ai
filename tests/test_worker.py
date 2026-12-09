import importlib, io, sys
from pathlib import Path

import pytest
import torch
from PIL import Image

WORKER = Path(__file__).resolve().parents[1] / "worker"
sys.path.insert(0, str(WORKER))
from fastapi.testclient import TestClient  # noqa: E402
from model import StyleNet  # noqa: E402


@pytest.fixture
def worker(tmp_path, monkeypatch):
    weights = tmp_path / "style.pt"
    torch.save(StyleNet().state_dict(), weights)
    monkeypatch.setenv("MODEL_PATH", str(weights))
    for name in ("WORKER_ACCESS_KEY", "ALLOW_UNAUTHENTICATED", "MAX_INFLIGHT"):
        monkeypatch.delenv(name, raising=False)
    sys.modules.pop("main", None)
    return importlib.import_module("main")


def jpeg(size=(64, 48)):
    out = io.BytesIO()
    Image.new("RGB", size, (200, 80, 40)).save(out, format="JPEG")
    return out.getvalue()


def test_infer_returns_jpeg_of_input_size(worker):
    r = TestClient(worker.app).post("/infer", content=jpeg())
    assert r.status_code == 200 and r.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(r.content)).size == (64, 48)


def test_invalid_image_is_400(worker):
    assert TestClient(worker.app).post("/infer", content=b"not an image").status_code == 400


def test_remote_client_needs_key(worker, monkeypatch):
    remote = TestClient(worker.app, client=("203.0.113.9", 5000))
    assert remote.post("/infer", content=jpeg()).status_code == 403
    assert remote.get("/health").status_code == 200
    monkeypatch.setenv("WORKER_ACCESS_KEY", "k" * 20)
    assert remote.post("/infer", content=jpeg()).status_code == 401
    assert (
        remote.post("/infer", content=jpeg(), headers={"X-Access-Key": "wrong"}).status_code == 401
    )
    assert (
        remote.post("/infer", content=jpeg(), headers={"X-Access-Key": "k" * 20}).status_code == 200
    )


def test_short_key_is_rejected(worker, monkeypatch):
    monkeypatch.setenv("WORKER_ACCESS_KEY", "short")
    assert (
        TestClient(worker.app)
        .post("/infer", content=jpeg(), headers={"X-Access-Key": "short"})
        .status_code
        == 503
    )


def test_busy_worker_returns_429(worker):
    for _ in range(worker.MAX_INFLIGHT):
        worker.slots.acquire()
    try:
        assert TestClient(worker.app).post("/infer", content=jpeg()).status_code == 429
    finally:
        for _ in range(worker.MAX_INFLIGHT):
            worker.slots.release()
