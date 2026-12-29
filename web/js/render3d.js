// =====================================================
// RENDER 3D — three.js preview / experiment view.
//
// Manual spherical orbit (Z-up). No OrbitControls.
//   azimuth  — auto-increments; mouse drag X changes speed/direction;
//              speed damps back to DEFAULT_SPEED (preserving sign) on release.
//   polar    — mouse drag Y tilts up/down; no damp, stays where you leave it.
//   radius   — scroll wheel zoom.
// rAF runs ONLY while preview is enabled — toggle-off = zero GPU work.
// =====================================================
import * as THREE from 'three';
import { doc, ui } from './state.js';
import { IN_TO_MM, STUD_DEPTH, OSB_THICK } from './constants.js';
import { enumerateMembers, memberDepths } from './members.js';
import { panelHeightMM, designIdFor, inFrac, esc } from './designs.js';
import { regionForLevel } from './region.js';
import { foundationSolids } from './foundation_geom.js';
import { isManifestSystem } from './systems.js';
import { getModuleBBox, isHorizontal } from './geometry.js';
import { getFixtureBBox } from './fixtures.js';
import { generateFloorJoists, generateRoofFraming } from './roof_floor.js';
import { openPanelInfo } from './panel_info.js';

// One revolution every ~35 s at 60 fps.
const DEFAULT_SPEED = 2 * Math.PI / (35 * 60);

let renderer, scene, camera, modelRoot;
let hasFitted = false;
let _previewEnabled = true;
let _dirty = false;
let _rafId = null;

// Spherical state (Z-up: polar=0 → top, polar=PI/2 → equator)
const _target        = new THREE.Vector3();
let _azimuth         = -1.05;
let _polar           = Math.PI * 5 / 12;  // 75° from top ≈ 15° above horizontal
let _radius          = 5000;
let _azimuthSpeed    = DEFAULT_SPEED;
let _minRadius       = 500;
let _maxRadius       = 100000;

// Drag tracking
let _dragStartX        = null;
let _dragStartY        = null;
let _speedAtDragStart  = DEFAULT_SPEED;
let _polarAtDragStart  = Math.PI * 5 / 12;

// Procedural wood-grain, OSB, siding, standing-seam roof, ground & sky textures.
function makeWoodTexture(baseHex, grainHex) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = grainHex;
  ctx.globalAlpha = 0.22;
  for (let i = 0; i < 28; i++) {
    ctx.lineWidth = 1 + (i % 2);
    ctx.beginPath();
    const x = (i * 5) % 128;
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 3, 42, x - 3, 86, x + 1, 128);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeOsbTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#c9b68a';
  ctx.fillRect(0, 0, 128, 128);
  const shades = ['#b59e6d', '#d6c69e', '#a9915f', '#cbb88b'];
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = shades[i % shades.length];
    ctx.globalAlpha = 0.45;
    const x = (i * 37) % 124, y = (i * 53) % 124;
    const w = 6 + (i % 10), h = 2 + (i % 4);
    ctx.fillRect(x, y, w, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeSidingTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#c89e6e';
  ctx.fillRect(0, 0, 128, 128);
  // Subtle horizontal clapboard / cedar plank courses
  for (let y = 0; y < 128; y += 16) {
    ctx.fillStyle = 'rgba(255,248,236,0.16)';
    ctx.fillRect(0, y, 128, 3);
    ctx.fillStyle = 'rgba(74,48,22,0.22)';
    ctx.fillRect(0, y + 14, 128, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeStandingSeamTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#475569';
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 16) {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x, 0, 2, 128);
    ctx.fillStyle = '#2c3747';
    ctx.fillRect(x + 2, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 3);
  return tex;
}

function makeSiteGroundTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#9bb087';
  ctx.fillRect(0, 0, 256, 256);
  const tones = ['#8fa57b', '#a6ba93', '#869c72', '#b0c29c'];
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = tones[i % tones.length];
    ctx.globalAlpha = 0.35;
    const x = (i * 73) % 256, y = (i * 41) % 256;
    ctx.fillRect(x, y, 4 + (i % 7), 3 + (i % 5));
  }
  // Subtle site reference grid lines
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = '#536647';
  ctx.lineWidth = 1;
  for (let p = 0; p < 256; p += 64) {
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 256); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(256, p); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  return tex;
}

function makeSkyTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 4; c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, '#6ba6dc');
  grad.addColorStop(0.45, '#b6d8f2');
  grad.addColorStop(0.75, '#e8f2fa');
  grad.addColorStop(1.0, '#dce6dc');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

const texPine   = makeWoodTexture('#deb068', '#9c6e2c');
const texIPine  = makeWoodTexture('#e3ca9e', '#a88a5a');
const texOSB    = makeOsbTexture();
const texSiding = makeSidingTexture();
const texSeam   = makeStandingSeamTexture();
const texGround = makeSiteGroundTexture();
const texSky    = makeSkyTexture();

const matLumber      = new THREE.MeshStandardMaterial({ color: 0xe3b972, map: texPine, roughness: 0.78, metalness: 0.02 });
const matOSB         = new THREE.MeshStandardMaterial({ color: 0xd0be96, map: texOSB, roughness: 0.88, metalness: 0.0 });
const matIWallLumber = new THREE.MeshStandardMaterial({ color: 0xe5cca2, map: texIPine, roughness: 0.80, metalness: 0.02 });
const matGlass       = new THREE.MeshStandardMaterial({ color: 0x7ec8e3, transparent: true, opacity: 0.36, roughness: 0.14, metalness: 0.18, side: THREE.DoubleSide, depthWrite: false });
const matEdge        = new THREE.LineBasicMaterial({ color: 0x3b2c1a, transparent: true, opacity: 0.38 });

// Finished Home mode materials
const matSiding       = new THREE.MeshStandardMaterial({ color: 0xd4a97a, map: texSiding, roughness: 0.76, metalness: 0.02 });
const matDrywall      = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.92, metalness: 0.0 });
const matTrim         = new THREE.MeshStandardMaterial({ color: 0xf8f9fb, roughness: 0.55, metalness: 0.04 });
const matDoorWood     = new THREE.MeshStandardMaterial({ color: 0x7c4a26, map: texPine, roughness: 0.52, metalness: 0.05 });
const matGarageDoor   = new THREE.MeshStandardMaterial({ color: 0xe8ecf0, roughness: 0.62, metalness: 0.08 });
const matHardware     = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.32, metalness: 0.8 });
const matStandingSeam = new THREE.MeshStandardMaterial({ color: 0x526278, map: texSeam, roughness: 0.42, metalness: 0.45 });
const matFascia       = new THREE.MeshStandardMaterial({ color: 0x2f3b4a, roughness: 0.6, metalness: 0.15 });
const matSiteGround   = new THREE.MeshStandardMaterial({ color: 0xffffff, map: texGround, roughness: 0.96, metalness: 0.0 });

