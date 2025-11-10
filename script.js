const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');

const stats = document.getElementById('stats');
const toggleBtn = document.getElementById('toggle');
const stepBtn = document.getElementById('step');
const resetBtn = document.getElementById('reset');
const gravitySlider = document.getElementById('gravity');
const speedSlider = document.getElementById('speed');

const r1Slider = document.getElementById('r1');
const r2Slider = document.getElementById('r2');
const m1Slider = document.getElementById('m1');
const m2Slider = document.getElementById('m2');
const dampingSlider = document.getElementById('damping');
const trailLenSlider = document.getElementById('trailLen');
const trailColorInput = document.getElementById('trailColor');
const bob1ColorInput = document.getElementById('bob1Color');
const bob2ColorInput = document.getElementById('bob2Color');
const trailModeSelect = document.getElementById('trailMode');

const presetSelect = document.getElementById('presetSelect');
const savePresetBtn = document.getElementById('savePreset');
const deletePresetBtn = document.getElementById('deletePreset');
const controlsEl = document.getElementById('controls');
const controlsToggle = document.getElementById('controlsToggle');
const dampingToggle = document.getElementById('dampingToggle');
const dampingModeSelect = document.getElementById('dampingMode');
const damping1Slider = document.getElementById('damping1');
const damping2Slider = document.getElementById('damping2');

// Pendulum parameters
let r1 = parseFloat(r1Slider?.value ?? 150), r2 = parseFloat(r2Slider?.value ?? 150);
let m1 = parseFloat(m1Slider?.value ?? 10), m2 = parseFloat(m2Slider?.value ?? 10);
let a1 = Math.PI / 2, a2 = Math.PI / 2;
let a1_v = 0, a2_v = 0;
let g = parseFloat(gravitySlider.value);
let running = true;

const originX = canvas.width / 2;
const originY = 200;

const trail = [];
let maxTrailLength = parseInt(trailLenSlider?.value ?? '150', 10);

// timeScale kept at 60 to match previous visual speed (pre-refactor).
let timeScale = 60;
let speedMultiplier = parseFloat(speedSlider?.value ?? '1');
let damping = parseFloat(dampingSlider?.value ?? '0.999');

let trailColor = trailColorInput?.value ?? '#00ffff';
let bob1Color = bob1ColorInput?.value ?? '#00ffff';
let bob2Color = bob2ColorInput?.value ?? '#00ffff';
let trailMode = trailModeSelect?.value ?? 'fade';

// damping enabled state (controlled by toggle button)
let dampingEnabled = true;

let lastTime = performance.now();

// Dragging
let dragging = false;
let draggingBob = null; // 1 or 2
let recentAngles = []; // {angle, t}
let wasRunningDuringDrag = false;

// Presets storage key
const PRESET_KEY = 'double-pendulum-presets-v1';

// helper: compute current bob positions
function computePositions() {
  const x1 = originX + r1 * Math.sin(a1);
  const y1 = originY + r1 * Math.cos(a1);
  const x2 = x1 + r2 * Math.sin(a2);
  const y2 = y1 + r2 * Math.cos(a2);
  return { x1, y1, x2, y2 };
}

// --- Simulation update ---
function update() {
  const now = performance.now();
  const rawDt = (now - lastTime) / 1000;
  lastTime = now;

  // clamp the raw frame dt to avoid huge jumps, then apply time scale
  const safeRawDt = Math.min(rawDt, 0.05); // max 50ms raw frame
  if (running) {
    const dt = safeRawDt * timeScale * speedMultiplier;
    stepPhysics(dt);
  }

  draw();
  requestAnimationFrame(update);
}

