import { N, makePlate, DRIVE_POINTS, computeGamma, responseCurve, resonances } from './plate.js?v=7';
import { Sand, Renderer } from './sand.js?v=7';
import { AudioEngine, toneHarmonics, noteName } from './audio.js?v=7';

const $ = (id) => document.getElementById(id);
const FMIN = 20, FMAX = 6000;

const S = {
  source: 'tone', freq: 0, wave: 'sine', sweep: false, hear: true, volume: 0.35,
  shape: 'square', drive: 'center', power: 6, Q: 40, count: 45000,
  map: false, paused: false, sens: 1.5, sensFile: 1,
  // auto-gain per source: on for live sound so every frequency shows a figure
  auto: { tone: false, mic: true, file: true },
  micDrive: 'full', fresh: true,
};

const audio = new AudioEngine();
const sand = new Sand(120000);
const renderer = new Renderer($('plate'));
const G = new Float32Array(N * N);
const Gnew = new Float32Array(N * N);
let plate, curve, info = { dom: null, peak: 0 }, lastKey = '', livePeaks = [], liveSpec = null, binHz = 0;
let sweepDir = 1;

// ---------------------------------------------------------------- plate setup
const CURVE_F = Array.from({ length: 420 }, (_, i) => 30 * Math.pow(FMAX / 30, i / 419));

function buildPlate() {
  plate = makePlate(S.shape);
  plate.setDrive(DRIVE_POINTS[S.shape][S.drive]);
  curve = responseCurve(plate, S.Q, CURVE_F);
  buildChips();
  lastKey = '';
}

function buildChips() {
  const list = resonances(plate).slice(0, 60);
  const box = $('chips');
  box.textContent = '';
  for (const md of list) {
    const b = document.createElement('button');
    b.textContent = plate.label(md);
    const sp = document.createElement('span');
    sp.textContent = `${md.f < 1000 ? md.f.toFixed(0) : (md.f / 1000).toFixed(2) + 'k'} Hz`;
    b.append(sp);
    b.title = `${plate.describe(md)} at ${md.f.toFixed(1)} Hz`;
    b.addEventListener('click', () => { setSource('tone'); setFreq(md.f); setSweep(false); });
    b._mode = md;
    box.append(b);
  }
  $('resHint').textContent = S.drive === 'center'
    ? 'only modes that move at the centre'
    : 'modes this drive point can excite';
}

// ---------------------------------------------------------------- controls
const toSlider = (f) => Math.round((1000 * Math.log(f / FMIN)) / Math.log(FMAX / FMIN));
const fromSlider = (v) => FMIN * Math.pow(FMAX / FMIN, v / 1000);

function setFreq(f, fromSliderInput = false) {
  S.freq = Math.min(FMAX, Math.max(FMIN, f));
  if (document.activeElement !== $('freqNum')) $('freqNum').value = S.freq.toFixed(S.freq < 100 ? 2 : 1);
  if (!fromSliderInput) $('freqSlider').value = toSlider(S.freq);
  updateTone();
}

// Browsers only allow audio after a user gesture, so the tone starts on the first
// click, tap or key press anywhere on the page and then follows every change.
let unlocked = false;
const unlock = (e) => {
  if (unlocked) return;
  unlocked = true;
  if (e.target && e.target.id === 'hear') return; // its own change handler decides
  updateTone();
};
['pointerdown', 'keydown', 'touchstart'].forEach((ev) => window.addEventListener(ev, unlock, { capture: true }));

function updateTone() {
  if (!unlocked) return;
  if (!audio.ctx && !S.hear) return;
  audio.setTone({ on: S.source === 'tone' && S.hear, freq: S.freq, wave: S.wave, volume: S.volume });
}

function setSweep(on) { S.sweep = on; $('sweep').checked = on; }

function seg(name, value) {
  document.querySelectorAll(`.seg[data-name="${name}"] button`).forEach((b) => b.classList.toggle('on', b.dataset.value === value));
}

async function setSource(src) {
  S.source = src;
  seg('source', src);
  document.querySelectorAll('.src').forEach((el) => (el.hidden = el.dataset.src !== src));
  $('auto').checked = S.auto[src];
  if (src !== 'mic') audio.stopMic(), ($('micBtn').textContent = 'Start microphone');
  if (src !== 'file') audio.stopFile(), ($('filePlay').textContent = 'Play');
  updateTone();
  lastKey = '';
}

document.querySelectorAll('.seg').forEach((sg) => {
  sg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const v = b.dataset.value, name = sg.dataset.name;
    if (name === 'source') return setSource(v);
    seg(name, v);
    if (name === 'wave') { S.wave = v; updateTone(); }
    if (name === 'micDrive') { S.micDrive = v; notePitch = 0; }
    if (name === 'shape') { S.shape = v; buildPlate(); sand.sprinkle(S.count, S.shape); fit(); }
    if (name === 'drive') { S.drive = v; buildPlate(); }
  });
});