// Transparent framing variants — the foundation REVIEW mode ghosts the walls
// (same 0.18 opacity the L2 floor standin uses) so the solid foundation reads
// clearly beneath them.
const TMAT = { transparent: true, opacity: 0.18, depthWrite: false };
const matLumberT      = new THREE.MeshStandardMaterial({ color: 0xdaa520, ...TMAT });
const matOSBT         = new THREE.MeshStandardMaterial({ color: 0xb5a682, ...TMAT });
const matIWallLumberT = new THREE.MeshStandardMaterial({ color: 0xc4a882, ...TMAT });

// Foundation materials — concrete gray slab/beam, EPS-foam pink skirt.
const matConcrete = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.92, metalness: 0.02 });
// EPS skirt — more transparent than the beam/slab so it clearly reads as foam.
const matEPS      = new THREE.MeshStandardMaterial({ color: 0xd98cb3, transparent: true, opacity: 0.35, roughness: 0.85 });
// Shared conceptual overlay materials (module-scoped so rebuildModel3D never leaks materials).
const matFloorStandin = new THREE.MeshBasicMaterial({
  color: 0x9aa4b8, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false,
});
const matStairZone = new THREE.MeshBasicMaterial({
  color: 0xffb300, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false,
});
const matRoof = new THREE.MeshLambertMaterial({
  color: 0x607d8b, transparent: true, opacity: 0.35, depthWrite: false,
});
const matJoist = new THREE.MeshLambertMaterial({ color: 0xc9963b });
const matRafter = new THREE.MeshLambertMaterial({ color: 0xb88635 });
const _fixtureMats = new Map();
function fixtureMaterial(hex) {
  const k = hex || '#ffb300';
  if (!_fixtureMats.has(k)) {
    _fixtureMats.set(k, new THREE.MeshLambertMaterial({ color: k, transparent: true, opacity: 0.45, depthWrite: false }));
  }
  return _fixtureMats.get(k);
}

// Merge vertically-adjacent strips with identical (x_mm, w_mm) into maximal
// non-overlapping rectangles (collapses a rectangular shell from ~68 strips to 1).
function mergeVerticalStrips(rects) {
  const sorted = rects.slice().sort((a, b) => a.x_mm - b.x_mm || a.w_mm - b.w_mm || a.y_mm - b.y_mm);
  const merged = [];
  for (const r of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && Math.abs(prev.x_mm - r.x_mm) < 1 && Math.abs(prev.w_mm - r.w_mm) < 1 &&
        Math.abs((prev.y_mm + prev.h_mm) - r.y_mm) < 1) {
      prev.h_mm += r.h_mm;
    } else {
      merged.push({ x_mm: r.x_mm, y_mm: r.y_mm, w_mm: r.w_mm, h_mm: r.h_mm });
    }
  }
  return merged;
}

// Foundation & 3D preview layer visibility.
let _showBeam     = true;
let _showSkirt    = true;
let _showRoof     = true;
let _showFloor    = true;
let _showStair    = true;
let _showFixtures = true;

// Daylight vs Blueprint environment + Framing vs Finished home mode
let _envMode    = 'daylight'; // 'daylight' | 'blueprint'
let _visualMode = 'finished'; // 'framing' | 'finished'
let _sunHour    = 10.5;       // 6.0 (6 AM) .. 18.0 (6 PM)

// Scene lights & ground references for live sun/environment updates
let _hemiLight   = null;
let _sunLight    = null;
let _fillLight   = null;
let _groundMesh  = null;
let _sceneExtent = 6000;
let _sceneMinZ   = 0;

// First-person walkthrough camera state
let _walkthrough = false;
const _walkPos = new THREE.Vector3(0, 0, 1650);
let _walkYaw = 0;
let _walkPitch = 0;
const _walkKeys = new Set();
let walkingPlan = [], originX = 0, originY = 0;

// Keep the eye point away from solid wall faces while allowing open doors.
function walkable(x,y) {
  const clearance = 165;
  for (const {panel,group,w,h} of walkingPlan) {
    if (!group.visible) continue;
    const dx = Math.abs(x + originX - panel.x_mm - w/2);
    const dy = Math.abs(originY - y - panel.y_mm - h/2);
    if (dx > w/2 + clearance || dy > h/2 + clearance) continue;
    const a = panel.mod.aperture;
    if (a && (a.type === 'sliding' || a.type === 'door' || a.type === 'double_door') &&
        (group.userData.open || _visualMode === 'framing' || a.type === 'sliding') &&
        (isHorizontal(panel.dir) ? dx : dy) < a.ro_w_in * IN_TO_MM/2 - clearance) continue;
    return false;
  }
  return true;
}

function enterHouse() {
  const region = regionForLevel('L1');
  const entry = walkingPlan.find(({panel}) => panel.kind === 'wall' && ['door','double_door'].includes(panel.mod.aperture?.type));
  let best = Infinity;
  _walkPos.set(_target.x,_target.y,1650);
  for (const r of region.rects) {
    const y = originY - r.y_mm - r.h_mm/2;
    for (let x = r.x_mm-originX+200; x < r.x_mm-originX+r.w_mm; x += 400) {
      const dist = Math.hypot(x-_target.x,y-_target.y);
      if (dist >= best || !walkable(x,y)) continue;
      best = dist;
      _walkPos.set(x,y,1650);
    }
  }
  _walkYaw = entry ? Math.atan2(originY-entry.panel.y_mm-entry.h/2-_walkPos.y,
    entry.panel.x_mm+entry.w/2-originX-_walkPos.x) : 0;
}
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
let _dragMoved = false;

export function setFoundationLayerVisible(layer, on) {
  if (layer === 'beam')  _showBeam  = on;
  if (layer === 'skirt') _showSkirt = on;
  rebuildModel3D();
}

export function setPreviewLayerVisible(layer, on) {
  if (layer === 'roof')     _showRoof     = on;
  if (layer === 'floor')    _showFloor    = on;
  if (layer === 'stair')    _showStair    = on;
  if (layer === 'fixtures') _showFixtures = on;
  rebuildModel3D();
}

export function formatSunHour(h) {
  const clamped = Math.max(6, Math.min(18, Number(h) || 10.5));
  const hrs = Math.floor(clamped);
  const mins = Math.round((clamped - hrs) * 60);
  const h12 = ((hrs + 11) % 12) + 1;
  const ampm = hrs >= 12 ? 'PM' : 'AM';
  return `${h12}:${String(mins).padStart(2, '0')} ${ampm}`;
}