function stepPhysics(dt) {
  // Angular accelerations
  const num1 = -g * (2 * m1 + m2) * Math.sin(a1);
  const num2 = -m2 * g * Math.sin(a1 - 2 * a2);
  const num3 = -2 * Math.sin(a1 - a2) * m2 * (a2_v ** 2 * r2 + a1_v ** 2 * r1 * Math.cos(a1 - a2));
  const EPS = 1e-6;
  let den = r1 * (2 * m1 + m2 - m2 * Math.cos(2 * a1 - 2 * a2));
  if (Math.abs(den) < EPS) den = Math.sign(den) * EPS || EPS;
  const a1_a = (num1 + num2 + num3) / den;

  const num4 = 2 * Math.sin(a1 - a2);
  const num5 = a1_v ** 2 * r1 * (m1 + m2);
  const num6 = g * (m1 + m2) * Math.cos(a1);
  const num7 = a2_v ** 2 * r2 * m2 * Math.cos(a1 - a2);
  let den2 = r2 * (2 * m1 + m2 - m2 * Math.cos(2 * a1 - 2 * a2));
  if (Math.abs(den2) < EPS) den2 = Math.sign(den2) * EPS || EPS;
  const a2_a = (num4 * (num5 + num6 + num7)) / den2;

  // Integrate motion (explicit Euler)
  a1_v += a1_a * dt;
  a2_v += a2_a * dt;
  a1 += a1_v * dt;
  a2 += a2_v * dt;

  // Damping
  // Apply damping according to selected mode and enabled toggle
  const mode = dampingModeSelect ? dampingModeSelect.value : 'global';
  if (dampingEnabled) {
    if (mode === 'global') {
      a1_v *= damping;
      a2_v *= damping;
    } else if (mode === 'per-bob') {
      const d1 = parseFloat(damping1Slider?.value ?? damping);
      const d2 = parseFloat(damping2Slider?.value ?? damping);
      a1_v *= d1;
      a2_v *= d2;
    } else if (mode === 'exponential') {
      // exponential decay: v *= exp(-k * dt), approximate with pow
      const k = 1 - damping; // map damping slider (close to 1) to small k
      const factor = Math.exp(-k * dt * 60);
      a1_v *= factor;
      a2_v *= factor;
    }
  }

  // Clamp angular velocities to avoid blowups
  const MAX_ANG_V = 12; // rad/s
  a1_v = Math.max(-MAX_ANG_V, Math.min(MAX_ANG_V, a1_v));
  a2_v = Math.max(-MAX_ANG_V, Math.min(MAX_ANG_V, a2_v));

  // Prevent NaN by sanity-checking angles/velocities
  if (!isFinite(a1) || !isFinite(a2)) {
    // reset to safe defaults
    a1 = Math.PI / 2;
    a2 = Math.PI / 2;
    a1_v = 0; a2_v = 0;
  }
}

