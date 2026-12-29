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
let _azimuth         = 0;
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

// Procedural wood-grain & OSB flake textures (offscreen canvas, zero network/assets).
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

const texPine  = makeWoodTexture('#deb068', '#9c6e2c');
const texIPine = makeWoodTexture('#e3ca9e', '#a88a5a');
const texOSB   = makeOsbTexture();

const matLumber      = new THREE.MeshStandardMaterial({ color: 0xe3b972, map: texPine, roughness: 0.78, metalness: 0.02 });
const matOSB         = new THREE.MeshStandardMaterial({ color: 0xd0be96, map: texOSB, roughness: 0.88, metalness: 0.0 });
const matIWallLumber = new THREE.MeshStandardMaterial({ color: 0xe5cca2, map: texIPine, roughness: 0.80, metalness: 0.02 });
const matGlass       = new THREE.MeshStandardMaterial({ color: 0x7ec8e3, transparent: true, opacity: 0.36, roughness: 0.14, metalness: 0.18, side: THREE.DoubleSide, depthWrite: false });
const matEdge        = new THREE.LineBasicMaterial({ color: 0x3b2c1a, transparent: true, opacity: 0.38 });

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
let _showRoof     = false;
let _showFloor    = true;
let _showStair    = true;
let _showFixtures = true;

// First-person walkthrough camera state
let _walkthrough = false;
const _walkPos = new THREE.Vector3(0, 0, 1650);
let _walkYaw = 0;
let _walkPitch = 0;
const _walkKeys = new Set();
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