function updateSunAndEnvironment() {
  if (!scene || !renderer) return;
  const daylight = _envMode === 'daylight' && _renderMode !== 'foundation-review';
  if (daylight) {
    scene.background = texSky || new THREE.Color(0xcde2f5);
    scene.fog = new THREE.Fog(0xdbe8f4, Math.max(24000, _sceneExtent * 4), Math.max(85000, _sceneExtent * 14));
    renderer.setClearColor(0xcde2f5);
  } else {
    scene.background = null;
    scene.fog = null;
    renderer.setClearColor(0x111828);
  }
  if (_groundMesh) {
    _groundMesh.visible = daylight;
    _groundMesh.position.set(_target.x, _target.y, _sceneMinZ - 8);
  }
  if (_hemiLight) {
    _hemiLight.color.setHex(daylight ? 0xeef6ff : 0xf2f7ff);
    _hemiLight.groundColor.setHex(daylight ? 0x6f7d65 : 0x3b4252);
    _hemiLight.intensity = daylight ? 1.45 : 0.95;
  }
  if (_sunLight) {
    // Map sunHour (6..18) -> solar elevation & azimuth; respect project northDeg
    const t = Math.max(0, Math.min(1, (_sunHour - 6) / 12)); // 0=6AM, 0.5=noon, 1=6PM
    const elev = Math.max(0.14, Math.sin(t * Math.PI) * 1.12); // ~8° to ~64°
    const northRad = ((doc.project?.northDeg || 0) * Math.PI) / 180;
    // East (+X at 6AM) -> South (-Y at noon) -> West (-X at 6PM)
    const az = Math.PI * (0.0 - t) + northRad;
    const dist = Math.max(12000, _sceneExtent * 2.6);
    const horizDist = Math.cos(elev) * dist;
    _sunLight.position.set(
      _target.x + Math.cos(az) * horizDist,
      _target.y + Math.sin(az) * horizDist,
      _target.z + Math.sin(elev) * dist,
    );
    _sunLight.target.position.copy(_target);
    _sunLight.target.updateMatrixWorld();
    _sunLight.castShadow = daylight;
    // Warm golden light near sunrise/sunset, crisp daylight at midday
    const warmth = 1 - Math.sin(t * Math.PI);
    _sunLight.color.setRGB(1.0, 0.96 - warmth * 0.16, 0.90 - warmth * 0.30);
    _sunLight.intensity = daylight ? (0.85 + Math.sin(t * Math.PI) * 0.55) : 0.95;

    const half = Math.max(5500, _sceneExtent * 1.15);
    const sc = _sunLight.shadow.camera;
    sc.left = -half; sc.right = half;
    sc.top = half; sc.bottom = -half;
    sc.near = 500; sc.far = dist * 3;
    sc.updateProjectionMatrix();
  }
  if (_fillLight) {
    _fillLight.intensity = daylight ? 0.55 : 0.35;
  }
  const sunLbl = document.getElementById('v3d-sun-label');
  if (sunLbl) sunLbl.textContent = formatSunHour(_sunHour);
  renderOnce();
}

export function setEnvMode(mode) {
  _envMode = mode === 'blueprint' ? 'blueprint' : 'daylight';
  const btnDay = document.getElementById('v3d-env-daylight');
  const btnBp  = document.getElementById('v3d-env-blueprint');
  if (btnDay) btnDay.classList.toggle('active', _envMode === 'daylight');
  if (btnBp)  btnBp.classList.toggle('active', _envMode === 'blueprint');
  const sunRow = document.getElementById('v3d-sun-row');
  if (sunRow) sunRow.style.display = _envMode === 'daylight' ? '' : 'none';
  updateSunAndEnvironment();
}

export function setSunHour(hour) {
  _sunHour = Math.max(6, Math.min(18, Number(hour) || 10.5));
  const slider = document.getElementById('v3d-sun-slider');
  if (slider && Math.abs(Number(slider.value) - _sunHour) > 0.01) slider.value = String(_sunHour);
  updateSunAndEnvironment();
}

export function setVisualMode(mode) {
  _visualMode = mode === 'finished' ? 'finished' : 'framing';
  const btnFrm = document.getElementById('v3d-mode-framing');
  const btnFin = document.getElementById('v3d-mode-finished');
  if (btnFrm) btnFrm.classList.toggle('active', _visualMode === 'framing');
  if (btnFin) btnFin.classList.toggle('active', _visualMode === 'finished');
  // In Finished mode, automatically enable roof if user hasn't explicitly toggled it off
  const roofCb = document.getElementById('v3d-show-roof');
  if (_visualMode === 'finished' && !_showRoof) {
    _showRoof = true;
    if (roofCb) roofCb.checked = true;
  }
  rebuildModel3D();
}

export function getRender3DState() {
  return { envMode: _envMode, visualMode: _visualMode, sunHour: _sunHour, showRoof: _showRoof };
}

export function setWalkthrough(on) {
  _walkthrough = !!on;
  const btn = document.getElementById('v3d-walkthrough');
  if (btn) {
    btn.textContent = _walkthrough ? 'Exit walk · click a hinged door' : 'Walkthrough (WASD)';
    btn.style.background = _walkthrough ? '#2e7d32' : '#16213e';
    btn.style.color = _walkthrough ? '#fff' : '#ffd54f';
  }
  if (_walkthrough) {
    stopSequence(true);
    enterHouse();
    _walkPitch = 0;
  } else {
    _walkKeys.clear();
  }
}

export function toggleWalkthrough() {
  setWalkthrough(!_walkthrough);
  return _walkthrough;
}

export function hideInspectCard() {
  const card = document.getElementById('v3d-inspect-card');
  if (card) card.style.display = 'none';
}

function showInspectCard(entity) {
  const card = document.getElementById('v3d-inspect-card');
  if (!card || !entity) return;
  const mod = entity.mod;
  const designId = !isManifestSystem(mod.system) ? designIdFor(mod) : mod.id;
  const wIn = Math.round(mod.width_mm / IN_TO_MM);
  const hIn = Math.round((mod.height_mm || 96 * IN_TO_MM) / IN_TO_MM);
  let cutRows = '';
  if (!isManifestSystem(mod.system)) {
    const counts = new Map();
    const upright = new Set(['stud', 'king', 'jack', 'top_cripple', 'lower_cripple', 'short_stud', 'upper_stud', 'flat_stud']);
    for (const m of enumerateMembers(mod)) {
      if (m.role === 'sheathing') continue;
      const len = inFrac((upright.has(m.role) ? m.h_mm : (m.length_mm || m.w_mm)) / IN_TO_MM);
      const key = `${m.nominal} ${m.role.replace(/_/g, ' ')} @ ${len}″`;
      counts.set(key, (counts.get(key) || 0) + (m.plies || 1));
    }
    const entries = [...counts.entries()];
    cutRows = entries.slice(0, 6).map(([k, v]) => `<div>${v}× ${esc(k)}</div>`).join('')
      + (entries.length > 6 ? `<div style="color:#789;">+ ${entries.length - 6} more…</div>` : '');
  }
  card.innerHTML =
    `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">` +
      `<strong style="color:#4fc3f7;">${esc(designId)} · ${esc(mod.label)}</strong>` +
      `<button type="button" id="v3d-inspect-close" style="background:none;border:none;color:#9ab;cursor:pointer;font-size:13px;">✕</button>` +
    `</div>` +
    `<div style="color:#9ab;margin-bottom:6px;">${wIn}″ × ${hIn}″ · ${esc(entity.level || 'L1')} · ${esc(entity.dir)}${entity.owner ? ` · Owner: <strong style="color:#ffd54f;">${esc(entity.owner)}</strong>` : ''}</div>` +
    (cutRows ? `<div style="border-top:1px solid #2a3a5c;padding-top:4px;font-size:10px;line-height:1.45;color:#cfe8ff;">${cutRows}</div>` : '') +
    `<button type="button" id="v3d-inspect-learn" style="margin-top:8px;width:100%;padding:4px 6px;background:#0f1830;border:1px solid #3a5a8a;border-radius:4px;color:#9fd8ff;cursor:pointer;font-size:10px;font-family:inherit;">How to build this panel ↗</button>`;
  card.style.display = 'block';
  document.getElementById('v3d-inspect-close')?.addEventListener('click', hideInspectCard);
  document.getElementById('v3d-inspect-learn')?.addEventListener('click', () => openPanelInfo(mod));
}

