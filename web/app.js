const $ = (id) => document.getElementById(id),
  video = document.querySelector('video'),
  canvas = $('output'),
  scene = $('scene');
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
const AI = 7;
const VERTEX =
  'attribute vec2 pos; varying vec2 uv; void main(){uv=vec2((pos.x+1.)/2.,(1.-pos.y)/2.);gl_Position=vec4(pos,0.,1.);}';
const FRAGMENT = `precision mediump float; varying vec2 uv; uniform sampler2D tex; uniform int mode; uniform float amount; uniform vec2 pixel; void main(){vec3 c=texture2D(tex,uv).rgb;float l=dot(c,vec3(.299,.587,.114));vec3 r=c;if(mode==1)r=floor(c*5.)/5.;if(mode==2){float e=length(c-texture2D(tex,uv+pixel).rgb);r=vec3(1.-clamp(e*4.,0.,1.));}if(mode==3)r=vec3(clamp(l*2.,0.,1.),1.-abs(l*2.-1.),1.-l);if(mode==4)r=vec3(l*.15,l,l*.2);if(mode==5)r=c*vec3(1.15,.95,.8);if(mode==6)r=1.-c;gl_FragColor=vec4(mix(c,r,amount),1.);
}`;
function say(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

/** Sets up the effect shader on a canvas and returns a function that draws one filtered picture. */
function createFilter(target) {
  const gl = target.getContext('webgl', { preserveDrawingBuffer: true });
  if (!gl) throw Error('This browser has WebGL turned off, so effects cannot run.');
  const p = gl.createProgram();
  for (const [type, src] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(p, 'pos');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  const at = (name) => gl.getUniformLocation(p, name);
  const [mode, amount, pixel] = [at('mode'), at('amount'), at('pixel')];
  return (source, effect, strength) => {
    gl.viewport(0, 0, target.width, target.height);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.uniform1i(mode, effect);
    gl.uniform1f(amount, strength);
    gl.uniform2f(pixel, 1 / target.width, 1 / target.height);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

/** A sample picture, so every effect can be judged before the camera is on. */
function paintScene() {
  const g = scene.getContext('2d');
  const fill = (stops, y0, y1) => {
    const paint = g.createLinearGradient(0, y0, 0, y1);
    stops.forEach((color, i) => paint.addColorStop(i / (stops.length - 1), color));
    return paint;
  };
  g.fillStyle = fill(['#1d3c78', '#6d8fc7', '#f3b98b', '#f7dca8'], 0, 470);
  g.fillRect(0, 0, 1280, 720);
  g.fillStyle = '#fff3cf';
  g.beginPath();
  g.arc(900, 330, 62, 0, 7);
  g.fill();
  const ridge = (base, height, seed, paint) => {
    g.fillStyle = paint;
    g.beginPath();
    g.moveTo(0, 720);
    for (let x = 0; x <= 1280; x += 8)
      g.lineTo(
        x,
        base -
          height *
            (0.5 +
              0.3 * Math.sin(x / 170 + seed) +
              0.2 * Math.sin(x / 61 + seed * 2.3) +
              0.06 * Math.sin(x / 17 + seed * 5)),
      );
    g.lineTo(1280, 720);
    g.fill();
  };
  ridge(470, 210, 1.2, fill(['#8a93c4', '#c9a6a8'], 260, 470));
  ridge(500, 150, 3.9, fill(['#4c6d8f', '#6f8f8f'], 350, 520));
  g.fillStyle = fill(['#f2c79a', '#3d7f9d', '#17465f'], 480, 720);
  g.fillRect(0, 490, 1280, 230);
  g.fillStyle = 'rgba(255,240,205,.55)';
  for (let i = 0; i < 26; i++)
    g.fillRect(900 - 70 + 40 * Math.sin(i * 2.1), 498 + i * 8, 60 + (i % 5) * 18, 2);
  ridge(735, 120, 6.4, fill(['#2f6b3f', '#143a26'], 600, 720));
  // a small house on the near shore
  g.fillStyle = '#d9574a';
  g.beginPath();
  g.moveTo(236, 560);
  g.lineTo(330, 490);
  g.lineTo(424, 560);
  g.fill();
  g.fillStyle = '#f4ead6';
  g.fillRect(254, 560, 152, 100);
  g.fillStyle = '#29506e';
  g.fillRect(276, 584, 34, 34);
  g.fillRect(350, 584, 34, 34);
  g.fillStyle = '#7b4a2e';
  g.fillRect(316, 604, 28, 56);
  for (const [x, y, s] of [
    [120, 650, 1.1],
    [182, 665, 0.8],
    [480, 668, 0.9],
    [1120, 640, 1.3],
    [1200, 660, 1],
  ]) {
    g.fillStyle = '#1f5a38';
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.moveTo(x, y - (150 - k * 30) * s);
      g.lineTo(x - (26 + k * 12) * s, y - (90 - k * 34) * s);
      g.lineTo(x + (26 + k * 12) * s, y - (90 - k * 34) * s);
      g.fill();
    }
  }
}

let stream,
  raf,
  rec,
  pc,
  aiFrame,
  busy = false,
  generation = 0,
  last = 0,
  thumbed = 0,
  effect = 1;
const capture = document.createElement('canvas');
const ctx = capture.getContext('2d');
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
          ? 'the worker needs a valid access key.'
          : await response.text(),
      );
    const frame = await createImageBitmap(await response.blob());
    if (g === generation) {
      aiFrame?.close();
      aiFrame = frame;
      say('AI style running', 'live');
    } else frame.close();
  } catch (e) {
    say(
      'AI style unavailable: ' +
        (e instanceof TypeError ? 'no worker answers at that address.' : e.message),
      'error',
    );
  } finally {
    busy = false;
  }
}

