// =====================================================
// CARD PREVIEW 3D — orbital spin on iso-library card hover.
//
// Single shared WebGL renderer (re-parented per hover).
// No user controls — pure auto-rotation.
// =====================================================
import * as THREE from 'three';
import { buildWall3D } from './render3d.js';

const POPOUT_SIZE = 120;                       // crisp pop-out 3D hover preview
const SPEED       = 2 * Math.PI / (7 * 60);  // one rev per ~7 s at 60 fps
const _POLAR      = Math.PI * 9 / 32;        // 51° from zenith = 39° above horizontal
const START_AZIM  = Math.PI * 0.25;          // consistent start pose matching iso thumbnail angle

let _renderer = null;
let _scene, _camera, _modelRoot;
let _azimuth = 0;
const _target = new THREE.Vector3();
let _radius   = 5000;
let _rafId    = null;
let _activeCard = null;
let _popoutEl   = null;
const _thumbCache = new Map();

function ensureRenderer(w, h) {
  if (!_renderer) {
    _renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    _renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    _renderer.setClearColor(0x0d1528, 1);

    _popoutEl = document.createElement('div');
    _popoutEl.style.cssText =
      'position:fixed;z-index:9000;pointer-events:none;border-radius:8px;' +
      'border:1px solid #4fc3f7;box-shadow:0 8px 24px rgba(0,0,0,0.65);overflow:hidden;background:#0d1528;';
    _popoutEl.appendChild(_renderer.domElement);

    _scene = new THREE.Scene();
    _camera = new THREE.PerspectiveCamera(42, 1, 1, 100000);
    _scene.add(new THREE.HemisphereLight(0xf2f7ff, 0x3b4252, 0.95));
    const dl = new THREE.DirectionalLight(0xfff6e8, 0.95);
    dl.position.set(2500, 3500, 5000);
    _scene.add(dl);
    const fl = new THREE.DirectionalLight(0x9ec5ff, 0.35);
    fl.position.set(-3000, -2500, 2000);
    _scene.add(fl);
    _modelRoot = new THREE.Group();
    _scene.add(_modelRoot);
  }
  _renderer.setSize(w, h);
  _camera.aspect = w / h;
  _camera.updateProjectionMatrix();
}

function loadMod(mod) {
  _modelRoot.traverse(obj => { if ((obj.isMesh || obj.isLineSegments) && obj.geometry) obj.geometry.dispose(); });
  _modelRoot.clear();
  _modelRoot.add(buildWall3D(mod, 'north', 0, 0));

  const box  = new THREE.Box3().setFromObject(_modelRoot);
  box.getCenter(_target);
  const size   = box.getSize(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z) || 3000;
  _radius = maxDim * 1.56;
}

function startLoop() {
  if (_rafId !== null) return;
  const tick = () => {
    _rafId = requestAnimationFrame(tick);
    _azimuth += SPEED;
    const sp = Math.sin(_POLAR), cp = Math.cos(_POLAR);
    const sa = Math.sin(_azimuth), ca = Math.cos(_azimuth);
    _camera.position.set(
      _target.x + _radius * sp * ca,
      _target.y + _radius * sp * sa,
      _target.z + _radius * cp
    );
    _camera.up.set(0, 0, 1);
    _camera.lookAt(_target);
    _renderer.render(_scene, _camera);
  };
  _rafId = requestAnimationFrame(tick);
}

function stopLoop() {
  if (_rafId !== null) { cancelAnimationFrame(_rafId); _rafId = null; }
}

export function cardHover(card, mod) {
  if (_activeCard === card) return;
  if (_activeCard) cardLeave(_activeCard);
  _activeCard = card;

  ensureRenderer(POPOUT_SIZE, POPOUT_SIZE);
  const rect = card.getBoundingClientRect();
  const left = Math.max(8, Math.min(window.innerWidth - POPOUT_SIZE - 8, rect.left));
  const top  = Math.max(8, rect.top - POPOUT_SIZE - 8);
  _popoutEl.style.left = `${left}px`;
  _popoutEl.style.top  = `${top}px`;

  _azimuth = START_AZIM;
  loadMod(mod);

  document.body.appendChild(_popoutEl);
  startLoop();
}

export function cardLeave(card) {
  if (_activeCard !== card) return;
  stopLoop();
  if (_popoutEl?.parentNode) _popoutEl.remove();
  _activeCard = null;
}

// Render a crisp 2x DPI Retina thumbnail (default 112 CSS px -> 224x224 px)
// using the current wood/OSB/edge-line/glass 3D materials. Cached per module ID.
export function renderRetinaThumbnail(mod, cssSize = 112) {
  if (!mod || typeof document === 'undefined') return null;
  const key = `${mod.id}@${cssSize}`;
  if (_thumbCache.has(key)) return _thumbCache.get(key);
  try {
    ensureRenderer(cssSize, cssSize);
    const prevPr = _renderer.getPixelRatio();
    _renderer.setPixelRatio(2);
    _renderer.setSize(cssSize, cssSize, false);
    loadMod(mod);
    const sp = Math.sin(_POLAR), cp = Math.cos(_POLAR);
    const sa = Math.sin(START_AZIM), ca = Math.cos(START_AZIM);
    _camera.position.set(
      _target.x + _radius * sp * ca,
      _target.y + _radius * sp * sa,
      _target.z + _radius * cp
    );
    _camera.up.set(0, 0, 1);
    _camera.lookAt(_target);
    _renderer.render(_scene, _camera);
    const url = _renderer.domElement.toDataURL('image/png');
    _renderer.setPixelRatio(prevPr);
    if (url && url.startsWith('data:image/png')) {
      _thumbCache.set(key, url);
      return url;
    }
  } catch (_) {
    // Headless or WebGL-unavailable environment: caller falls back to static PNG.
  }
  return null;
}