// Render mode: 'solid' (default — framing + foundation solid, the 3D PREVIEW
// trade) vs 'foundation-review' (framing transparent, foundation solid). Set by
// trades.js when entering/leaving the foundation trade. buildWall3D reads the
// derived _framingTransparent flag set in rebuildModel3D.
let _renderMode = 'solid';
let _framingTransparent = false;
export function setRenderMode(mode) {
  _renderMode = mode;
  rebuildModel3D();
}

function updateCamera(frameSeconds = 0) {
  if (_walkthrough) {
    const speed = 1800 * frameSeconds;
    const oldX = _walkPos.x, oldY = _walkPos.y;
    const fx = Math.cos(_walkYaw), fy = Math.sin(_walkYaw);
    const rx = Math.sin(_walkYaw), ry = -Math.cos(_walkYaw);
    if (_walkKeys.has('w') || _walkKeys.has('arrowup'))    { _walkPos.x += fx * speed; _walkPos.y += fy * speed; }
    if (_walkKeys.has('s') || _walkKeys.has('arrowdown'))  { _walkPos.x -= fx * speed; _walkPos.y -= fy * speed; }
    if (_walkKeys.has('d') || _walkKeys.has('arrowright')) { _walkPos.x += rx * speed; _walkPos.y += ry * speed; }
    if (_walkKeys.has('a') || _walkKeys.has('arrowleft'))  { _walkPos.x -= rx * speed; _walkPos.y -= ry * speed; }
    if (_walkPos.x !== oldX && !walkable(_walkPos.x,oldY)) _walkPos.x = oldX;
    if (_walkPos.y !== oldY && !walkable(_walkPos.x,_walkPos.y)) _walkPos.y = oldY;
    camera.position.copy(_walkPos);
    camera.up.set(0, 0, 1);
    camera.lookAt(
      _walkPos.x + Math.cos(_walkPitch) * fx * 1000,
      _walkPos.y + Math.cos(_walkPitch) * fy * 1000,
      _walkPos.z + Math.sin(_walkPitch) * 1000,
    );
    return;
  }
  const sp = Math.sin(_polar), cp = Math.cos(_polar);
  const sa = Math.sin(_azimuth), ca = Math.cos(_azimuth);
  camera.position.set(
    _target.x + _radius * sp * ca,
    _target.y + _radius * sp * sa,
    _target.z + _radius * cp
  );
  camera.up.set(0, 0, 1);
  camera.lookAt(_target);
}

function startLoop() {
  if (_rafId !== null || !renderer || !scene || !_previewEnabled) return;
  let last = performance.now();
  const tick = () => {
    const now = performance.now(), elapsed = Math.min(.08,(now-last)/1000);
    last = now;
    _rafId = requestAnimationFrame(tick);
    if (_dragStartX === null) {
      // Damp azimuth speed toward DEFAULT_SPEED, preserve direction.
      const sign = _azimuthSpeed >= 0 ? 1 : -1;
      _azimuthSpeed += (DEFAULT_SPEED * sign - _azimuthSpeed) * 0.008;
    }
    _azimuth += _azimuthSpeed;
    updateCamera(elapsed);
    for (const wall of modelRoot.children) {
      if (wall.userData.reveal && now >= wall.userData.reveal) {
        wall.visible = true;
        delete wall.userData.reveal;
      }
      if (wall.userData.open == null) continue;
      for (const hinge of wall.children) {
        if (!hinge.userData.swing) continue;
        const end = wall.userData.open ? hinge.userData.swing * Math.PI/2 : 0;
        hinge.rotation.z += (end-hinge.rotation.z) * (1-Math.exp(-9*elapsed));
      }
    }
    renderer.render(scene, camera);
  };
  _rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (_rafId !== null) { cancelAnimationFrame(_rafId); _rafId = null; }
}

export function set3dPreviewEnabled(on) {
  _previewEnabled = on;
  if (on) {
    if (_dirty) { _dirty = false; rebuildModel3D(); }
    else startLoop();
  } else {
    stopLoop();
  }
}

let playTimer;
const stageNames = ['Foundation','Exterior','Partitions','Upper floor','Roof','Complete'];
function showBuildStep() {
  const control = document.getElementById('build-step');
  if (!control || !modelRoot) return;
  const step = ui.activeTrade === '3d' ? Number(control.value) : 6;
  document.getElementById('build-label').textContent = stageNames[step-1];
  for (const obj of modelRoot.children) {
    delete obj.userData.reveal;
    obj.visible = (obj.userData.stage || 6) <= step;
  }
  hideInspectCard();
}

export function stopSequence(reset = false) {
  clearInterval(playTimer);
  playTimer = null;
  document.getElementById('build-play').textContent = 'Play sequence';
  if (reset) document.getElementById('build-step').value = '6';
  showBuildStep();
}

function setupSequence() {
  const step = document.getElementById('build-step');
  const play = document.getElementById('build-play');
  step.oninput = () => { setWalkthrough(false); stopSequence(); };
  play.onclick = () => {
    if (playTimer) return stopSequence();
    setWalkthrough(false);
    if (step.value === '6') step.value = '1';
    play.textContent = 'Pause';
    showBuildStep();
    playTimer = setInterval(() => {
      do {
        step.stepUp();
      } while (step.value !== '6' && !modelRoot.children.some(o => o.userData.stage === Number(step.value)));
      showBuildStep();
      const walls = modelRoot.children.filter(o => o.userData.stage === Number(step.value) && o.userData.entityId);
      walls.forEach((wall,i) => {
        wall.visible = false;
        wall.userData.reveal = performance.now() + i * 1250 / walls.length;
      });
      if (step.value === '6') stopSequence();
    }, 1500);
  };
  document.getElementById('save-blender').onclick = async () => {
    const { cyclesScene } = await import('./cycles.js');
    const surfaces = new Map([[matSiding,'Siding'],[matDoorWood,'Timber'],[matLumber,'Timber'],
      [matIWallLumber,'Timber'],[matStandingSeam,'Metal roof'],[matGlass,'Glass'],[matConcrete,'Concrete'],[matEPS,'Skirt']]);
    const source = cyclesScene(modelRoot,camera,_sunLight,_sceneMinZ-8,m => surfaces.get(m) || 'Finish');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([source],{type:'text/plain'}));
    link.download = 'iconic-home.py';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href),5000);
  };
  document.getElementById('save-still').onclick = () => {
    const size = renderer.getSize(new THREE.Vector2()), ratio = renderer.getPixelRatio();
    const scale = 3200 / Math.max(size.x, size.y);
    try {
      renderer.setPixelRatio(1);
      renderer.setSize(Math.round(size.x*scale),Math.round(size.y*scale),false);
      renderer.render(scene, camera);
      const link = document.createElement('a');
      link.download = 'iconic-home.png';
      link.href = renderer.domElement.toDataURL('image/png');
      link.click();
    } finally {
      renderer.setPixelRatio(ratio);
      renderer.setSize(size.x,size.y,false);
      renderer.render(scene, camera);
    }
  };
}