// --- Draw everything ---
function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const { x1, y1, x2, y2 } = computePositions();

  // Add to trail
  trail.push({ x: x2, y: y2 });
  while (trail.length > maxTrailLength) trail.shift();

  // Draw trail with adaptive decimation to keep performance
  const MAX_SEGMENTS = 300;
  const drawStep = Math.max(1, Math.ceil(trail.length / MAX_SEGMENTS));

  if (trailMode === 'solid') {
    // draw a single path for solid mode (fast)
    ctx.strokeStyle = trailColor;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < trail.length; i += drawStep) {
      const p = trail[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
  } else {
    // fade or rainbow: draw decimated segments
    for (let i = 0; i < trail.length - 1; i += drawStep) {
      const t0 = trail[i];
      const t1 = trail[Math.min(i + drawStep, trail.length - 1)];
      const frac = i / trail.length;
      if (trailMode === 'rainbow') {
        const hue = (i / trail.length) * 360;
        ctx.strokeStyle = `hsla(${hue},100%,60%,${0.9 * (frac)})`;
      } else {
        // fade
        ctx.strokeStyle = `rgba(${hexToRgb(trailColor)}, ${frac})`;
      }
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(t0.x, t0.y);
      ctx.lineTo(t1.x, t1.y);
      ctx.stroke();
    }
  }

  // Draw rods
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(originX, originY);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  // Ghost while dragging
  if (dragging && draggingBob) {
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    if (draggingBob === 1) {
      // line from origin to mouse (last recentAngles)
      const last = recentAngles[recentAngles.length - 1];
      if (last) {
        const gx = originX + r1 * Math.sin(last.angle);
        const gy = originY + r1 * Math.cos(last.angle);
        ctx.moveTo(originX, originY);
        ctx.lineTo(gx, gy);
      }
    } else {
      const last = recentAngles[recentAngles.length - 1];
      if (last) {
        const gx1 = originX + r1 * Math.sin(a1);
        const gy1 = originY + r1 * Math.cos(a1);
        const gx2 = gx1 + r2 * Math.sin(last.angle);
        const gy2 = gy1 + r2 * Math.cos(last.angle);
        ctx.moveTo(gx1, gy1);
        ctx.lineTo(gx2, gy2);
      }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Draw bobs
  ctx.fillStyle = bob1Color;
  ctx.beginPath();
  ctx.arc(x1, y1, m1, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = bob2Color;
  ctx.beginPath();
  ctx.arc(x2, y2, m2, 0, Math.PI * 2);
  ctx.fill();

  // Display stats (speed and energy)
  const vx = a1_v ** 2 + a2_v ** 2;
  const potential = g * (r1 * (1 - Math.cos(a1)) + r2 * (1 - Math.cos(a2)));
  const energy = potential + vx * 10;
  stats.textContent = `Speed: ${(vx * 10).toFixed(2)} | Energy: ${energy.toFixed(2)}`;
}

function hexToRgb(hex) {
  // expects #rrggbb
  const h = hex.replace('#', '');
  const r = parseInt(h.substring(0, 2), 16);
  const g = parseInt(h.substring(2, 4), 16);
  const b = parseInt(h.substring(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

// --- Controls ---
if (toggleBtn) toggleBtn.addEventListener('click', () => {
  running = !running;
  // Use plain text labels only (no emoji)
  toggleBtn.textContent = running ? "Pause" : "Play";
});

if (stepBtn) stepBtn.addEventListener('click', () => {
  // advance one small step while paused
  const wasRunning = running;
  if (wasRunning) running = false;
  stepPhysics(1 / 60 * timeScale * speedMultiplier);
  draw();
  if (wasRunning) running = true;
});

if (resetBtn) resetBtn.addEventListener('click', () => {
  a1 = Math.PI / 2;
  a2 = Math.PI / 2;
  a1_v = 0;
  a2_v = 0;
  trail.length = 0;
});

gravitySlider.addEventListener('input', () => {
  g = parseFloat(gravitySlider.value);
});

speedSlider.addEventListener('input', () => {
  speedMultiplier = parseFloat(speedSlider.value);
});

r1Slider.addEventListener('input', () => { r1 = parseFloat(r1Slider.value); });
r2Slider.addEventListener('input', () => { r2 = parseFloat(r2Slider.value); });
m1Slider.addEventListener('input', () => { m1 = parseFloat(m1Slider.value); });
m2Slider.addEventListener('input', () => { m2 = parseFloat(m2Slider.value); });
dampingSlider.addEventListener('input', () => { damping = parseFloat(dampingSlider.value); });
trailLenSlider.addEventListener('input', () => { maxTrailLength = parseInt(trailLenSlider.value, 10); });
trailColorInput.addEventListener('input', () => { trailColor = trailColorInput.value; });
bob1ColorInput.addEventListener('input', () => { bob1Color = bob1ColorInput.value; });
bob2ColorInput.addEventListener('input', () => { bob2Color = bob2ColorInput.value; });
trailModeSelect.addEventListener('change', () => { trailMode = trailModeSelect.value; });

// --- Dragging to set angles (pointer friendly) ---
canvas.addEventListener('pointerdown', e => {
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const { x1, y1, x2, y2 } = computePositions();
  const d1 = Math.hypot(px - x1, py - y1);
  const d2 = Math.hypot(px - x2, py - y2);
  const threshold = 32;
  if (d2 < d1 && d2 < threshold) {
    dragging = true; draggingBob = 2;
  } else if (d1 < threshold) {
    dragging = true; draggingBob = 1;
  }
  if (dragging) {
    recentAngles.length = 0;
    canvas.setPointerCapture(e.pointerId);
    // push initial angle
    recordPointerAngle(px, py);
    // pause simulation while user is dragging to avoid physics fighting the direct angle set
    wasRunningDuringDrag = running;
    running = false;
  }
});

canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  if (draggingBob === 1) {
    const dx = px - originX;
    const dy = py - originY;
    const angle = Math.atan2(dx, dy);
    a1 = angle;
    recordRecent(angle);
  } else if (draggingBob === 2) {
    const x1 = originX + r1 * Math.sin(a1);
    const y1 = originY + r1 * Math.cos(a1);
    const dx2 = px - x1;
    const dy2 = py - y1;
    const angle2 = Math.atan2(dx2, dy2);
    a2 = angle2;
    recordRecent(angle2);
  }
  a1_v = 0; a2_v = 0;
  trail.length = 0;
});

canvas.addEventListener('pointerup', e => {
  if (!dragging) return;
  // compute derivative from recentAngles
  if (recentAngles.length >= 2) {
    const first = recentAngles[0];
    const last = recentAngles[recentAngles.length - 1];
    const dAngle = normalizeAngle(last.angle - first.angle);
    const dtMs = last.t - first.t;
    // ignore very short drags/clicks to avoid huge spikes from noisy sampling
    if (dtMs >= 40) {
      const dt = dtMs / 1000;
      let a_v = dAngle / dt; // rad/s (real seconds)
      // clamp and convert to simulation seconds: sim_v = real_v / (timeScale * speedMultiplier)
      const MAX_RELEASE_V = 12; // match physics cap
      const scaled = a_v / (timeScale * speedMultiplier);
      const a_v_sim = Math.max(-MAX_RELEASE_V, Math.min(MAX_RELEASE_V, scaled));
      if (draggingBob === 1) a1_v = a_v_sim;
      else if (draggingBob === 2) a2_v = a_v_sim;
    } else {
      // too short / click-like: don't add velocity
      if (draggingBob === 1) a1_v = 0;
      else if (draggingBob === 2) a2_v = 0;
    }
  }
  dragging = false; draggingBob = null; recentAngles.length = 0;
  // restore running state
  running = wasRunningDuringDrag;
});

function recordRecent(angle) {
  recentAngles.push({ angle, t: performance.now() });
  if (recentAngles.length > 6) recentAngles.shift();
}

function recordPointerAngle(px, py) {
  if (draggingBob === 1) {
    const dx = px - originX; const dy = py - originY;
    recordRecent(Math.atan2(dx, dy));
  } else if (draggingBob === 2) {
    const x1 = originX + r1 * Math.sin(a1);
    const y1 = originY + r1 * Math.cos(a1);
    const dx2 = px - x1; const dy2 = py - y1;
    recordRecent(Math.atan2(dx2, dy2));
  }
}

function normalizeAngle(a) {
  // wrap to [-PI, PI]
  return Math.atan2(Math.sin(a), Math.cos(a));
}

// --- Presets (localStorage) ---
function loadPresets() {
  try {
    const raw = localStorage.getItem(PRESET_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    console.warn('Could not load presets', e);
    return null;
  }
}

function savePresets(obj) {
  try {
    localStorage.setItem(PRESET_KEY, JSON.stringify(obj));
  } catch (e) {
    console.warn('Could not save presets', e);
  }
}

function ensureDefaultPresets() {
  let presets = loadPresets();
  if (!presets) {
    presets = {
      Default: { r1:150,r2:150,m1:10,m2:10,g:1,damping:0.999,trailLen:150,trailColor:'#00ffff',bob1Color:'#00ffff',bob2Color:'#00ffff',trailMode:'fade' },
      Chaotic: { r1:160,r2:130,m1:12,m2:8,g:1.0,damping:0.998,trailLen:600,trailColor:'#ff77ff',bob1Color:'#ffcc00',bob2Color:'#00ffcc',trailMode:'rainbow' },
      LowGravity: { r1:150,r2:150,m1:10,m2:10,g:0.2,damping:0.999,trailLen:300,trailColor:'#88ffff',bob1Color:'#88ffff',bob2Color:'#88ff88',trailMode:'fade' },
      Moon: { r1:150,r2:150,m1:10,m2:10,g:0.17,damping:0.999,trailLen:200,trailColor:'#ddddff',bob1Color:'#ffffff',bob2Color:'#ccccff',trailMode:'fade' },
      HighEnergy: { r1:140,r2:200,m1:8,m2:14,g:1.2,damping:0.996,trailLen:800,trailColor:'#ff4444',bob1Color:'#ff8888',bob2Color:'#ff4444',trailMode:'rainbow' },
      WideLengths: { r1:220,r2:220,m1:10,m2:10,g:1.0,damping:0.998,trailLen:400,trailColor:'#88ddff',bob1Color:'#88ddff',bob2Color:'#88ffcc',trailMode:'fade' },
      Asymmetric: { r1:180,r2:120,m1:18,m2:6,g:1.0,damping:0.995,trailLen:500,trailColor:'#cc88ff',bob1Color:'#ffcc88',bob2Color:'#88ccff',trailMode:'fade' },
      SlowDamped: { r1:150,r2:150,m1:10,m2:10,g:0.8,damping:0.9996,trailLen:200,trailColor:'#aaffcc',bob1Color:'#aaffcc',bob2Color:'#ccffea',trailMode:'fade' },
      Lissajous: { r1:160,r2:160,m1:12,m2:12,g:0.6,damping:0.999,trailLen:1000,trailColor:'#ffff77',bob1Color:'#ffff77',bob2Color:'#ff77ff',trailMode:'solid' }
    };
    savePresets(presets);
  }
  return presets;
}

function populatePresetSelect() {
  const presets = ensureDefaultPresets();
  presetSelect.innerHTML = '';
  Object.keys(presets).forEach(name => {
    const opt = document.createElement('option');
    opt.value = name; opt.textContent = name;
    presetSelect.appendChild(opt);
  });
}

function applyPresetByName(name) {
  const presets = loadPresets();
  if (!presets || !presets[name]) return;
  const p = presets[name];
  r1 = parseFloat(p.r1); r2 = parseFloat(p.r2);
  m1 = parseFloat(p.m1); m2 = parseFloat(p.m2);
  g = parseFloat(p.g); damping = parseFloat(p.damping);
  maxTrailLength = parseInt(p.trailLen,10) || maxTrailLength;
  trailMode = p.trailMode || trailMode;
  // update UI controls
  r1Slider.value = r1; r2Slider.value = r2;
  m1Slider.value = m1; m2Slider.value = m2;
  gravitySlider.value = g; dampingSlider.value = damping;
  trailLenSlider.value = maxTrailLength;
  trailModeSelect.value = trailMode;
  // reset motion a bit
  a1_v = 0; a2_v = 0; trail.length = 0;
}

savePresetBtn.addEventListener('click', () => {
  const name = prompt('Name for preset:');
  if (!name) return;
  const presets = loadPresets() || {};
  presets[name] = { r1, r2, m1, m2, g, damping, trailLen: maxTrailLength, trailColor, bob1Color, bob2Color, trailMode };
  savePresets(presets);
  populatePresetSelect();
  presetSelect.value = name;
});

deletePresetBtn.addEventListener('click', () => {
  const name = presetSelect.value;
  if (!name) return;
  if (!confirm(`Delete preset "${name}"?`)) return;
  const presets = loadPresets() || {};
  delete presets[name];
  savePresets(presets);
  populatePresetSelect();
});

presetSelect.addEventListener('change', () => {
  const name = presetSelect.value;
  applyPresetByName(name);
});

// initialize presets and UI
populatePresetSelect();
// set initial selected preset to Default if present
if (presetSelect && presetSelect.options.length) presetSelect.selectedIndex = 0;
applyPresetByName((presetSelect?.value) || (presetSelect?.options[0]?.value));

// Controls panel expand/collapse
if (controlsToggle && controlsEl) {
  // restore last state
  const saved = localStorage.getItem('pendulum-controls-collapsed');
  if (saved === 'true') controlsEl.classList.add('collapsed');
  controlsToggle.addEventListener('click', () => {
    const isCollapsed = controlsEl.classList.toggle('collapsed');
    localStorage.setItem('pendulum-controls-collapsed', isCollapsed ? 'true' : 'false');
  });
}

// Sections: show/hide named sections. We default to showing 'pendulum'.
const sectionEls = document.querySelectorAll('.section');
function showSection(name) {
  sectionEls.forEach(s => {
    if (s.dataset.section === name) s.removeAttribute('hidden');
    else s.setAttribute('hidden', '');
  });
}

// show pendulum section by default
if (document.querySelector('.section[data-section="pendulum"]')) showSection('pendulum');
// Also show presets section so the preset dropdown is visible by default
const presetsSection = document.querySelector('.section[data-section="presets"]');
if (presetsSection) presetsSection.removeAttribute('hidden');

// Feature boxes: each small box toggles visibility of a specific control (slider/input)
const featureBoxes = document.querySelectorAll('.featurebox');
const controlItems = document.querySelectorAll('.control-item');
// We'll move the real control element into a small popup inserted directly under the clicked button.
const originalPositions = new Map(); // feature -> {parent, nextSibling}

function closeAllPopups() {
  // find any existing popups and restore moved controls
  document.querySelectorAll('.feature-popup').forEach(popup => {
    const moved = popup.querySelector('.control-item');
    if (moved && moved.dataset.feature) {
      const key = moved.dataset.feature;
      const info = originalPositions.get(key);
      if (info && info.parent) {
        // restore to original location
        info.parent.insertBefore(moved, info.nextSibling);
        // hide the control again after restoring it to the section
        moved.setAttribute('hidden', '');
      }
    }
    popup.remove();
  });
  // reset button active state
  featureBoxes.forEach(btn => {
    btn.classList.remove('active');
    btn.setAttribute('aria-pressed', 'false');
  });
}

featureBoxes.forEach(btn => {
  btn.setAttribute('aria-pressed', 'false');
  btn.addEventListener('click', () => {
    const feature = btn.dataset.feature;

    // if there's already a popup directly after this button for this feature, close it
    const next = btn.nextElementSibling;
    if (next && next.classList.contains('feature-popup') && next.dataset.feature === feature) {
      closeAllPopups();
      return;
    }

    // close others first
    closeAllPopups();

    // find the real control item
    const control = document.querySelector(`.control-item[data-feature="${feature}"]`);
    if (!control) return;

    // save original parent/nextSibling to restore later
    if (!originalPositions.has(feature)) {
      originalPositions.set(feature, { parent: control.parentNode, nextSibling: control.nextSibling });
    }

    // create popup and move the control inside it
    const popup = document.createElement('div');
    popup.className = 'feature-popup';
    popup.dataset.feature = feature;
  // un-hide the control while it's shown in the popup
  control.removeAttribute('hidden');
  popup.appendChild(control);

    // insert after the button
    btn.parentNode.insertBefore(popup, btn.nextSibling);

    // mark active
    btn.classList.add('active');
    btn.setAttribute('aria-pressed', 'true');
  });
});

// hide all control items initially (so sliders only appear when opened)
controlItems.forEach(ci => ci.setAttribute('hidden', ''));

// Damping controls: show/hide per-bob sliders when per-bob selected
const perBobControls = document.getElementById('perBobControls');
if (dampingModeSelect && perBobControls) {
  function updateDampingUI() {
    if (dampingModeSelect.value === 'per-bob') perBobControls.style.display = '';
    else perBobControls.style.display = 'none';
  }
  dampingModeSelect.addEventListener('change', updateDampingUI);
  updateDampingUI();
}

// Initialize damping toggle state and hook up events
if (dampingToggle) {
  // restore from localStorage if available
  const saved = localStorage.getItem('pendulum-damping-enabled');
  if (saved !== null) dampingEnabled = saved === 'true';
  // reflect in UI
  dampingToggle.classList.toggle('on', dampingEnabled);
  dampingToggle.classList.toggle('off', !dampingEnabled);
  dampingToggle.setAttribute('aria-pressed', dampingEnabled ? 'true' : 'false');
  dampingToggle.textContent = `Damping: ${dampingEnabled ? 'On' : 'Off'}`;
  dampingToggle.addEventListener('click', () => {
    dampingEnabled = !dampingEnabled;
    dampingToggle.classList.toggle('on', dampingEnabled);
    dampingToggle.classList.toggle('off', !dampingEnabled);
    dampingToggle.setAttribute('aria-pressed', dampingEnabled ? 'true' : 'false');
    dampingToggle.textContent = `Damping: ${dampingEnabled ? 'On' : 'Off'}`;
    localStorage.setItem('pendulum-damping-enabled', dampingEnabled ? 'true' : 'false');
  });
}

// --- Initial pattern state: start with angles/velocities that produce interesting trails ---
function setPatternInitialState() {
  // Basic safe startup state (non-explosive)
  a1 = Math.PI / 2;
  a2 = Math.PI / 2;
  a1_v = 0;
  a2_v = 0;

  // reasonable default trail and colors
  maxTrailLength = 150;
  trailMode = 'fade';
  trailColor = '#00ffff';
  bob1Color = '#00ffff';
  bob2Color = '#00ffff';

  // update UI to reflect the basic startup
  if (trailLenSlider) trailLenSlider.value = maxTrailLength;
  if (trailModeSelect) trailModeSelect.value = trailMode;
  if (trailColorInput) trailColorInput.value = trailColor;
  if (bob1ColorInput) bob1ColorInput.value = bob1Color;
  if (bob2ColorInput) bob2ColorInput.value = bob2Color;

  // clear existing trail to start fresh
  trail.length = 0;
}

// Apply pattern state after any preset initialization
setPatternInitialState();

// Start animation
update();