$('freqSlider').addEventListener('input', (e) => { setSweep(false); setFreq(fromSlider(+e.target.value), true); });
$('freqNum').addEventListener('change', (e) => { const f = parseFloat(e.target.value); if (f > 0) { setSweep(false); setFreq(f); } });
$('freqNum').addEventListener('blur', () => setFreq(S.freq));
document.querySelectorAll('[data-nudge]').forEach((b) => b.addEventListener('click', () => {
  const n = b.dataset.nudge;
  setSweep(false);
  setFreq(n === 'oct+' ? S.freq * 2 : n === 'oct-' ? S.freq / 2 : S.freq + parseFloat(n));
}));
$('sweep').addEventListener('change', (e) => (S.sweep = e.target.checked));
$('hear').addEventListener('change', (e) => { S.hear = e.target.checked; if (S.hear) audio.ensure(); updateTone(); });
$('volume').addEventListener('input', (e) => { S.volume = +e.target.value; updateTone(); });

$('micBtn').addEventListener('click', async () => {
  if (audio.micSrc) { audio.stopMic(); $('micBtn').textContent = 'Start microphone'; return; }
  try {
    await audio.startMic();
    $('micBtn').textContent = 'Stop microphone';
  } catch (err) {
    $('micPitch').textContent = 'Microphone blocked. Allow it in your browser’s site settings, then try again.';
  }
});
$('sens').addEventListener('input', (e) => (S.sens = +e.target.value));
$('fresh').addEventListener('change', (e) => (S.fresh = e.target.checked));
$('sensFile').addEventListener('input', (e) => (S.sensFile = +e.target.value));
$('fileIn').addEventListener('change', async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $('fileName').textContent = f.name;
  try {
    await audio.playFile(f);
    $('filePlay').disabled = false;
    $('filePlay').textContent = 'Pause';
  } catch {
    $('fileName').textContent = `Couldn’t play ${f.name}. Try an MP3, WAV, OGG or M4A file.`;
  }
});
$('filePlay').addEventListener('click', () => { $('filePlay').textContent = audio.toggleFile() ? 'Pause' : 'Play'; });