export function init3d() {
  setupSequence();
  const previewContainer = document.getElementById('preview-container');
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(236, 236);
  renderer.setClearColor(0xcde2f5);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  previewContainer.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 1, 140000);

  _hemiLight = new THREE.HemisphereLight(0xeef6ff, 0x6f7d65, 0.85);
  scene.add(_hemiLight);
  _sunLight = new THREE.DirectionalLight(0xfff6e8, 1.25);
  _sunLight.position.set(6000, -7000, 11000);
  _sunLight.castShadow = true;
  _sunLight.shadow.mapSize.set(2048, 2048);
  _sunLight.shadow.bias = -0.0008;
  _sunLight.shadow.normalBias = 8;
  scene.add(_sunLight);
  scene.add(_sunLight.target);
  _fillLight = new THREE.DirectionalLight(0x9ec5ff, 0.25);
  _fillLight.position.set(-5000, 4500, 4000);
  scene.add(_fillLight);

  // Site ground plane (visible in Daylight mode, receives real shadows)
  _groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(140000, 140000), matSiteGround);
  _groundMesh.receiveShadow = true;
  _groundMesh.position.set(0, 0, -8);
  scene.add(_groundMesh);

  modelRoot = new THREE.Group();
  scene.add(modelRoot);

  const el = renderer.domElement;
  el.style.userSelect = 'none';

  el.addEventListener('mousedown', e => {
    e.preventDefault();
    _dragStartX       = e.clientX;
    _dragStartY       = e.clientY;
    _dragMoved        = false;
    _speedAtDragStart = _azimuthSpeed;
    _polarAtDragStart = _polar;
  });
  el.addEventListener('mousemove', e => {
    if (_dragStartX === null) return;
    const dx = e.clientX - _dragStartX;
    const dy = e.clientY - _dragStartY;
    if (Math.hypot(dx, dy) > 4) _dragMoved = true;
    if (_walkthrough) {
      _walkYaw -= (e.movementX || 0) * 0.004;
      _walkPitch = Math.max(-0.8, Math.min(0.8, _walkPitch - (e.movementY || 0) * 0.004));
      return;
    }
    _azimuthSpeed = _speedAtDragStart + dx * 0.00015;
    _polar = Math.max(0.05, Math.min(Math.PI - 0.05,
      _polarAtDragStart + dy * 0.004));
  });
  el.addEventListener('mouseup', e => {
    const wasClick = _dragStartX !== null && !_dragMoved;
    _dragStartX = null; _dragStartY = null;
    if (wasClick && ui.activeTrade === '3d') {
      const rect = el.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(modelRoot.children, true);
      for (const h of hits) {
        let cur = h.object;
        while (cur && !cur.userData?.entityId) cur = cur.parent;
        if (!cur?.visible) continue;
        if (_walkthrough && cur.children.some(child => child.userData.swing)) {
          cur.userData.open = !cur.userData.open;
          return;
        }
        if (cur?.userData?.entityId) {
          const ent = doc.entities.find(x => x.id === cur.userData.entityId);
          if (ent && (ent.kind === 'wall' || ent.kind === 'iwall')) {
            showInspectCard(ent);
            return;
          }
        }
      }
      hideInspectCard();
    }
  });
  el.addEventListener('mouseleave', () => { _dragStartX = null; _dragStartY = null; });

  window.addEventListener('keydown', e => {
    if (ui.activeTrade !== '3d') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (document.querySelector('#options-modal.open, #foundation-modal.open, #export-modal.open, #custom-save-modal.open, #panel-info-modal.open, #filename-prompt.open')) return;
    if (e.key === 'Escape') {
      if (_walkthrough) setWalkthrough(false);
      hideInspectCard();
      return;
    }
    if (!_walkthrough) return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
      e.preventDefault();
      _walkKeys.add(k);
    }
  });
  window.addEventListener('keyup', e => { _walkKeys.delete(e.key.toLowerCase()); });
  window.addEventListener('blur', () => { _walkKeys.clear(); });

  el.addEventListener('wheel', e => {
    e.preventDefault();
    _radius *= 1 + e.deltaY * 0.001;
    _radius  = Math.max(_minRadius, Math.min(_radius, _maxRadius));
  }, { passive: false });

  rebuildModel3D();
}

export function renderOnce() {
  if (renderer && _previewEnabled && _rafId === null) {
    updateCamera();
    renderer.render(scene, camera);
  }
}

function addBoxTo(group, sx, sy, sz, px, py, pz, mat, withEdges = false, castShadow = true) {
  const geom = new THREE.BoxGeometry(sx, sy, sz);
  const m = new THREE.Mesh(geom, mat);
  m.position.set(px, py, pz);
  if (castShadow && !mat.transparent) {
    m.castShadow = true;
    m.receiveShadow = true;
  } else {
    m.receiveShadow = true;
  }
  group.add(m);
  if (withEdges) {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom), matEdge);
    edges.position.set(px, py, pz);
    group.add(edges);
  }
  return m;
}

