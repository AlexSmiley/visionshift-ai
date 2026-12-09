const $ = (id) => document.getElementById(id),
  video = document.querySelector('video'),
  canvas = document.querySelector('canvas'),
  gl = canvas.getContext('webgl', { preserveDrawingBuffer: true });
const effects = [
  'Original',
  'Cartoon',
  'Sketch',
  'Thermal',
  'Night vision',
  'Cinematic',
  'Invert',
  'AI style',
];
function shader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
  return s;
}
const p = gl.createProgram();
gl.attachShader(
  p,
  shader(
    gl.VERTEX_SHADER,
    'attribute vec2 pos; varying vec2 uv; void main(){uv=vec2((pos.x+1.)/2.,(1.-pos.y)/2.);gl_Position=vec4(pos,0.,1.);}',
  ),
);
gl.attachShader(
  p,
  shader(
    gl.FRAGMENT_SHADER,
    `precision mediump float; varying vec2 uv; uniform sampler2D tex; uniform int mode; uniform float amount; uniform vec2 pixel; void main(){vec3 c=texture2D(tex,uv).rgb;float l=dot(c,vec3(.299,.587,.114));vec3 r=c;if(mode==1)r=floor(c*5.)/5.;if(mode==2){float e=length(c-texture2D(tex,uv+pixel).rgb);r=vec3(1.-clamp(e*4.,0.,1.));}if(mode==3)r=vec3(clamp(l*2.,0.,1.),1.-abs(l*2.-1.),1.-l);if(mode==4)r=vec3(l*.15,l,l*.2);if(mode==5)r=c*vec3(1.15,.95,.8);if(mode==6)r=1.-c;gl_FragColor=vec4(mix(c,r,amount),1.);
}`,
  ),
);
gl.linkProgram(p);
if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
gl.useProgram(p);
const b = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, b);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
const a = gl.getAttribLocation(p, 'pos');
gl.enableVertexAttribArray(a);
gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
const tex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, tex);
for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
  gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
  gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
let stream,
  raf,
  rec,
  pc,
  aiFrame,
  busy = false,
  generation = 0,
  last = 0;
const capture = document.createElement('canvas');
const ctx = capture.getContext('2d');
const status = (s) => ($('status').textContent = s);
async function infer() {
  busy = true;
  const g = generation;
  try {
    capture.width = video.videoWidth;
    capture.height = video.videoHeight;
    ctx.drawImage(video, 0, 0);
    const blob = await new Promise((r) => capture.toBlob(r, 'image/jpeg', 0.8));
    const response = await fetch($('worker').value + '/infer', {
      method: 'POST',
      body: blob,
      headers: $('workerKey').value ? { 'X-Access-Key': $('workerKey').value } : {},
      signal: AbortSignal.timeout(5000),
    });
    if (response.status === 429) return;
    if (!response.ok)
      throw Error(
        response.status === 401 || response.status === 403
          ? 'worker access key required or wrong'
          : await response.text(),
      );
    const frame = await createImageBitmap(await response.blob());
    if (g === generation) {
      aiFrame?.close();
      aiFrame = frame;
    } else frame.close();
  } catch (e) {
    status('AI unavailable: ' + e.message);
  } finally {
    busy = false;
  }
}
function draw(t) {
  if (!stream) return;
  raf = requestAnimationFrame(draw);
  if (!video.videoWidth) return;
  const mode = effects.indexOf($('effect').value);
  if (mode === 7 && !busy && t - last > 150) {
    last = t;
    infer();
  }
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    mode === 7 && aiFrame ? aiFrame : video,
  );
  gl.uniform1i(gl.getUniformLocation(p, 'mode'), mode);
  gl.uniform1f(gl.getUniformLocation(p, 'amount'), Number($('strength').value));
  gl.uniform2f(gl.getUniformLocation(p, 'pixel'), 1 / canvas.width, 1 / canvas.height);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
function stop() {
  generation++;
  cancelAnimationFrame(raf);
  if (rec?.state === 'recording') rec.stop();
  pc?.close();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  aiFrame?.close();
  aiFrame = null;
  status('Stopped');
}
$('start').onclick = async () => {
  stop();
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720 },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    raf = requestAnimationFrame(draw);
    status('Camera active');
  } catch (e) {
    status(e.message);
  }
};
$('stop').onclick = stop;
$('record').onclick = () => {
  if (rec?.state === 'recording') {
    rec.stop();
    return;
  }
  if (!stream) return;
  const output = canvas.captureStream(30),
    chunks = [];
  rec = new MediaRecorder(output);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    const url = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
    const a = document.createElement('a');
    a.href = url;
    a.download = rec.mimeType.includes('mp4') ? 'vision.mp4' : 'vision.webm';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    output.getTracks().forEach((t) => t.stop());
  };
  rec.start();
  status('Recording; click Record to finish');
};
$('share').onclick = async () => {
  if (!stream) return;
  pc?.close();
  pc = new RTCPeerConnection();
  canvas
    .captureStream(30)
    .getTracks()
    .forEach((t) => pc.addTrack(t));
  await pc.setLocalDescription(await pc.createOffer());
  pc.onicecandidate = () => {
    $('signal').value = JSON.stringify(pc.localDescription);
  };
  $('signal').value = JSON.stringify(pc.localDescription);
};
$('answer').onclick = async () => {
  try {
    await pc.setRemoteDescription(JSON.parse($('signal').value));
    status('Remote answer applied');
  } catch (e) {
    status(e.message);
  }
};
window.addEventListener('pagehide', stop);

const savedKey = sessionStorage.getItem('workerKey');
if (savedKey) $('workerKey').value = savedKey;
$('workerKey').addEventListener('change', (e) =>
  sessionStorage.setItem('workerKey', e.target.value),
);