export function setWalkthrough(on) {
  _walkthrough = !!on;
  const btn = document.getElementById('v3d-walkthrough');
  if (btn) {
    btn.textContent = _walkthrough ? 'Exit Walkthrough' : 'Walkthrough (WASD)';
    btn.style.background = _walkthrough ? '#2e7d32' : '#16213e';
    btn.style.color = _walkthrough ? '#fff' : '#ffd54f';
  }
  if (_walkthrough) {
    _walkPos.set(_target.x, _target.y, 1650);
    _walkYaw = 0;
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

function updateCamera() {
  if (_walkthrough) {
    const speed = 110;
    const fx = Math.cos(_walkYaw), fy = Math.sin(_walkYaw);
    const rx = Math.sin(_walkYaw), ry = -Math.cos(_walkYaw);
    if (_walkKeys.has('w') || _walkKeys.has('arrowup'))    { _walkPos.x += fx * speed; _walkPos.y += fy * speed; }
    if (_walkKeys.has('s') || _walkKeys.has('arrowdown'))  { _walkPos.x -= fx * speed; _walkPos.y -= fy * speed; }
    if (_walkKeys.has('d') || _walkKeys.has('arrowright')) { _walkPos.x += rx * speed; _walkPos.y += ry * speed; }
    if (_walkKeys.has('a') || _walkKeys.has('arrowleft'))  { _walkPos.x -= rx * speed; _walkPos.y -= ry * speed; }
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
  const tick = () => {
    _rafId = requestAnimationFrame(tick);
    if (_dragStartX === null) {
      // Damp azimuth speed toward DEFAULT_SPEED, preserve direction.
      const sign = _azimuthSpeed >= 0 ? 1 : -1;
      _azimuthSpeed += (DEFAULT_SPEED * sign - _azimuthSpeed) * 0.008;
    }
    _azimuth += _azimuthSpeed;
    updateCamera();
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

export function init3d() {
  const previewContainer = document.getElementById('preview-container');
  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(236, 236);
  renderer.setClearColor(0x111828);
  previewContainer.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(45, 1, 1, 100000);

  scene.add(new THREE.HemisphereLight(0xf2f7ff, 0x3b4252, 0.95));
  const dirLight = new THREE.DirectionalLight(0xfff6e8, 0.95);
  dirLight.position.set(2500, 3500, 5000);
  scene.add(dirLight);
  const fillLight = new THREE.DirectionalLight(0x9ec5ff, 0.35);
  fillLight.position.set(-3000, -2500, 2000);
  scene.add(fillLight);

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

function addBoxTo(group, sx, sy, sz, px, py, pz, mat, withEdges = false) {
  const geom = new THREE.BoxGeometry(sx, sy, sz);
  const m = new THREE.Mesh(geom, mat);
  m.position.set(px, py, pz);
  group.add(m);
  if (withEdges) {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geom), matEdge);
    edges.position.set(px, py, pz);
    group.add(edges);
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
  const wallMat = _framingTransparent ? (isInt ? matIWallLumberT : matLumberT)
                                      : (isInt ? matIWallLumber : matLumber);
  const osbMat  = _framingTransparent ? matOSBT : matOSB;
  const horiz = (dir === 'north' || dir === 'south');
  const osbAt = (dir === 'south' || dir === 'west') ? -O / 2 : D + O / 2;

  for (const m of enumerateMembers(mod)) {
    const cx = m.x_mm + m.w_mm / 2;
    const cz = m.z_mm + m.h_mm / 2;
    if (m.role === 'sheathing') {
      if (O <= 0) continue;
      if (horiz) addBoxTo(group, m.w_mm, O, m.h_mm, cx, osbAt, cz, osbMat);
      else       addBoxTo(group, O, m.w_mm, m.h_mm, osbAt, -cx, cz, osbMat);
    } else {
      for (const [y, d] of memberDepths(m, D)) {
        // y is measured in from the outside (OSB) face.
        const cy = (dir === 'south' || dir === 'west') ? y + d / 2 : D - y - d / 2;
        if (horiz) addBoxTo(group, m.w_mm, d, m.h_mm, cx, cy, cz, wallMat, !_framingTransparent);
        else       addBoxTo(group, d, m.w_mm, m.h_mm, cy, -cx, cz, wallMat, !_framingTransparent);
      }
    }
  }

  // Translucent sky-blue glazing pane inside window / sliding-door rough openings
  if (mod.aperture && (mod.aperture.type === 'window' || mod.aperture.type === 'sliding') && !_framingTransparent) {
    const a = mod.aperture;
    const roW = a.ro_w_in * IN_TO_MM;
    const roH = a.ro_h_in * IN_TO_MM;
    const sillZ = (a.sill_in || 0) * IN_TO_MM;
    const gx = mod.width_mm / 2;
    const gz = sillZ + roH / 2;
    const gy = D / 2;
    if (horiz) addBoxTo(group, roW - 20, 14, roH - 20, gx, gy, gz, matGlass, true);
    else       addBoxTo(group, 14, roW - 20, roH - 20, gy, -gx, gz, matGlass, true);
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
  if (!_previewEnabled) { _dirty = true; return; }
  modelRoot.traverse(obj => { if ((obj.isMesh || obj.isLineSegments) && obj.geometry) obj.geometry.dispose(); });
  modelRoot.clear();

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
    modelRoot.add(grp);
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

  // Parametric conceptual roof framing (2x10 rafters @ 24" OC + sheathing cap).
  if (_showRoof && ui.activeTrade === '3d' && _renderMode !== 'foundation-review') {
    const l2Walls = placed.filter(p => p.level === 'L2');
    const topLevel = l2Walls.length ? 'L2' : 'L1';
    const topWalls = l2Walls.length ? l2Walls : l1Walls;
    const topRegion = regionForLevel(topLevel);
    if (topRegion.isEnclosed && topWalls.length) {
      const topH = Math.max(...topWalls.map(p => isManifestSystem(p.mod.system)
        ? (p.mod.height_mm || 96 * IN_TO_MM)
        : panelHeightMM(enumerateMembers(p.mod))));
      const topZ = zForLevel(topLevel) + topH;
      const { rafters, deck } = generateRoofFraming(topRegion, topZ);
      for (const rf of rafters) {
        addBoxTo(modelRoot, rf.dx, rf.dy, rf.dz, rf.cx - minX, -(rf.cy - minY), rf.cz, matRafter);
      }
      if (deck) {
        addBoxTo(modelRoot, deck.dx, deck.dy, deck.dz, deck.cx - minX, -(deck.cy - minY), deck.cz, matRoof);
      }
    }
  }

  // Foundation: a single derived entity (params only). Geometry is recomputed
  // here from the L1 silhouette + params, exactly like the floor standin — so a
  // regenerate is free. Rendered SOLID in both modes; only the framing ghosts.
  if (foundation) buildFoundation3D(foundation, minX, minY);

  const box    = new THREE.Box3().setFromObject(modelRoot);
  const center = new THREE.Vector3(); box.getCenter(center);
  const size   = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 3000;

  _target.copy(center);

  _minRadius = maxDim * 3.25;
  _maxRadius = maxDim * 12;

  if (!hasFitted) {
    _radius = _minRadius;
    hasFitted = true;
  } else {
    _radius = Math.max(_minRadius, Math.min(_radius, _maxRadius));
  }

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
  if (!wrap || wrap.clientWidth === 0) return;
  renderer.setSize(wrap.clientWidth, wrap.clientHeight);
  camera.aspect = wrap.clientWidth / wrap.clientHeight;
  camera.updateProjectionMatrix();
}