function addFinishedAperture3D(group, mod, dir, D, O) {
  const a = mod.aperture;
  if (!a) return;
  const horiz = (dir === 'north' || dir === 'south');
  const roW = a.ro_w_in * IN_TO_MM;
  const roH = a.ro_h_in * IN_TO_MM;
  const sillZ = (a.sill_in || 0) * IN_TO_MM;
  const gx = mod.width_mm / 2;
  const gz = sillZ + roH / 2;
  const trimT = 36;
  const trimD = D + O + 28;
  const trimY = (dir === 'south' || dir === 'west') ? (D - O) / 2 : (D + O) / 2;

  const box = (w, d, h, cx, cy, cz, mat, cast = true) => {
    if (horiz) addBoxTo(group, w, d, h, cx, cy, cz, mat, false, cast);
    else       addBoxTo(group, d, w, h, cy, -cx, cz, mat, false, cast);
  };

  // Perimeter casing trim (top, left, right, and bottom sill for windows)
  box(roW + trimT * 2, trimD, trimT, gx, trimY, sillZ + roH + trimT / 2 - 8, matTrim);
  box(trimT, trimD, roH, gx - roW / 2 - trimT / 2 + 8, trimY, gz, matTrim);
  box(trimT, trimD, roH, gx + roW / 2 + trimT / 2 - 8, trimY, gz, matTrim);
  if (a.type === 'window' || a.type === 'sliding') {
    box(roW + trimT * 2 + 24, trimD + 22, trimT, gx, trimY, sillZ - trimT / 2 + 8, matTrim);
  }

  if (a.type === 'window' || a.type === 'sliding') {
    // Glass + crisp white mullions
    box(roW - 24, 14, roH - 24, gx, D / 2, gz, matGlass, false);
    const mullW = 28;
    // Vertical center mullion
    box(mullW, 44, roH - 20, gx, D / 2, gz, matTrim);
    // Horizontal muntin bar (mid-rail)
    if (a.type === 'window') {
      box(roW - 20, 44, mullW, gx, D / 2, gz, matTrim);
    } else {
      // Sliding patio door bottom rail + handle
      box(roW - 20, 48, 60, gx, D / 2, sillZ + 30, matTrim);
      box(22, 70, 160, gx + 48, D / 2, sillZ + roH * 0.45, matHardware);
    }
  } else if (a.type === 'door' || a.type === 'double_door') {
    const leafT = 46;
    const isDouble = a.type === 'double_door';
    const leafW = isDouble ? (roW - 36) / 2 : (roW - 28);
    const leafStart = group.children.length;
    if (isDouble) {
      box(leafW, leafT, roH - 20, gx - leafW / 2 - 4, D / 2, gz, matDoorWood);
      box(leafW, leafT, roH - 20, gx + leafW / 2 + 4, D / 2, gz, matDoorWood);
      // Center astragal + dual brass handles
      box(24, leafT + 12, roH - 24, gx, D / 2, gz, matTrim);
      box(26, leafT + 44, 120, gx - 55, D / 2, sillZ + 940, matHardware);
      box(26, leafT + 44, 120, gx + 55, D / 2, sillZ + 940, matHardware);
    } else {
      box(leafW, leafT, roH - 20, gx, D / 2, gz, matDoorWood);
      // Upper lite window in exterior door
      if (!mod.interior) {
        box(leafW * 0.56, leafT + 8, roH * 0.24, gx, D / 2, sillZ + roH * 0.72, matGlass, false);
      }
      box(30, leafT + 48, 30, gx + leafW * 0.36, D / 2, sillZ + 940, matHardware);
    }
    const leaves = group.children.slice(leafStart);
    const hinges = [];
    for (const side of isDouble ? [-1,1] : [-1]) {
      const pivot = new THREE.Group();
      const x = gx + side * (roW/2 - 14);
      pivot.position.set(horiz ? x : D/2, horiz ? D/2 : -x, 0);
      pivot.userData.swing = -side;
      group.add(pivot);
      hinges.push(pivot);
    }
    for (const leaf of leaves) {
      const pivot = hinges[Number(isDouble && (horiz ? leaf.position.x : -leaf.position.y) > gx)];
      leaf.position.sub(pivot.position);
      pivot.add(leaf);
    }
  } else if (a.type === 'garage') {
    // Sectional garage door with horizontal panel seams and top lite row
    const panelCount = 4;
    const panelH = (roH - 24) / panelCount;
    for (let i = 0; i < panelCount; i++) {
      const pz = sillZ + 12 + panelH * (i + 0.5);
      box(roW - 24, 48, panelH - 8, gx, D / 2, pz, matGarageDoor);
    }
    // Top row glass lites
    const liteCount = roW > 3200 ? 4 : 2;
    const step = (roW - 240) / liteCount;
    for (let i = 0; i < liteCount; i++) {
      const lx = gx - (roW - 240) / 2 + step * (i + 0.5);
      box(step * 0.65, 56, panelH * 0.45, lx, D / 2, sillZ + roH - panelH * 0.52, matGlass, false);
    }
  }
}

// Build a panel's three.js group from its member list (the one source of truth,
// see members.js). Members are panel-local flat (x across width, z vertical);
// this maps them into the scene by `dir`, choosing the OSB face side, exactly as
// the old hand-written loops did. 3D output is identical by construction.
export function buildWall3D(mod, dir, xPos, yPos, zPos = 0) {
  if (isManifestSystem(mod.system)) return buildManifestWall3D(mod, dir, xPos, yPos, zPos);
  const group = new THREE.Group();
  const isInt = mod.interior;
  const D = isInt ? (3.5 * IN_TO_MM) : STUD_DEPTH;
  const O = isInt ? 0 : OSB_THICK;
  const finished = _visualMode === 'finished' && !_framingTransparent;
  const wallMat = _framingTransparent ? (isInt ? matIWallLumberT : matLumberT)
                : finished            ? matDrywall
                : (isInt ? matIWallLumber : matLumber);
  const osbMat  = _framingTransparent ? matOSBT : (finished ? matSiding : matOSB);
  const horiz = (dir === 'north' || dir === 'south');
  const osbAt = (dir === 'south' || dir === 'west') ? -O / 2 : D + O / 2;
  const innerAt = (dir === 'south' || dir === 'west') ? D + 6 : -6;

  for (const m of enumerateMembers(mod)) {
    const cx = m.x_mm + m.w_mm / 2;
    const cz = m.z_mm + m.h_mm / 2;
    if (m.role === 'sheathing') {
      if (O > 0) {
        const thick = finished ? O + 14 : O;
        const pos = finished
          ? ((dir === 'south' || dir === 'west') ? -thick / 2 : D + thick / 2)
          : osbAt;
        if (horiz) addBoxTo(group, m.w_mm, thick, m.h_mm, cx, pos, cz, osbMat);
        else       addBoxTo(group, thick, m.w_mm, m.h_mm, pos, -cx, cz, osbMat);
      }
      // Interior drywall face in Finished mode (reuses exact aperture-cutout sheathing rects)
      if (finished) {
        if (horiz) addBoxTo(group, m.w_mm, 14, m.h_mm, cx, innerAt, cz, matDrywall);
        else       addBoxTo(group, 14, m.w_mm, m.h_mm, innerAt, -cx, cz, matDrywall);
      }
    } else {
      for (const [y, d] of memberDepths(m, D)) {
        // y is measured in from the outside (OSB) face.
        const cy = (dir === 'south' || dir === 'west') ? y + d / 2 : D - y - d / 2;
        if (horiz) addBoxTo(group, m.w_mm, d, m.h_mm, cx, cy, cz, wallMat, !_framingTransparent && !finished);
        else       addBoxTo(group, d, m.w_mm, m.h_mm, cy, -cx, cz, wallMat, !_framingTransparent && !finished);
      }
    }
  }

  // Interior walls in Finished mode get smooth drywall faces on both sides
  if (finished && isInt && !mod.aperture) {
    const H = mod.height_mm || 96 * IN_TO_MM;
    if (horiz) addBoxTo(group, mod.width_mm, D + 24, H, mod.width_mm / 2, D / 2, H / 2, matDrywall);
    else       addBoxTo(group, D + 24, mod.width_mm, H, D / 2, -mod.width_mm / 2, H / 2, matDrywall);
  }

  // Apertures: detailed finished trim/mullions/doors in Finished mode, or clean glazing in Framing mode
  if (finished && mod.aperture) {
    addFinishedAperture3D(group, mod, dir, D, O);
  } else if (mod.aperture && (mod.aperture.type === 'window' || mod.aperture.type === 'sliding') && !_framingTransparent) {
    const a = mod.aperture;
    const roW = a.ro_w_in * IN_TO_MM;
    const roH = a.ro_h_in * IN_TO_MM;
    const sillZ = (a.sill_in || 0) * IN_TO_MM;
    const gx = mod.width_mm / 2;
    const gz = sillZ + roH / 2;
    const gy = D / 2;
    if (horiz) addBoxTo(group, roW - 20, 14, roH - 20, gx, gy, gz, matGlass, true, false);
    else       addBoxTo(group, 14, roW - 20, roH - 20, gy, -gx, gz, matGlass, true, false);
  }

  group.position.x = xPos;
  if (dir === 'north') group.position.y = -(yPos + D + O);
  else if (dir === 'south') group.position.y = -(yPos + D);
  else group.position.y = -yPos;
  group.position.z = zPos; // level base z (L1 = 0, L2 = FLOOR_TO_FLOOR_MM)

  return group;
}