let render, renderThumb;
const small = document.createElement('canvas');
small.width = 240;
small.height = 135;
const thumbs = [];

function drawThumbs(source) {
  for (const [mode, g] of thumbs) {
    renderThumb(source, mode, 1);
    g.drawImage(small, 0, 0);
  }
}
function paint(source, width, height) {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
    $('factSize').textContent = width + ' × ' + height;
  }
  render(source, effect, Number($('strength').value));
}
/** Shows the sample picture while the camera is off. */
function idle() {
  paint(scene, scene.width, scene.height);
  drawThumbs(scene);
}
function draw(t) {
  if (!stream) return;
  raf = requestAnimationFrame(draw);
  if (!video.videoWidth) return;
  if (effect === AI && !busy && t - last > 150) {
    last = t;
    infer();
  }
  paint(effect === AI && aiFrame ? aiFrame : video, video.videoWidth, video.videoHeight);
  if (t - thumbed > 400) {
    thumbed = t;
    drawThumbs(video);
  }
}
function choose(index) {
  effect = index;
  [...$('grid').children].forEach((b, i) => b.setAttribute('aria-pressed', i === index));
  $('factEffect').textContent = effects[index];
  $('ai').hidden = index !== AI;
  if (stream) say('Camera on', 'live');
  else idle();
}

/* ---------- camera ---------- */
function showCamera(on) {
  video.hidden = !on;
  scene.hidden = on;
  $('camera').textContent = on ? 'Stop camera' : 'Start camera';
  $('record').disabled = $('share').disabled = !on;
  $('caption').textContent = on
    ? 'Drag across the picture to move the divider. Recordings contain only the changed picture.'
    : 'Sample picture. Drag across it to compare, or start the camera to use your own.';
}
function stop() {
  generation++;
  cancelAnimationFrame(raf);
  if (rec?.state === 'recording') rec.stop();
  pc?.close();
  pc = null;
  $('answer').disabled = true;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  video.srcObject = null;
  aiFrame?.close();
  aiFrame = null;
  showCamera(false);
  say('Camera off');
  idle();
}
async function start() {
  $('camera').disabled = true;
  say('Waiting for the camera…');
  try {
    if (!navigator.mediaDevices) throw Error('Open this page over HTTPS to use the camera.');
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720 },
      audio: false,
    });
    video.srcObject = stream;
    await video.play();
    showCamera(true);
    raf = requestAnimationFrame(draw);
    say('Camera on', 'live');
  } catch (e) {
    stop();
    say(
      e.name === 'NotAllowedError'
        ? 'Camera blocked. Allow it in your browser settings, then start again.'
        : e.name === 'NotFoundError'
          ? 'No camera found. Connect one, then start again.'
          : e.message,
      'error',
    );
  } finally {
    $('camera').disabled = false;
  }
}
$('camera').onclick = () => (stream ? stop() : start());