const outs = () => {
  $('powerOut').textContent = S.power.toFixed(1) + '×';
  $('qOut').textContent = S.Q;
  $('countOut').textContent = S.count.toLocaleString();
};
$('power').addEventListener('input', (e) => { S.power = +e.target.value; outs(); });
$('q').addEventListener('input', (e) => { S.Q = +e.target.value; curve = responseCurve(plate, S.Q, CURVE_F); outs(); });
$('count').addEventListener('input', (e) => { S.count = +e.target.value; sand.resize(S.count, S.shape); outs(); });
$('sprinkle').addEventListener('click', () => sand.sprinkle(S.count, S.shape));
$('pause').addEventListener('click', togglePause);
$('map').addEventListener('change', (e) => (S.map = e.target.checked));
$('auto').addEventListener('change', (e) => { S.auto[S.source] = e.target.checked; lastKey = ''; });
$('snap').addEventListener('click', () => {
  $('plate').toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `cymatics-${S.shape}-${S.source === 'tone' ? S.freq.toFixed(0) + 'Hz' : S.source}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
});
function togglePause() { S.paused = !S.paused; $('pause').textContent = S.paused ? 'Resume' : 'Pause'; }

window.addEventListener('keydown', (e) => {
  if (e.target.matches('input[type=number], input[type=text]')) return;
  const k = e.key;
  if (k === ' ') { e.preventDefault(); togglePause(); }
  else if (k === 'r' || k === 'R') sand.sprinkle(S.count, S.shape);
  else if (k === 'm' || k === 'M') { S.map = !S.map; $('map').checked = S.map; }
  else if (S.source === 'tone' && k.startsWith('Arrow')) {
    if (e.target.matches('input[type=range]')) return;
    e.preventDefault(); setSweep(false);
    const step = e.shiftKey ? 10 : 1;
    if (k === 'ArrowUp') setFreq(S.freq + step);
    if (k === 'ArrowDown') setFreq(S.freq - step);
    if (k === 'ArrowRight') setFreq(S.freq * Math.pow(2, 1 / 12));
    if (k === 'ArrowLeft') setFreq(S.freq / Math.pow(2, 1 / 12));
  }
});

// ---------------------------------------------------------------- spectrum panel
const sc = $('spectrum'), sx = sc.getContext('2d');
const fx = (f, w) => (Math.log(f / 30) / Math.log(FMAX / 30)) * w;
sc.addEventListener('click', (e) => {
  const r = sc.getBoundingClientRect();
  const f = 30 * Math.pow(FMAX / 30, (e.clientX - r.left) / r.width);
  // snap to a nearby resonance if one is close
  let best = f, bd = 0.012;
  for (const md of resonances(plate)) {
    const d = Math.abs(Math.log(md.f / f));
    if (d < bd) { bd = d; best = md.f; }
  }
  setSource('tone'); setSweep(false); setFreq(best);
});

function drawSpectrum() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const w = sc.clientWidth * dpr, h = sc.clientHeight * dpr;
  if (sc.width !== w || sc.height !== h) { sc.width = w; sc.height = h; }
  sx.clearRect(0, 0, w, h);
  const pad = 16 * dpr, ph = h - pad;
  // grid
  sx.font = `${10 * dpr}px system-ui, sans-serif`;
  sx.fillStyle = '#6c6a64';
  sx.strokeStyle = '#23262c';
  sx.lineWidth = dpr;
  for (const f of [50, 100, 200, 500, 1000, 2000, 5000]) {
    const x = fx(f, w);
    sx.beginPath(); sx.moveTo(x, 0); sx.lineTo(x, ph); sx.stroke();
    sx.fillText(f >= 1000 ? f / 1000 + 'k' : f, x + 3 * dpr, h - 4 * dpr);
  }
  // plate response (log scale)
  sx.beginPath();
  for (let i = 0; i < CURVE_F.length; i++) {
    const v = Math.max(0, Math.min(1, (Math.log10(curve[i] + 1e-4) + 2.2) / 2.4));
    const x = fx(CURVE_F[i], w), y = ph - v * (ph - 6 * dpr);
    i ? sx.lineTo(x, y) : sx.moveTo(x, y);
  }
  sx.strokeStyle = '#6fb7c9'; sx.lineWidth = 1.4 * dpr; sx.stroke();
  sx.lineTo(w, ph); sx.lineTo(0, ph); sx.closePath();
  sx.fillStyle = 'rgba(111,183,201,0.08)'; sx.fill();

  if (S.source !== 'tone' && liveSpec) {
    sx.beginPath();
    let started = false;
    for (let i = 2; i < liveSpec.length; i++) {
      const f = i * binHz;
      if (f < 30) continue;
      if (f > FMAX) break;
      const v = Math.max(0, Math.min(1, (liveSpec[i] + 100) / 80));
      const x = fx(f, w), y = ph - v * (ph - 6 * dpr);
      started ? sx.lineTo(x, y) : (sx.moveTo(x, y), (started = true));
    }
    sx.strokeStyle = 'rgba(240,182,90,0.85)'; sx.lineWidth = dpr; sx.stroke();
    for (const p of livePeaks) {
      const x = fx(p.f, w);
      sx.fillStyle = '#f0b65a';
      sx.fillRect(x - dpr, 0, 2 * dpr, 6 * dpr * Math.min(1.5, p.a + 0.3));
    }
  } else {
    const hs = toneHarmonics(S.freq, S.wave);
    hs.forEach((p, i) => {
      const x = fx(p.f, w);
      sx.strokeStyle = i ? 'rgba(240,182,90,0.4)' : '#f0b65a';
      sx.lineWidth = (i ? 1 : 2) * dpr;
      sx.beginPath(); sx.moveTo(x, 0); sx.lineTo(x, ph); sx.stroke();
    });
  }
}

// ---------------------------------------------------------------- layout
function fit() {
  const wrap = $('plateWrap');
  const px = wrap.clientWidth * Math.min(devicePixelRatio || 1, 2);
  renderer.resize(px, S.shape);
}
new ResizeObserver(fit).observe($('plateWrap'));

// ---------------------------------------------------------------- pitch tracking (mic)
// Median of the last few pitch readings, so one noisy frame can't change the figure.
// A new note is one that stays more than ~3% away from the old one for several frames;
// with "fresh sand" on, the plate is re-sprinkled so the same note always starts from
// the same evenly spread sand and so ends in the same figure.
const pitchHist = [];
let notePitch = 0, noteAway = 0;
function trackPitch(p, a) {
  if (!(p > 0)) { pitchHist.length = 0; return []; }
  pitchHist.push(p);
  if (pitchHist.length > 9) pitchHist.shift();
  const sorted = [...pitchHist].sort((x, y) => x - y);
  const med = sorted[sorted.length >> 1];
  if (!notePitch || Math.abs(Math.log(med / notePitch)) > 0.03) {
    if (++noteAway >= 6 || !notePitch) {
      notePitch = med; noteAway = 0;
      if (S.fresh) sand.sprinkle(S.count, S.shape);
    }
  } else {
    noteAway = 0;
    notePitch += (med - notePitch) * 0.2;
  }
  return [{ f: notePitch, a: Math.max(a, 0.5) }];
}

// ---------------------------------------------------------------- driving the plate
/**
 * Plate response to the given force peaks. With auto-gain on, the drive is scaled so the
 * strongest point on the plate reaches the chosen drive strength, like turning up the
 * amplifier until the sand moves. The shape of the vibration is untouched: away from a
 * resonance it is the plate's real forced response, a mix of the nearby modes.
 */
function drivePlate(peaks, out) {
  if (!S.auto[S.source]) return computeGamma(plate, peaks, S.Q, S.power, out);
  if (!peaks.length) { out.fill(0); return { dom: null, peak: 0 }; }
  const top = Math.max(...peaks.map((p) => p.a));
  const rel = peaks.map((p) => ({ f: p.f, a: p.a / top }));
  const res = computeGamma(plate, rel, S.Q, 1, out);
  if (res.peak > 1e-9) {
    const k = S.power / res.peak;
    for (let q = 0; q < out.length; q++) out[q] *= k;
  }
  return { dom: res.dom, peak: res.peak > 1e-9 ? S.power : 0 };
}

// ---------------------------------------------------------------- main loop
let last = performance.now(), specTick = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (S.source === 'tone' && S.sweep && !S.paused) {
    let f = S.freq * Math.pow(2, (sweepDir * dt) / 14); // one octave every 14 s
    if (f > 3000) { f = 3000; sweepDir = -1; }
    if (f < 60) { f = 60; sweepDir = 1; }
    setFreq(f);
  }

  let peaks;
  if (S.source === 'tone') {
    peaks = toneHarmonics(S.freq, S.wave);
    const key = `${S.freq}|${S.wave}|${S.Q}|${S.power}|${S.shape}|${S.drive}`;
    const key2 = key + '|' + S.auto.tone;
    if (key2 !== lastKey) {
      info = drivePlate(peaks, G);
      lastKey = key2;
    }
  } else {
    const live = S.source === 'mic' ? !!audio.micSrc : audio.filePlaying;
    const sens = S.source === 'mic' ? S.sens : S.sensFile;
    // with auto-gain the sensitivity slider sets the noise gate instead of the loudness
    const gate = S.auto[S.source] ? -48 - 9 * sens : -200;
    const r = live ? audio.analyse(sens, gate) : { peaks: [], level: 0, spec: null };
    livePeaks = r.peaks; liveSpec = r.spec; binHz = r.binHz;
    if (S.source === 'mic' && S.micDrive === 'pitch') livePeaks = trackPitch(r.pitch, r.pitchA);
    $('micLevel').style.width = `${(r.level * 100).toFixed(0)}%`;
    peaks = livePeaks;
    const res = drivePlate(peaks, Gnew);
    // the plate's vibration builds and decays over a few cycles, so smooth it slightly
    for (let q = 0; q < G.length; q++) G[q] += (Gnew[q] - G[q]) * 0.35;
    info = { dom: res.dom, peak: res.peak };
    if (S.source === 'mic') {
      $('micPitch').textContent = !audio.micSrc ? '—'
        : peaks.length ? `${S.micDrive === 'pitch' ? 'Your pitch' : 'Strongest'}: ${peaks[0].f.toFixed(1)} Hz · ${noteName(peaks[0].f)}` : 'Listening…';
    }
  }

  if (!S.paused) {
    // fixed sub-steps keep the sand's behaviour the same at any frame rate
    const steps = Math.max(1, Math.round(dt * 60));
    for (let i = 0; i < steps; i++) sand.step(G, Math.min(dt / steps, 1 / 60), S.shape);
  }
  renderer.draw(sand, G, S.map);

  // HUD
  const f = S.source === 'tone' ? S.freq : livePeaks[0]?.f;
  $('hudFreq').textContent = f ? `${f.toFixed(f < 100 ? 2 : 1)} Hz` : S.source === 'mic' ? 'Microphone' : 'Audio file';
  $('hudNote').textContent = f ? noteName(f) : '';
  $('hudMode').textContent = info.dom && info.peak > 1 ? plate.describe(info.dom) : info.peak > 0.05 ? 'between resonances: too weak to move sand' : '';
  $('hudGamma').innerHTML = `peak Γ ${info.peak.toFixed(2)}<br>${info.peak > 1 ? 'sand is bouncing' : 'sand is resting'}`;

  if (S.source !== 'tone' || (specTick++ & 3) === 0) drawSpectrum();
  document.querySelectorAll('#chips button').forEach((b) => b.classList.toggle('on', S.source === 'tone' && Math.abs(b._mode.f - S.freq) < 0.05));
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- start
buildPlate();
outs();
const firstRes = resonances(plate);
setFreq(firstRes[Math.min(9, firstRes.length - 1)].f);
fit();
sand.sprinkle(S.count, S.shape);
requestAnimationFrame(frame);

// handle for debugging from the browser console
window.cymatics = { audio, state: S };