function buildManifestWall3D(mod, dir, xPos, yPos, zPos = 0) {
  const group = new THREE.Group();
  const W = mod.width_mm;
  const D = mod.depth_mm;
  const H = mod.height_mm || 96 * IN_TO_MM;
  const matFrame = _framingTransparent ? matLumberT : matLumber;
  const matFace = _framingTransparent ? matOSBT : matOSB;
  const horiz = (dir === 'north' || dir === 'south');
  if (horiz) {
    addBoxTo(group, W, D, H, W / 2, D / 2, H / 2, matFrame);
    const faceY = (dir === 'north') ? 1 : D - 1;
    addBoxTo(group, W, 2, H, W / 2, faceY, H / 2, matFace);
  } else {
    addBoxTo(group, D, W, H, D / 2, -W / 2, H / 2, matFrame);
    const faceX = (dir === 'west') ? 1 : D - 1;
    addBoxTo(group, 2, W, H, faceX, -W / 2, H / 2, matFace);
  }
  group.position.x = xPos;
  if (dir === 'north') group.position.y = -(yPos + D);
  else if (dir === 'south') group.position.y = -yPos;
  else group.position.y = -yPos;
  group.position.z = zPos;
  return group;
}

// Build the foundation's three.js meshes from its params + the L1 silhouette.
// The geometry is DERIVED entirely by the shared pure module foundationSolids
// (foundation_geom.js) — the same source of truth the FreeCAD exporter uses.
// This function is now ONLY the render-side adapter: build the silhouette the
// pure function needs, then map each piece → addBoxTo. Pieces are world plan mm,
// z-DOWN (top of slab = z=0, centers negative); we apply the same min-origin
// offset + Y-mirror as the walls (see buildWall3D). Concrete-gray slab/beam,
// EPS-pink skirt.
function buildFoundation3D(foundation, minX, minY) {
  const region = regionForLevel('L1');
  const l1Walls = doc.entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
  const silhouette = {
    rects: region.rects,
    walls: l1Walls.map(w => ({ id: w.id, x_mm: w.x_mm, y_mm: w.y_mm, mod: w.mod, dir: w.dir })),
    containsPoint: region.containsPoint,
    cell_mm: region.cells ? region.cells.cell_mm : undefined,
  };

  for (const pc of foundationSolids(foundation.params, silhouette)) {
    if (pc.kind === 'beam'  && !_showBeam)  continue;
    if (pc.kind === 'skirt' && !_showSkirt) continue;
    const mat = pc.kind === 'skirt' ? matEPS : matConcrete;
    addBoxTo(modelRoot, pc.dims.dx_mm, pc.dims.dy_mm, pc.dims.dz_mm,
      pc.center.x_mm - minX,
      -(pc.center.y_mm - minY), // scene Y is negated (see buildWall3D)
      pc.center.z_mm, mat);
  }
}