/* ---------- recording and sharing ---------- */
$('record').onclick = () => {
  if (rec?.state === 'recording') return rec.stop();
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
    $('record').textContent = 'Record';
    if (stream) say('Recording saved', 'live');
  };
  rec.start();
  $('record').textContent = 'Finish recording';
  say('Recording', 'live');
};
$('share').onclick = async () => {
  if (!stream) return;
  pc?.close();
  pc = new RTCPeerConnection();
  canvas
    .captureStream(30)
    .getTracks()
    .forEach((t) => pc.addTrack(t));
  const peer = pc;
  const show = () => ($('signal').value = JSON.stringify(peer.localDescription));
  peer.onicecandidate = show;
  await peer.setLocalDescription(await peer.createOffer());
  show();
  $('answer').disabled = false;
};
$('answer').onclick = async () => {
  try {
    await pc.setRemoteDescription(JSON.parse($('signal').value));
    say('Answer applied', 'live');
  } catch (e) {
    say(
      e instanceof SyntaxError ? 'That is not a valid answer. Paste the whole text.' : e.message,
      'error',
    );
  }
};
window.addEventListener('pagehide', stop);

const savedKey = sessionStorage.getItem('workerKey');
if (savedKey) $('workerKey').value = savedKey;
$('workerKey').addEventListener('change', (e) =>
  sessionStorage.setItem('workerKey', e.target.value),
);

/* ---------- controls ---------- */
const cut = (percent) => {
  $('split').value = percent;
  $('frame').style.setProperty('--cut', percent + '%');
};
const drag = (e) => {
  if (e.type === 'pointermove' && !e.buttons) return;
  const box = $('frame').getBoundingClientRect();
  cut(Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100)));
};
$('frame').addEventListener('pointerdown', (e) => {
  $('frame').setPointerCapture(e.pointerId);
  drag(e);
});
$('frame').addEventListener('pointermove', drag);
$('split').oninput = () => cut($('split').value);
$('strength').oninput = () => {
  $('strengthText').textContent = Math.round($('strength').value * 100) + '%';
  if (!stream) idle();
};
effects.forEach((name, i) => {
  const button = document.createElement('button');
  button.className = i === AI ? 'effect ai' : 'effect';
  if (i !== AI) {
    const view = document.createElement('canvas');
    view.width = small.width;
    view.height = small.height;
    button.append(view);
    thumbs.push([i, view.getContext('2d')]);
  }
  const label = document.createElement('span');
  label.textContent = name;
  button.append(label);
  button.onclick = () => choose(i);
  $('grid').append(button);
});

/* Focus follows the pointer, as in Hyprland */
const focusTile = (event) => {
  const tile = event.target instanceof Element && event.target.closest('.tile');
  if (!tile) return;
  document.querySelectorAll('.tile.on').forEach((other) => other.classList.remove('on'));
  tile.classList.add('on');
};
document.addEventListener('pointerover', focusTile);
document.addEventListener('focusin', focusTile);

try {
  render = createFilter(canvas);
  renderThumb = createFilter(small);
  paintScene();
  showCamera(false);
  choose(effect);
} catch (e) {
  $('camera').disabled = true;
  say(e.message, 'error');
}