// Rebuild the scene from the document. Disposes prior geometry (no leak).
export function rebuildModel3D() {
  if (!modelRoot) return;
  if (!_previewEnabled) { _dirty = true; return; }
  modelRoot.traverse(obj => { if ((obj.isMesh || obj.isLineSegments) && obj.geometry) obj.geometry.dispose(); });
  modelRoot.clear();
  walkingPlan = [];

  _framingTransparent = _renderMode === 'foundation-review';

  // Framing entities drive the scene extent; the foundation derives from them.
  const placed = doc.entities.filter(e => e.kind === 'wall' || e.kind === 'iwall');
  const foundation = doc.entities.find(e => e.kind === 'foundation');
  if (placed.length === 0) {
    hasFitted = false;
    startLoop();
    return;
  }

  const minX = Math.min(...placed.map(p => p.x_mm));
  const minY = Math.min(...placed.map(p => p.y_mm));
  originX = minX; originY = minY;
  // L2 sits directly on top of the Story-1 walls (no joist gap modelled yet): the
  // L2 base Z = the tallest L1 wall top. Derived from the real L1 panels, not the
  // doc floor-to-floor constant, so the standin floor + L2 walls land flush on
  // the L1 top plate. (Refined when the flooring/height features add the gap.)
  const l1Walls = placed.filter(p => (p.level || 'L1') === 'L1');
  const l2BaseZ = l1Walls.length
    ? Math.max(...l1Walls.map(p => isManifestSystem(p.mod.system)
      ? (p.mod.height_mm || 96 * IN_TO_MM)
      : panelHeightMM(enumerateMembers(p.mod)))) : 0;
  const zForLevel = id => (id === 'L2' ? l2BaseZ : 0);
  // Every level at its real Z: L1 walls at z=0, L2 walls flush on the L1 top (§6).
  for (const p of placed) {
    const grp = buildWall3D(p.mod, p.dir, p.x_mm - minX, p.y_mm - minY, zForLevel(p.level));
    grp.userData.entityId = p.id;
    grp.userData.stage = p.level === 'L2' ? 4 : p.kind === 'iwall' ? 3 : 2;
    modelRoot.add(grp);
    if (p.level !== 'L2') walkingPlan.push({panel:p, group:grp, ...getModuleBBox(p.mod,p.dir)});
  }

  // Non-structural interior fixture scale blocks (toggleable in 3D Preview)
  if (_showFixtures && _renderMode !== 'foundation-review') {
    for (const f of doc.entities) {
      if (f.kind !== 'fixture') continue;
      const bb = getFixtureBBox(f.mod, f.dir);
      const h = f.mod.height_mm || 900;
      const zBase = zForLevel(f.level || 'L1');
      addBoxTo(
        modelRoot,
        bb.w, bb.h, h,
        (f.x_mm + bb.w / 2) - minX,
        -((f.y_mm + bb.h / 2) - minY),
        zBase + h / 2,
        fixtureMaterial(f.mod.color),
      );
    }
  }

  const beforeFloor = modelRoot.children.length;
  // L2 floor standin + parametric 2x12 floor joists (with stair cutout) in 3D Preview.
  const l2 = doc.levels.find(l => l.id === 'L2');
  if (l2 && _showFloor) {
    const region = regionForLevel('L1');
    if (region.isEnclosed) {
      if (ui.activeTrade === '3d') {
        const { joists } = generateFloorJoists(region, doc.entities, l2BaseZ);
        for (const j of joists) {
          addBoxTo(modelRoot, j.dx, j.dy, j.dz, j.cx - minX, -(j.cy - minY), j.cz, matJoist);
        }
      }
      for (const r of mergeVerticalStrips(region.rects)) {
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(r.w_mm, r.h_mm), matFloorStandin);
        plane.position.set(
          r.x_mm - minX + r.w_mm / 2,
          -(r.y_mm - minY + r.h_mm / 2), // scene Y is negated (see buildWall3D)
          l2BaseZ,
        );
        modelRoot.add(plane);
      }
      // Conceptual L2 stair-opening zone (skipped when an explicit Stairs fixture exists).
      const hasExplicitStairs = doc.entities.some(e => e.kind === 'fixture' && e.fixtureType === 'stairs');
      if (_showStair && !hasExplicitStairs && region.bbox_mm) {
        const b = region.bbox_mm;
        const stairW = 4 * 12 * IN_TO_MM;
        const stairL = 10 * 12 * IN_TO_MM;
        const availW = b.maxX - b.minX;
        const availH = b.maxY - b.minY;
        if (availW > stairW + 600 && availH > stairL + 600) {
          const sx = b.minX + availW * 0.28;
          const sy = b.minY + availH * 0.5;
          const stairPlane = new THREE.Mesh(new THREE.PlaneGeometry(stairW, stairL), matStairZone);
          stairPlane.position.set(sx - minX, -(sy - minY), l2BaseZ + 12);
          modelRoot.add(stairPlane);
        }
      }
    }
  }

  for (const object of modelRoot.children.slice(beforeFloor)) object.userData.stage = 4;
  // Parametric conceptual roof framing OR sloped standing-seam finished roof with fascia.
  if (_showRoof && _renderMode !== 'foundation-review' && (ui.activeTrade === '3d' || _visualMode === 'finished')) {
    const l2Walls = placed.filter(p => p.level === 'L2');
    const topLevel = l2Walls.length ? 'L2' : 'L1';
    const topWalls = l2Walls.length ? l2Walls : l1Walls;
    const topRegion = regionForLevel(topLevel);
    if (topRegion.isEnclosed && topWalls.length && topRegion.bbox_mm) {
      const topH = Math.max(...topWalls.map(p => isManifestSystem(p.mod.system)
        ? (p.mod.height_mm || 96 * IN_TO_MM)
        : panelHeightMM(enumerateMembers(p.mod))));
      const topZ = zForLevel(topLevel) + topH;
      const roof = generateRoofFraming(topRegion, topZ, doc.project.roof);
      const finished = _visualMode === 'finished';
      const group = new THREE.Group();
      group.userData.stage = 5;
      modelRoot.add(group);
      for (const piece of [...roof.rafters, ...roof.decks]) {
        const material = piece.role ? (finished ? matFascia : matRafter) : (finished ? matStandingSeam : matRoof);
        const mesh = addBoxTo(group, piece.dx, piece.dy, piece.dz,
          piece.cx - minX, minY - piece.cy, piece.cz, material);
        mesh.rotation.x = piece.angle;
      }
      if (finished && roof.decks.length === 2) {
        const d = roof.decks[0];
        const y = (roof.bounds.minY + roof.bounds.maxY) / 2;
        addBoxTo(group,d.dx+25,170,56,d.cx-minX,minY-y,d.cz+roof.rise/2+9,matFascia);
        for (const sign of [-1,1]) {
          addBoxTo(group,52,135,240,d.cx-minX+sign*(d.dx-36)/2,minY-y,d.cz+roof.rise/2-97,matFascia);
        }
      }
      if (finished && roof.bounds) {
        // Extrude the end profile across the enclosed footprint to close the loft.
        const b = roof.bounds, d = b.maxY-b.minY;
        const eave = roof.rise * (roof.run * roof.decks.length - d) / (2*roof.run);
        const profile = new THREE.Shape();
        profile.moveTo(0,0);
        profile.lineTo(d,0);
        profile.lineTo(d, 110 + (roof.decks.length === 2 ? eave : roof.rise-eave));
        if (roof.decks.length === 2) profile.lineTo(d/2, 110 + roof.rise);
        profile.lineTo(0,110 + eave);
        profile.closePath();
        const loft = new THREE.Mesh(new THREE.ExtrudeGeometry(profile, {depth:b.maxX-b.minX, bevelEnabled:false}), matSiding);
        loft.rotation.set(Math.PI/2,0,Math.PI/2,'ZXY');
        loft.position.set(b.minX-minX,minY-b.maxY,topZ);
        loft.castShadow = true;
        group.add(loft);
      }
    }
  }

  // Foundation: a single derived entity (params only). Geometry is recomputed
  // here from the L1 silhouette + params, exactly like the floor standin — so a
  // regenerate is free. Rendered SOLID in both modes; only the framing ghosts.
  const beforeFoundation = modelRoot.children.length;
  if (foundation) buildFoundation3D(foundation, minX, minY);
  for (const object of modelRoot.children.slice(beforeFoundation)) object.userData.stage = 1;
  showBuildStep();

  const box    = new THREE.Box3().setFromObject(modelRoot);
  const center = new THREE.Vector3(); box.getCenter(center);
  const size   = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 3000;

  _target.copy(center);
  _sceneExtent = maxDim;
  _sceneMinZ = Number.isFinite(box.min.z) ? Math.min(0, box.min.z) : 0;

  _minRadius = maxDim * 1.2;
  _maxRadius = maxDim * 12;

  if (!hasFitted) {
    _radius = maxDim * 2.35;
    hasFitted = true;
  } else {
    _radius = Math.max(_minRadius, Math.min(_radius, _maxRadius));
  }

  updateSunAndEnvironment();
  startLoop();
}

// Recenter + refit radius (e.g. "fit" button or tab switch after big edits).
export function fitCamera() { hasFitted = false; rebuildModel3D(); }

// Move the single renderer between the small preview panel and the big 3D tab.
export function setViewport(tab) {
  if (!renderer) return;
  const el = renderer.domElement;
  if (tab === '3d') {
    const wrap = document.getElementById('canvas3d-wrap');
    wrap.appendChild(el);
    resize3d();
  } else {
    const prev = document.getElementById('preview-container');
    prev.appendChild(el);
    renderer.setSize(236, 236);
    camera.aspect = 1;
    camera.updateProjectionMatrix();
  }
}

export function resize3d() {
  const wrap = document.getElementById('canvas3d-wrap');
  if (!renderer || !wrap || wrap.clientWidth === 0) return;
  renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  camera.aspect = wrap.clientWidth / wrap.clientHeight;
  camera.updateProjectionMatrix();
}
