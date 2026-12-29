import { canSwap, suggestRepair } from './repairs.js';
// =====================================================
// UI — sidebar, toolbar, tab switching, hotkeys, and canvas event handlers.
// All DOM wiring lives here; initUI() attaches listeners (module scope means
// no inline onclick, so buttons are wired by id).
// =====================================================
import { doc, ui, view, history, future, ensureLevel2 } from './state.js';
import {
  MODULES, INTERIOR_MODULES, APERTURE_MODULES, INT_APERTURE_MODULES, HOUSE_DOOR_MODULES,
  DIRECTIONS, ROTATE_CW, DIR_COLORS, ZOOM_MIN, ZOOM_MAX, ZOOM_STEP,
} from './constants.js';
import { getModuleBBox, isHorizontal } from './geometry.js';
import { mmToPx, pxToMm } from './view.js';
import { findSnap, wouldOverlap } from './snap.js';
import { regionForLevel } from './region.js';
import { markModelChanged, requestDraw } from './app.js';
import { resizeCanvas } from './render2d.js';
import { houseExportReady } from './export_gate.js';
import { setViewport, resize3d, set3dPreviewEnabled } from './render3d.js';
import { cardHover, cardLeave, renderRetinaThumbnail } from './card_preview3d.js';
import { exportJSON, saveLayout, loadLayout } from './io.js';
import { exportFcstd } from './fcstd.js';
import { exportIfc, ifcFilename } from './ifc.js';
import { exportFabDrawings } from './render_fab.js';
import { generateBuildSummary } from './render_summary.js';
import { framingEditable } from './trades.js';
import { reopenProjectOptions } from './options.js';
import { footprintDimensions, findRoomAt, roomNameKey } from './spatial.js';
import { FIXTURES, placedFixtureEntity, getFixtureBBox, fixtureIconSVG } from './fixtures.js';
import { serializeDoc } from './serialize.js';
import { buildShareUrl, encodeSharePayload } from './share.js';
import { setActiveChallenge, missionPassed, renderMissionHud, resolveVillageUrl } from './challenges.js';
import { autoAssignCrew, computeHorizontalMirror } from './advisor.js';
import { openPanelInfo, closePanelInfo } from './panel_info.js';
import { activeSystem, isManifestSystemActive, manifestPaletteModules, manifestSystemNames } from './systems.js';
import { showSystemDisabled } from './notices.js';
import { saveCustomModuleFromDocument } from './custom_save.js';
import { customAssemblyBounds, ensureBuiltinLibrary, loadLibraryZipFiles, renderCustomLibrary } from './custom_library.js';
import { explodeAssembly } from './assembly_translate.js';
import { placedWallEntity } from './placement.js';

const canvas = document.getElementById('design-canvas');

// =====================================================
// SIDEBAR
// =====================================================
// Begin placing a module facing `dir`.
function pickModule(mod, dir) {
  if (!framingEditable()) return; // framing locked after advancing — no placing
  if (isManifestSystemActive() && mod.interior) {
    showSystemDisabled('Interior wall placement');
    return;
  }
  // Interior partitions have no inside/outside face, so they need only TWO
  // orientations: horizontal (north) or vertical (east). Collapse any N/S→north,
  // E/W→east; R toggles between the two (see rotateCW).
  if (mod.interior) dir = isHorizontal(dir) ? 'north' : 'east';
  clearToolModes();
  ui.dragState = { mod, dir };
  canvas.style.cursor = 'copy';
  requestDraw();
}

function pickCustomAssembly(entry) {
  if (!framingEditable()) return;
  clearToolModes();
  const bounds = customAssemblyBounds(entry, activeSystem());
  ui.dragState = {
    assembly: entry,
    mod: {
      id: entry.id,
      label: entry.title,
      width_mm: bounds.width_mm,
      height_mm: 0,
      depth_mm: bounds.depth_mm,
      system: entry.interface.system,
    },
    dir: ui.placeDir || 'north',
  };
  canvas.style.cursor = 'copy';
  requestDraw();
}

// ---- Library category tabs (Walls / Windows / Doors / Interior) -------------
const LIB_TABS = [
  { id: 'walls',    label: 'Walls' },
  { id: 'windows',  label: 'Windows' },
  { id: 'doors',    label: 'Doors' },
  { id: 'interior', label: 'Interior' },
  { id: 'fixtures', label: 'Fixtures' },
  { id: 'assemblies', label: 'Assemblies' },
];

function categoryMods(cat) {
  if (isManifestSystemActive()) {
    if (cat !== 'walls') return [];
    return manifestPaletteModules(activeSystem().id);
  }
  switch (cat) {
    case 'windows':  return APERTURE_MODULES.filter(m => m.aperture.type === 'window');
    case 'doors':    return APERTURE_MODULES.filter(m => m.aperture.type !== 'window' && !m.retired).concat(HOUSE_DOOR_MODULES);
    case 'interior': return [...INTERIOR_MODULES, ...INT_APERTURE_MODULES];
    case 'walls':
    default:         return MODULES;
  }
}

function buildLibTabs() {
  const el = document.getElementById('lib-tabs');
  el.innerHTML = '';
  LIB_TABS.forEach(t => {
    const b = document.createElement('button');
    b.className = 'lib-tab' + (ui.libCategory === t.id ? ' active' : '');
    b.textContent = t.label;
    b.disabled = isManifestSystemActive() && !['walls', 'fixtures', 'assemblies'].includes(t.id);
    b.addEventListener('click', () => {
      if (isManifestSystemActive() && !['walls', 'fixtures', 'assemblies'].includes(t.id)) {
        showSystemDisabled(t.id === 'interior' ? 'Interior wall placement' : 'Aperture placement');
        return;
      }
      ui.libCategory = t.id;
      buildLibTabs();
      buildDirSelector();   // collapse to N/S + E/W for interior; full NESW otherwise
      buildSidebar();
    });
    el.appendChild(b);
  });
}

function pickFixture(fixture) {
  if (!framingEditable()) return;
  clearToolModes();
  ui.dragState = {
    fixture,
    mod: {
      id: `fixture_${fixture.id}`,
      label: fixture.label,
      width_mm: fixture.width_mm,
      depth_mm: fixture.depth_mm,
      height_mm: fixture.height_mm,
      color: fixture.color,
      fixture: true,
    },
    dir: ui.placeDir || 'north',
  };
  canvas.style.cursor = 'copy';
  requestDraw();
}

function fixtureCard(fixture) {
  const item = document.createElement('div');
  item.className = 'iso-item';
  item.style.borderStyle = 'dashed';
  item.style.borderColor = fixture.color;
  item.title = `${fixture.label} — click to place, press R to rotate`;
  item.innerHTML =
    fixtureIconSVG(fixture) +
    `<div class="iso-text">` +
      `<div class="iso-label">${fixture.label}</div>` +
      `<div class="iso-hint">${fixture.hint}</div>` +
    `</div>`;
  item.addEventListener('click', () => pickFixture(fixture));
  return item;
}

function buildSidebar() {
  const lib = document.getElementById('module-library');
  lib.innerHTML = '';
  if (isManifestSystemActive() && !['walls', 'fixtures', 'assemblies'].includes(ui.libCategory)) ui.libCategory = 'walls';
  if (isManifestSystemActive() && ui.libCategory !== 'assemblies') ensureBuiltinLibrary(activeSystem());
  if (ui.libCategory === 'assemblies') {
    renderCustomLibrary(lib, { onPick: pickCustomAssembly, manifest: activeSystem() });
    return;
  }
  if (ui.libCategory === 'fixtures') {
    FIXTURES.forEach(f => lib.appendChild(fixtureCard(f)));
    return;
  }
  const mods = categoryMods(ui.libCategory);
  if (isManifestSystemActive() && mods.length === 0) {
    const note = document.createElement('div');
    note.className = 'system-disabled-note';
    note.textContent = `Only exterior wall modules are enabled for ${manifestSystemNames().short}.`;
    lib.appendChild(note);
    return;
  }
  const make = ui.libMode === 'iso' ? isoCard : iconCard;
  mods.forEach(mod => lib.appendChild(make(mod)));
}

// Short "where it's used" hint shown under each card label.
function moduleHint(mod) {
  if (mod.aperture) {
    const t = mod.aperture.type;
    if (t === 'window') return 'Window rough opening';
    if (mod.interior)   return 'Interior door opening';
    if (t === 'garage')      return 'Garage door opening';
    if (t === 'sliding')     return 'Sliding patio door';
    if (t === 'double_door') return 'Double exterior door';
    return 'Exterior door opening';
  }
  return mod.interior ? 'Interior partition wall' : 'Exterior load-bearing wall';
}

// ---- ISO MODE: one baked isometric thumbnail per module; NESW selector sets
// the placement direction (one image instead of four per module). ------------
function isoCard(mod) {
  const item = document.createElement('div');
  item.className = 'iso-item' + (mod.interior ? ' interior' : '');
  item.title = `${mod.label} — places facing ${ui.placeDir}; press R to rotate`;
  item.innerHTML =
    `<img src="${mod.thumb || `thumbs/${mod.id}.png`}" alt="${mod.label}" loading="lazy">` +
    `<div class="iso-text">` +
      `<div class="iso-label">${mod.label}</div>` +
      `<div class="iso-hint">${moduleHint(mod)}</div>` +
    `</div>` +
    `<button type="button" class="iso-info-btn" title="How this panel is built" style="position:absolute;top:4px;right:4px;width:18px;height:18px;border-radius:50%;border:1px solid #3a5a8a;background:#16213e;color:#9fd8ff;font-size:10px;line-height:1;cursor:pointer;padding:0;">?</button>`;
  // Upgrade thumbnail to 2x Retina live-rendered wood/OSB/edge/glass snapshot
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      const img = item.querySelector('img');
      if (!img) return;
      const hiDpi = renderRetinaThumbnail(mod, 112);
      if (hiDpi) img.src = hiDpi;
    });
  }
  item.querySelector('.iso-info-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openPanelInfo(mod);
  });
  item.addEventListener('click',      () => pickModule(mod, ui.placeDir));
  item.addEventListener('mouseenter', () => cardHover(item, mod));
  item.addEventListener('mouseleave', () => cardLeave(item));
  return item;
}

// ---- ICON MODE: Marcin's per-direction SVG icons (4 per module). ------------
function apertureThumb(mod) {
  const t = mod.aperture.type;
  const arc = 'fill="none" stroke="rgba(120,160,200,0.6)" stroke-width="1.2"';
  const jamb = (x) => `<line x1="${x}" y1="14" x2="${x}" y2="30" stroke="#4fc3f7" stroke-width="1.5"/>`;
  let body;
  if (t === 'window') {
    body = `<line x1="14" y1="20" x2="30" y2="20" stroke="#9fd8ff" stroke-width="1.5"/>
            <line x1="14" y1="24" x2="30" y2="24" stroke="#9fd8ff" stroke-width="1.5"/>${jamb(14)}${jamb(30)}`;
  } else if (t === 'double_door') {
    body = `<line x1="14" y1="30" x2="14" y2="18" stroke="#4fc3f7" stroke-width="1.5"/>
            <line x1="30" y1="30" x2="30" y2="18" stroke="#4fc3f7" stroke-width="1.5"/>
            <path d="M14 30 A8 8 0 0 1 22 22" ${arc}/><path d="M30 30 A8 8 0 0 0 22 22" ${arc}/>`;
  } else if (t === 'sliding') {
    body = `<line x1="13" y1="21" x2="23" y2="21" stroke="#4fc3f7" stroke-width="2"/>
            <line x1="21" y1="25" x2="31" y2="25" stroke="#4fc3f7" stroke-width="2"/>`;
  } else if (t === 'garage') {
    body = `<line x1="13" y1="19" x2="31" y2="19" stroke="#4fc3f7" stroke-width="1"/>
            <line x1="13" y1="23" x2="31" y2="23" stroke="#4fc3f7" stroke-width="1"/>
            <line x1="13" y1="27" x2="31" y2="27" stroke="#4fc3f7" stroke-width="1"/>`;
  } else {
    const out = mod.aperture.swing === 'out';
    body = out
      ? `${jamb(14)}<path d="M14 14 A16 16 0 0 0 30 30" ${arc}/>`
      : `${jamb(14)}<path d="M14 30 A16 16 0 0 1 30 14" ${arc}/>`;
  }
  const col = mod.interior ? '#bb86fc' : '#4fc3f7';
  return `<svg width="44" height="44" viewBox="0 0 44 44">
    <rect x="6" y="14" width="32" height="16" fill="none" stroke="${col}" stroke-width="1.5"
      ${mod.interior ? 'stroke-dasharray="3,2"' : ''}/>${body}</svg>`;
}

// ---- ICON MODE (legacy): per-direction SVG icons; apertures use a single
// schematic thumb. One card per module. ---------------------------------------
function iconCard(mod) {
  const group = document.createElement('div');
  group.className = 'module-group';
  group.innerHTML = `<h3>${mod.label}</h3>`;
  const grid = document.createElement('div');
  grid.className = 'module-grid';
  if (mod.aperture) {
    const item = document.createElement('div');
    item.className = 'module-item';
    item.title = `${mod.label} — pick, then press R to rotate`;
    if (mod.interior) item.style.borderColor = '#665';
    item.innerHTML = apertureThumb(mod);
    item.addEventListener('click', () => pickModule(mod, 'north'));
    grid.appendChild(item);
  } else {
    const dirs = mod.interior ? ['north', 'east'] : DIRECTIONS;
    dirs.forEach(dir => {
      const item = document.createElement('div');
      item.className = 'module-item';
      item.title = `${mod.label} — ${dir}`;
      if (mod.interior) item.style.borderColor = '#665';
      const img = document.createElement('img');
      img.src = mod.thumb || `../icons/${mod.id}_${dir}.svg`;
      item.appendChild(img);
      item.addEventListener('click', () => pickModule(mod, dir));
      grid.appendChild(item);
    });
  }
  group.appendChild(grid);
  return group;
}

// ---- Library mode toggle (Iso 3D default; Icons = "legacy") -----------------
function buildLibMode() {
  const el = document.getElementById('lib-mode');
  el.innerHTML = '';

  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex; align-items:center; justify-content:flex-start; gap:6px;';

  const label = document.createElement('span');
  label.textContent = 'Legacy';
  label.style.cssText = 'font-size:11px; color:#9ab; font-weight:bold; letter-spacing:1px;';

  const toggle = document.createElement('button');
  toggle.className = 'panel-toggle' + (ui.libMode === 'icons' ? ' active' : '');
  toggle.innerHTML = '<span class="tgl-off"></span><span class="tgl-on"></span>';
  toggle.addEventListener('click', () => {
    ui.libMode = ui.libMode === 'iso' ? 'icons' : 'iso';
    try { localStorage.setItem('iconic.libMode', ui.libMode); } catch (e) { /* ignore */ }
    buildLibMode();
    buildSidebar();
  });

  wrap.appendChild(label);
  wrap.appendChild(toggle);
  el.appendChild(wrap);
}

// ---- NESW direction selector (top-left of grid) -----------------------------
function buildDirSelector() {
  const el = document.getElementById('dir-selector');
  el.innerHTML = '';
  // Interior partitions have no inside/outside face → only TWO orientations:
  // horizontal (N/S) and vertical (E/W). Collapse the selector to two buttons
  // and normalise placeDir into the {north, east} pair.
  const opts = ui.libCategory === 'interior'
    ? [{ dir: 'north', label: 'N/S', title: 'Horizontal run (N/S)' },
       { dir: 'east',  label: 'E/W', title: 'Vertical run (E/W)' }]
    : ['north', 'east', 'south', 'west'].map(dir =>
        ({ dir, label: dir[0].toUpperCase(), title: `Place facing ${dir}` }));
  if (ui.libCategory === 'interior') ui.placeDir = isHorizontal(ui.placeDir) ? 'north' : 'east';
  for (const o of opts) {
    const b = document.createElement('button');
    b.textContent = o.label;
    b.title = o.title;
    b.dataset.dir = o.dir;
    b.style.background = DIR_COLORS[o.dir];
    b.addEventListener('click', () => setPlaceDir(o.dir));
    el.appendChild(b);
  }
  refreshDirSelector();
}

function refreshDirSelector() {
  document.querySelectorAll('#dir-selector button').forEach(b =>
    b.classList.toggle('active', b.dataset.dir === ui.placeDir));
}

function setPlaceDir(dir) {
  ui.placeDir = dir;
  if (ui.dragState) ui.dragState.dir = dir;
  refreshDirSelector();
  requestDraw();
}

// =====================================================
// TOOLBAR ACTIONS
// =====================================================
function clearAll() {
  if (!framingEditable()) return; // framing locked after advancing
  const removable = doc.entities.filter(e => e.kind !== 'foundation');
  if (removable.length === 0) return;
  if (!confirm(`Clear all ${removable.length} items from this layout? (You can Undo afterward.)`)) return;
  for (let i = doc.entities.length - 1; i >= 0; i--) {
    if (doc.entities[i].kind !== 'foundation') doc.entities.splice(i, 1);
  }
  const prevRoomNames = doc.project.roomNames ? { ...doc.project.roomNames } : null;
  if (doc.project.roomNames) delete doc.project.roomNames;
  history.push({ type: 'clearAll', modules: removable, prevRoomNames });
  future.length = 0;
  ui.claimFilter = null;
  ui.dragState = null;
  ui.snapTarget = null;
  ui.swapTarget = null;
  ui.runPreview = null;
  markModelChanged();
}

// Center and zoom the 2D canvas to fit all placed walls on the active level
// (or all levels if the active level is empty).
export function fitView2D() {
  if (!canvas.width || !canvas.height) return;
  const fp = footprintDimensions(doc.entities, doc.activeLevel)
    || footprintDimensions(doc.entities, 'L1');
  if (!fp) {
    view.zoom = 0.15;
    view.offsetX = canvas.width / 2;
    view.offsetY = canvas.height / 2;
    requestDraw();
    return;
  }
  const padPx = 90;
  const availW = Math.max(120, canvas.width - padPx * 2);
  const availH = Math.max(120, canvas.height - padPx * 2);
  const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.min(availW / fp.width_mm, availH / fp.depth_mm)));
  view.zoom = z;
  const cx = (fp.minX + fp.maxX) / 2;
  const cy = (fp.minY + fp.maxY) / 2;
  view.offsetX = canvas.width / 2 - cx * z;
  view.offsetY = canvas.height / 2 - cy * z;
  requestDraw();
}

// Robust removal of ALL Level-2 entities + their undo/redo history. Used when a
// Story-1 edit is about to change the floor silhouette the L2 walls stand on —
// rather than leave orphaned / overhanging L2 walls, clear Story 2 wholesale.
export function clearLevel2() {
  for (let i = doc.entities.length - 1; i >= 0; i--) {
    if (doc.entities[i].level === 'L2') doc.entities.splice(i, 1);
  }
  const purge = (stack) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const a = stack[i];
      if (a.module && a.module.level === 'L2') { stack.splice(i, 1); continue; }
      if (a.entity && a.entity.level === 'L2') { stack.splice(i, 1); continue; }
      if (a.type === 'roomName' && String(a.key || '').startsWith('L2:')) { stack.splice(i, 1); continue; }
      if (Array.isArray(a.modules)) {
        a.modules = a.modules.filter(m => m.level !== 'L2');
        if (a.modules.length === 0) stack.splice(i, 1);
        continue;
      }
      if (Array.isArray(a.changes)) {
        a.changes = a.changes.filter(c => c.entity?.level !== 'L2');
        if (a.changes.length === 0) stack.splice(i, 1);
      }
    }
  };
  purge(history);
  purge(future);
}

function undoLast() {
  if (!framingEditable()) return; // framing locked after advancing
  if (history.length === 0) return;
  // GUARD: undoing a Story-1 EXTERIOR wall while Story-2 walls exist would change
  // the floor silhouette they sit on. Confirm; on yes, clear Story 2 and drop back
  // to Story 1 so the undo lands where the user can see it. Interior (iwall) and
  // L2 actions don't affect the silhouette, so they undo freely.
  const top = history[history.length - 1];
  const topModules = top.modules || (top.module ? [top.module] : []);
  const topIsL1Exterior = topModules.some(module => module.kind === 'wall' && (module.level || 'L1') === 'L1');
  if (topIsL1Exterior && doc.entities.some(e => e.level === 'L2')) {
    if (!confirm('Undoing Story 1 will clear ALL Story 2 walls. Continue?')) return;
    clearLevel2();
    if (doc.activeLevel === 'L2') { doc.activeLevel = 'L1'; refreshFloorSwitch(); }
  }
  const action = history.pop();
  if (action.type === 'place') {
    const idx = doc.entities.indexOf(action.module);
    if (idx >= 0) doc.entities.splice(idx, 1);
  } else if (action.type === 'placeMany') {
    for (const module of action.modules) {
      const idx = doc.entities.indexOf(module);
      if (idx >= 0) doc.entities.splice(idx, 1);
    }
  } else if (action.type === 'erase') {
    doc.entities.splice(action.index, 0, action.module);
  } else if (action.type === 'clearAll') {
    doc.entities.push(...action.modules);
    if (action.prevRoomNames) doc.project.roomNames = { ...action.prevRoomNames };
  } else if (action.type === 'swap') {
    action.entity.mod = action.prevMod;
    if (action.prevAssembly !== undefined) {
      if (!action.entity.props) action.entity.props = {};
      action.entity.props.assembly = action.prevAssembly;
    }
  } else if (action.type === 'claim') {
    action.entity.owner = action.prevOwner;
  } else if (action.type === 'bulkClaim') {
    for (const c of action.changes) c.entity.owner = c.prevOwner;
  } else if (action.type === 'move') {
    action.entity.x_mm = action.prevX;
    action.entity.y_mm = action.prevY;
  } else if (action.type === 'mirror') {
    for (const c of action.changes) {
      c.entity.x_mm = c.prevX;
      c.entity.dir = c.prevDir;
      if (c.prevConnections) c.entity.connections = c.prevConnections.map(x => ({ ...x }));
    }
    if (action.prevRoomNames !== undefined) {
      if (action.prevRoomNames) doc.project.roomNames = { ...action.prevRoomNames };
      else delete doc.project.roomNames;
    }
  } else if (action.type === 'roomName') {
    if (!doc.project.roomNames) doc.project.roomNames = {};
    if (action.prevName) doc.project.roomNames[action.key] = action.prevName;
    else delete doc.project.roomNames[action.key];
  }
  future.push(action);
  markModelChanged();
}

function redoLast() {
  if (!framingEditable()) return; // framing locked after advancing
  if (future.length === 0) return;
  const action = future.pop();
  if (action.type === 'place') {
    doc.entities.push(action.module);
  } else if (action.type === 'placeMany') {
    doc.entities.push(...action.modules);
  } else if (action.type === 'erase') {
    const idx = doc.entities.indexOf(action.module);
    if (idx >= 0) doc.entities.splice(idx, 1);
  } else if (action.type === 'clearAll') {
    for (const m of action.modules) {
      const idx = doc.entities.indexOf(m);
      if (idx >= 0) doc.entities.splice(idx, 1);
    }
    if (doc.project.roomNames) delete doc.project.roomNames;
  } else if (action.type === 'swap') {
    action.entity.mod = action.nextMod;
    if (action.entity.props && action.entity.props.assembly) {
      delete action.entity.props.assembly;
    }
  } else if (action.type === 'claim') {
    action.entity.owner = action.nextOwner;
  } else if (action.type === 'bulkClaim') {
    for (const c of action.changes) c.entity.owner = c.nextOwner;
  } else if (action.type === 'move') {
    action.entity.x_mm = action.nextX;
    action.entity.y_mm = action.nextY;
  } else if (action.type === 'mirror') {
    for (const c of action.changes) {
      c.entity.x_mm = c.nextX;
      c.entity.dir = c.nextDir;
      if (c.nextConnections) c.entity.connections = c.nextConnections.map(x => ({ ...x }));
    }
    if (action.nextRoomNames !== undefined) {
      if (action.nextRoomNames) doc.project.roomNames = { ...action.nextRoomNames };
      else delete doc.project.roomNames;
    }
  } else if (action.type === 'roomName') {
    if (!doc.project.roomNames) doc.project.roomNames = {};
    if (action.nextName) doc.project.roomNames[action.key] = action.nextName;
    else delete doc.project.roomNames[action.key];
  }
  history.push(action);
  markModelChanged();
}

let _moveDrag = null; // lifted so clearToolModes() and window blur can revert mid-drag cleanly

function cancelMoveDrag() {
  if (!_moveDrag) return;
  _moveDrag.entity.x_mm = _moveDrag.prevX;
  _moveDrag.entity.y_mm = _moveDrag.prevY;
  _moveDrag = null;
}

function clearToolModes() {
  cancelMoveDrag();
  ui.dragState = null; ui.snapTarget = null; ui.swapTarget = null; ui.runPreview = null;
  ui.eraseMode = false; ui.claimMode = false; ui.moveMode = false; ui.measureMode = false;
  ui.measurePts = null;
  for (const id of ['btn-erase', 'btn-claim', 'btn-move', 'btn-measure']) {
    document.getElementById(id)?.classList.remove('active');
  }
  canvas.style.cursor = 'crosshair';
}

function toggleMove() {
  if (!framingEditable()) return;
  const next = !ui.moveMode;
  clearToolModes();
  ui.moveMode = next;
  document.getElementById('btn-move')?.classList.toggle('active', next);
  canvas.style.cursor = next ? 'move' : 'crosshair';
  requestDraw();
}

function toggleMeasure() {
  const next = !ui.measureMode;
  clearToolModes();
  ui.measureMode = next;
  document.getElementById('btn-measure')?.classList.toggle('active', next);
  canvas.style.cursor = next ? 'crosshair' : 'crosshair';
  requestDraw();
}

function flipHorizontal() {
  if (!framingEditable()) return;
  const changes = computeHorizontalMirror(doc.entities, doc.activeLevel);
  if (!changes.length) return;
  const midX = changes[0].midX;
  const prevRoomNames = doc.project.roomNames ? { ...doc.project.roomNames } : null;
  let nextRoomNames = null;
  if (prevRoomNames) {
    nextRoomNames = {};
    for (const [k, v] of Object.entries(prevRoomNames)) {
      const m = k.match(/^([^:]+):(-?\d+),(-?\d+)$/);
      if (m) {
        const rx = Math.round((2 * midX - Number(m[2]) * 300) / 300);
        nextRoomNames[`${m[1]}:${rx},${m[3]}`] = v;
      } else {
        nextRoomNames[k] = v;
      }
    }
    doc.project.roomNames = { ...nextRoomNames };
  }
  for (const c of changes) {
    c.entity.x_mm = c.nextX;
    c.entity.dir = c.nextDir;
    if (c.nextConnections) c.entity.connections = c.nextConnections.map(x => ({ ...x }));
  }
  history.push({ type: 'mirror', changes, prevRoomNames, nextRoomNames });
  future.length = 0;
  markModelChanged();
}

function toggleErase() {
  if (!framingEditable()) return; // framing locked after advancing
  const next = !ui.eraseMode;
  clearToolModes();
  ui.eraseMode = next;
  document.getElementById('btn-erase').classList.toggle('active', next);
  canvas.style.cursor = next ? 'not-allowed' : 'crosshair';
  requestDraw();
}

function toggleClaim() {
  if (!framingEditable()) return;
  if (!ui.claimMode) {
    const current = ui.claimOwner || '';
    const entered = window.prompt('Builder initials or name to assign to clicked walls (leave blank to unclaim):', current);
    if (entered === null) return; // cancelled
    clearToolModes();
    ui.claimOwner = entered.trim().slice(0, 60);
    ui.claimMode = true;
    document.getElementById('btn-claim')?.classList.add('active');
    canvas.style.cursor = 'pointer';
  } else {
    clearToolModes();
  }
  requestDraw();
}

function rotateCW() {
  if (!framingEditable()) return; // framing locked after advancing
  if (!ui.dragState) return;
  if (ui.dragState.assembly) return;
  // Interior walls toggle horizontal↔vertical (north↔east) only; exterior walls
  // cycle the full NESW.
  ui.dragState.dir = ui.dragState.mod.interior
    ? (isHorizontal(ui.dragState.dir) ? 'east' : 'north')
    : ROTATE_CW[ui.dragState.dir];
  ui.placeDir = ui.dragState.dir;   // keep the NESW selector in sync
  ui.snapTarget = null;
  refreshDirSelector();
  requestDraw();
}

function findModuleAt(px_x, px_y, { wallsOnly = false } = {}) {
  const mx = pxToMm(px_x - view.offsetX);
  const my = pxToMm(px_y - view.offsetY);
  for (let i = doc.entities.length - 1; i >= 0; i--) {
    const p = doc.entities[i];
    if (p.kind === 'foundation') continue; // derived 3D-only object, not eraseable in 2D
    if (wallsOnly && p.kind === 'fixture') continue;
    if (p.level !== doc.activeLevel) continue; // only active level — L1 ghosts on L2 are not eraseable
    const bb = getModuleBBox(p.mod, p.dir);
    if (mx >= p.x_mm && mx <= p.x_mm + bb.w &&
        my >= p.y_mm && my <= p.y_mm + bb.h) {
      return i;
    }
  }
  return -1;
}

// =====================================================
// FLOOR SWITCHER (second story)
// Pill toggle overlaid top-right on the build grid. Shown ONLY for 2-story
// projects. LEVEL 2 is gated on Story 1 being a closed shell (§3).
// =====================================================
let _warnTimer = null;

// Show/hide + sync the pill to doc.activeLevel and doc.project.stories.
export function refreshFloorSwitch() {
  const sw = document.getElementById('floor-switch');
  if (!sw) return;
  const twoStory = doc.project.stories === 2;
  sw.style.display = twoStory ? '' : 'none';
  if (!twoStory) return;
  const pill = document.getElementById('floor-pill');
  const l1 = document.getElementById('floor-l1');
  const l2 = document.getElementById('floor-l2');
  const onL2 = doc.activeLevel === 'L2';
  pill.dataset.pos = onL2 ? 'right' : 'left';
  l1.classList.toggle('active', !onL2);
  l2.classList.toggle('active', onL2);
}

// Briefly flash the gate warning under the pill, then fade it.
function flashStoryWarn() {
  const warn = document.getElementById('floor-warn');
  if (!warn) return;
  warn.classList.add('show');
  clearTimeout(_warnTimer);
  _warnTimer = setTimeout(() => warn.classList.remove('show'), 1800);
}

// setActiveLevel — update the active level and refresh views. markModelChanged
// rebuilds 3D (region plane / both-story Z) and redraws the 2D plan. (Lives here,
// not in state.js, to avoid a state→app import cycle; see spec §2 note.)
function setActiveLevel(levelId) {
  doc.activeLevel = levelId;
  refreshFloorSwitch();
  markModelChanged();
}

function wireFloorSwitch() {
  document.getElementById('floor-l1')?.addEventListener('click', () => {
    if (doc.activeLevel !== 'L1') setActiveLevel('L1'); // always switchable back
  });
  document.getElementById('floor-l2')?.addEventListener('click', () => {
    if (doc.activeLevel === 'L2') return;
    // GATE: Story 1 must be a closed shell before you can frame Story 2.
    if (!regionForLevel('L1').isEnclosed) { flashStoryWarn(); return; }
    ensureLevel2();
    setActiveLevel('L2');
  });
  // Reflect project changes (Options GO / load) without a model edit.
  window.addEventListener('iconic:project', refreshFloorSwitch);
  refreshFloorSwitch();
}

// Brief red-flag flash at a canvas point for a rejected placement (§5).
let _rejectTimer = null;
function flashReject(cx, cy) {
  ui.rejectFlash = { x: cx, y: cy };
  requestDraw();
  clearTimeout(_rejectTimer);
  _rejectTimer = setTimeout(() => { ui.rejectFlash = null; requestDraw(); }, 450);
}

// =====================================================
// TABS
// =====================================================
let _preview3dOn = true;

// Switch the build-grid view (2D canvas vs 3D viewport). The trade rail buttons'
// highlight is owned by trades.js (refreshTradeUI), not here. Exported so the
// trade flow can drive the view per trade.
export function switchTab(name) {
  ui.activeTab = name;
  const is3d = name === '3d';
  document.getElementById('canvas-wrap').style.display = is3d ? 'none' : 'block';
  document.getElementById('canvas3d-wrap').style.display = is3d ? 'block' : 'none';
  if (is3d) {
    // Renderer moves to big viewport — enable regardless of sidebar toggle.
    set3dPreviewEnabled(true);
    document.getElementById('preview-wrap').style.display = 'none';
  } else {
    // Restore sidebar preview state.
    document.getElementById('preview-wrap').style.display = '';
    set3dPreviewEnabled(_preview3dOn);
    // Wrapper is visible again — size the canvas and redraw NOW. While hidden a
    // window resize is a no-op (resizeCanvas guards on zero size), so returning
    // to Framing from Foundation/3D must force this or the review shows blank.
    resizeCanvas();
  }
  setViewport(name);
}

// =====================================================
// EVENT HANDLERS
// =====================================================
function wireCanvas() {
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const oldZoom = view.zoom;
    if (e.deltaY < 0) view.zoom = Math.min(ZOOM_MAX, view.zoom * ZOOM_STEP);
    else              view.zoom = Math.max(ZOOM_MIN, view.zoom / ZOOM_STEP);
    const scale = view.zoom / oldZoom;
    view.offsetX = mx - (mx - view.offsetX) * scale;
    view.offsetY = my - (my - view.offsetY) * scale;
    requestDraw();
  }, { passive: false });

  let _runAnchor = null; // { x_mm, y_mm, mod, dir } while Shift+dragging a contiguous wall run

  // Touch pinch-zoom & two-finger pan support for tablets / iPads.
  let _touchState = null;
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      e.preventDefault();
      const [t0, t1] = e.touches;
      _touchState = {
        dist: Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY),
        mx: (t0.clientX + t1.clientX) / 2,
        my: (t0.clientY + t1.clientY) / 2,
      };
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && _touchState) {
      e.preventDefault();
      const [t0, t1] = e.touches;
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const mx = (t0.clientX + t1.clientX) / 2;
      const my = (t0.clientY + t1.clientY) / 2;
      const rect = canvas.getBoundingClientRect();
      const cx = mx - rect.left, cy = my - rect.top;
      const oldZoom = view.zoom;
      if (_touchState.dist > 10) {
        view.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, view.zoom * (dist / _touchState.dist)));
      }
      const scale = view.zoom / oldZoom;
      view.offsetX = cx - (cx - view.offsetX) * scale + (mx - _touchState.mx);
      view.offsetY = cy - (cy - view.offsetY) * scale + (my - _touchState.my);
      _touchState = { dist, mx, my };
      requestDraw();
    }
  }, { passive: false });
  canvas.addEventListener('touchend', (e) => { if (e.touches.length < 2) _touchState = null; });
  canvas.addEventListener('touchcancel', () => { _touchState = null; });

  function computeRunPositions(anchor, cursorX_mm, cursorY_mm) {
    const { mod, dir } = anchor;
    const horiz = isHorizontal(dir);
    const step = mod.width_mm;
    const bb = getModuleBBox(mod, dir);
    const delta = horiz ? (cursorX_mm - (anchor.x_mm + step / 2)) : (cursorY_mm - (anchor.y_mm + step / 2));
    const sign = delta >= 0 ? 1 : -1;
    const count = Math.min(16, Math.max(1, Math.floor(Math.abs(delta) / step) + 1));
    const out = [];
    const onL2 = doc.activeLevel === 'L2';
    const l1Region = onL2 ? regionForLevel('L1') : null;
    for (let k = 0; k < count; k++) {
      const x_mm = horiz ? anchor.x_mm + sign * k * step : anchor.x_mm;
      const y_mm = horiz ? anchor.y_mm : anchor.y_mm + sign * k * step;
      if (wouldOverlap(x_mm, y_mm, bb, mod, dir)) break;
      if (onL2 && l1Region && !l1Region.containsFootprint(mod, dir, x_mm, y_mm)) break;
      out.push({ x_mm, y_mm });
    }
    return out;
  }

  canvas.addEventListener('mousedown', (e) => {
    // Pan with middle-mouse OR Space+left-drag (for trackpads & standard mice).
    if (e.button === 1 || (e.button === 0 && ui.spaceDown)) {
      e.preventDefault();
      ui.isPanning = true;
      ui.panStartX = e.clientX;
      ui.panStartY = e.clientY;
      canvas.style.cursor = 'grabbing';
      return;
    }
    // Move mode: drag any placed fixture to reposition it (walls keep structural T-junction integrity).
    if (e.button === 0 && ui.moveMode && framingEditable()) {
      const rect = canvas.getBoundingClientRect();
      const idx = findModuleAt(e.clientX - rect.left, e.clientY - rect.top);
      if (idx >= 0) {
        const ent = doc.entities[idx];
        if (ent.kind === 'fixture') {
          const mx = pxToMm((e.clientX - rect.left) - view.offsetX);
          const my = pxToMm((e.clientY - rect.top) - view.offsetY);
          _moveDrag = { entity: ent, prevX: ent.x_mm, prevY: ent.y_mm, grabDx: mx - ent.x_mm, grabDy: my - ent.y_mm };
          canvas.style.cursor = 'grabbing';
          e.preventDefault();
          return;
        }
      }
    }
    // Shift+left-drag starts a contiguous multi-panel wall run for plain walls.
    if (e.button === 0 && e.shiftKey && framingEditable() && ui.dragState &&
        !ui.dragState.assembly && !ui.dragState.fixture && !ui.dragState.mod.aperture) {
      const rect = canvas.getBoundingClientRect();
      const mx = pxToMm((e.clientX - rect.left) - view.offsetX);
      const my = pxToMm((e.clientY - rect.top) - view.offsetY);
      const bb = getModuleBBox(ui.dragState.mod, ui.dragState.dir);
      const start = ui.snapTarget || { x_mm: mx - bb.w / 2, y_mm: my - bb.h / 2 };
      _runAnchor = { x_mm: start.x_mm, y_mm: start.y_mm, mod: ui.dragState.mod, dir: ui.dragState.dir };
      ui.runPreview = [{ x_mm: start.x_mm, y_mm: start.y_mm }];
      e.preventDefault();
      requestDraw();
    }
  });

  // Helper: find an existing same-level, same-width, same-depth, same-class wall
  // under the cursor for 1-click in-place module swapping (e.g. plain wall -> window/door).
  function findSwapCandidate(px_x, px_y, dragMod) {
    if (!dragMod || dragMod.fixture) return -1;
    const idx = findModuleAt(px_x, px_y, { wallsOnly: true });
    if (idx < 0) return -1;
    const target = doc.entities[idx];
    if (!canSwap(doc.entities, target, dragMod)) return -1;
    return idx;
  }

  // Helper: auto-orient on snap ONLY for interior partitions (which have no
  // inside/outside OSB face), avoiding inside-out exterior wall flips.
  function findSnapAutoOrient(mx, my, mod, currentDir) {
    const direct = findSnap(mx, my, mod, currentDir);
    if (direct || !mod.interior || doc.entities.length === 0) return { snap: direct, dir: currentDir };
    const altDir = isHorizontal(currentDir) ? 'east' : 'north';
    const alt = findSnap(mx, my, mod, altDir);
    return alt ? { snap: alt, dir: altDir } : { snap: null, dir: currentDir };
  }

  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    ui.mouseCanvasX = e.clientX - rect.left;
    ui.mouseCanvasY = e.clientY - rect.top;

    if (ui.isPanning) {
      view.offsetX += e.clientX - ui.panStartX;
      view.offsetY += e.clientY - ui.panStartY;
      ui.panStartX = e.clientX;
      ui.panStartY = e.clientY;
      requestDraw();
      return;
    }

    if (_moveDrag) {
      const mx = pxToMm(ui.mouseCanvasX - view.offsetX);
      const my = pxToMm(ui.mouseCanvasY - view.offsetY);
      const grid = 76.2; // 3" grid
      const nx = Math.round((mx - _moveDrag.grabDx) / grid) * grid;
      const ny = Math.round((my - _moveDrag.grabDy) / grid) * grid;
      const ent = _moveDrag.entity;
      if (doc.activeLevel === 'L2' && !regionForLevel('L1').containsFootprint(ent.mod, ent.dir, nx, ny)) {
        return;
      }
      ent.x_mm = Math.round(nx * 100) / 100;
      ent.y_mm = Math.round(ny * 100) / 100;
      requestDraw();
      return;
    }

    if (ui.measureMode && ui.measurePts && !ui.measurePts.pinned) {
      ui.measurePts.x2 = pxToMm(ui.mouseCanvasX - view.offsetX);
      ui.measurePts.y2 = pxToMm(ui.mouseCanvasY - view.offsetY);
      requestDraw();
      return;
    }

    if (_runAnchor) {
      const mx = pxToMm(ui.mouseCanvasX - view.offsetX);
      const my = pxToMm(ui.mouseCanvasY - view.offsetY);
      ui.runPreview = computeRunPositions(_runAnchor, mx, my);
      requestDraw();
      return;
    }

    if (ui.dragState) {
      const mx = pxToMm(ui.mouseCanvasX - view.offsetX);
      const my = pxToMm(ui.mouseCanvasY - view.offsetY);
      if (ui.dragState.fixture) {
        // Fixtures snap cleanly to a 3" (76.2mm) planning grid for neat alignment.
        const bb = getFixtureBBox(ui.dragState.fixture, ui.dragState.dir);
        const grid = 76.2;
        ui.swapTarget = null;
        ui.snapTarget = {
          x_mm: Math.round((mx - bb.w / 2) / grid) * grid,
          y_mm: Math.round((my - bb.h / 2) / grid) * grid,
        };
        requestDraw();
        return;
      }
      if (!ui.dragState.assembly) {
        const swapIdx = findSwapCandidate(ui.mouseCanvasX, ui.mouseCanvasY, ui.dragState.mod);
        if (swapIdx >= 0) {
          ui.swapTarget = swapIdx;
          ui.snapTarget = null;
          requestDraw();
          return;
        }
      }
      ui.swapTarget = null;
      const res = ui.dragState.assembly
        ? { snap: findSnap(mx, my, ui.dragState.mod, ui.dragState.dir), dir: ui.dragState.dir }
        : findSnapAutoOrient(mx, my, ui.dragState.mod, ui.dragState.dir);
      ui.snapTarget = res.snap;
      if (res.snap && res.dir !== ui.dragState.dir) {
        ui.dragState.dir = res.dir;
      }
      requestDraw();
    }
  });

  let _suppressNextClick = false;
  window.addEventListener('mouseup', (e) => {
    if (_moveDrag && e.button === 0) {
      const md = _moveDrag;
      _moveDrag = null;
      canvas.style.cursor = ui.moveMode ? 'move' : 'crosshair';
      if (md.entity.x_mm !== md.prevX || md.entity.y_mm !== md.prevY) {
        history.push({ type: 'move', entity: md.entity, prevX: md.prevX, prevY: md.prevY, nextX: md.entity.x_mm, nextY: md.entity.y_mm });
        future.length = 0;
        markModelChanged();
      }
      _suppressNextClick = true;
      return;
    }
    if ((e.button === 1 || e.button === 0) && ui.isPanning) {
      ui.isPanning = false;
      canvas.style.cursor = ui.spaceDown ? 'grab' : (ui.dragState ? 'copy' : (ui.moveMode ? 'move' : (ui.claimMode ? 'pointer' : 'crosshair')));
    }
  });
  canvas.addEventListener('mouseup', (e) => {
    if (_runAnchor && e.button === 0) {
      const anchor = _runAnchor;
      const positions = ui.runPreview || [];
      _runAnchor = null;
      ui.runPreview = null;
      if (positions.length > 0) {
        const placed = positions.map(pos => placedWallEntity({
          mod: anchor.mod,
          system: doc.project.system || activeSystem().id,
          dir: anchor.dir,
          x_mm: pos.x_mm,
          y_mm: pos.y_mm,
          level: doc.activeLevel,
          layer: doc.activeLayer,
          id: `${anchor.mod.interior ? 'iwall' : 'wall'}_${ui.nextId++}`,
          connections: [],
          props: {},
        }));
        doc.entities.push(...placed);
        history.push({ type: 'placeMany', modules: placed });
        future.length = 0;
        _suppressNextClick = true;
        markModelChanged();
      } else {
        requestDraw();
      }
      return;
    }
    if ((e.button === 1 || e.button === 0) && ui.isPanning) {
      ui.isPanning = false;
      canvas.style.cursor = ui.spaceDown ? 'grab' : (ui.dragState ? 'copy' : (ui.claimMode ? 'pointer' : 'crosshair'));
    }
  });

  canvas.addEventListener('dblclick', (e) => {
    if (!framingEditable() || ui.dragState || ui.eraseMode || ui.claimMode || ui.moveMode || ui.measureMode) return;
    const rect = canvas.getBoundingClientRect();
    const mx = pxToMm((e.clientX - rect.left) - view.offsetX);
    const my = pxToMm((e.clientY - rect.top) - view.offsetY);
    const rm = findRoomAt(doc.entities, doc.activeLevel, mx, my);
    if (!rm) return;
    const key = roomNameKey(doc.activeLevel, rm);
    const prevName = (doc.project.roomNames && doc.project.roomNames[key]) || '';
    const entered = window.prompt('Room name (leave blank to clear):', prevName);
    if (entered === null) return;
    const nextName = entered.trim();
    if (nextName === prevName) return;
    if (!doc.project.roomNames) doc.project.roomNames = {};
    if (nextName) doc.project.roomNames[key] = nextName;
    else delete doc.project.roomNames[key];
    history.push({ type: 'roomName', key, prevName, nextName });
    future.length = 0;
    markModelChanged();
  });

  canvas.addEventListener('click', (e) => {
    if (_suppressNextClick) { _suppressNextClick = false; return; }
    if (ui.spaceDown) return; // pan release, not placement
    if (ui.measureMode) {
      const rect = canvas.getBoundingClientRect();
      const mx = pxToMm((e.clientX - rect.left) - view.offsetX);
      const my = pxToMm((e.clientY - rect.top) - view.offsetY);
      if (!ui.measurePts || ui.measurePts.pinned) {
        ui.measurePts = { x1: mx, y1: my, x2: mx, y2: my, pinned: false };
      } else {
        ui.measurePts = { ...ui.measurePts, x2: mx, y2: my, pinned: true };
      }
      requestDraw();
      return;
    }
    if (!framingEditable()) return; // framing locked after advancing — read-only
    if (ui.claimMode) {
      const rect = canvas.getBoundingClientRect();
      const idx = findModuleAt(e.clientX - rect.left, e.clientY - rect.top, { wallsOnly: true });
      if (idx >= 0) {
        const entity = doc.entities[idx];
        const prevOwner = entity.owner || null;
        const nextOwner = ui.claimOwner ? (prevOwner === ui.claimOwner ? null : ui.claimOwner) : null;
        if (prevOwner !== nextOwner) {
          entity.owner = nextOwner;
          history.push({ type: 'claim', entity, prevOwner, nextOwner });
          future.length = 0;
          markModelChanged();
        }
      }
      return;
    }
    if (ui.eraseMode) {
      const rect = canvas.getBoundingClientRect();
      const idx = findModuleAt(e.clientX - rect.left, e.clientY - rect.top);
      if (idx >= 0) {
        const mod = doc.entities.splice(idx, 1)[0];
        history.push({ type: 'erase', module: mod, index: idx });
        future.length = 0;
        markModelChanged();
      }
      return;
    }
    if (ui.dragState) {
      if (ui.dragState.fixture) {
        const rect = canvas.getBoundingClientRect();
        const mx = pxToMm((e.clientX - rect.left) - view.offsetX);
        const my = pxToMm((e.clientY - rect.top) - view.offsetY);
        const bb = getFixtureBBox(ui.dragState.fixture, ui.dragState.dir);
        const grid = 76.2;
        const pos = ui.snapTarget || {
          x_mm: Math.round((mx - bb.w / 2) / grid) * grid,
          y_mm: Math.round((my - bb.h / 2) / grid) * grid,
        };
        if (doc.activeLevel === 'L2' &&
            !regionForLevel('L1').containsFootprint(ui.dragState.mod, ui.dragState.dir, pos.x_mm, pos.y_mm)) {
          flashReject(ui.mouseCanvasX, ui.mouseCanvasY);
          return;
        }
        const entity = placedFixtureEntity({
          fixture: ui.dragState.fixture,
          dir: ui.dragState.dir,
          x_mm: pos.x_mm,
          y_mm: pos.y_mm,
          level: doc.activeLevel,
          id: `fixture_${ui.nextId++}`,
        });
        doc.entities.push(entity);
        history.push({ type: 'place', module: entity });
        future.length = 0;
        markModelChanged();
        return;
      }
      // In-place swap: re-evaluate candidate at click time (never trust stale hover index).
      if (!ui.dragState.assembly) {
        const rect = canvas.getBoundingClientRect();
        const swapIdx = findSwapCandidate(e.clientX - rect.left, e.clientY - rect.top, ui.dragState.mod);
        if (swapIdx >= 0 && doc.entities[swapIdx]) {
          const target = doc.entities[swapIdx];
          swapPanel(target, ui.dragState.mod);
          return;
        }
      }
      const rect = canvas.getBoundingClientRect();
      const mx = pxToMm((e.clientX - rect.left) - view.offsetX);
      const my = pxToMm((e.clientY - rect.top) - view.offsetY);

      if (ui.dragState.assembly) {
        const manifest = activeSystem();
        const bounds = customAssemblyBounds(ui.dragState.assembly, manifest);
        const origin = {
          x_mm: mx - bounds.width_mm / 2 - (bounds.minX || 0),
          y_mm: my - bounds.depth_mm / 2 - (bounds.minY || 0),
        };
        let exploded;
        try {
          exploded = explodeAssembly(ui.dragState.assembly.schema, manifest, origin).entities;
        } catch (err) {
          flashReject(ui.mouseCanvasX, ui.mouseCanvasY);
          return;
        }
        const placed = exploded.map(entity => placedWallEntity({
          mod: entity.mod,
          system: manifest.id,
          dir: entity.dir,
          x_mm: entity.x_mm,
          y_mm: entity.y_mm,
          level: doc.activeLevel,
          layer: doc.activeLayer,
          id: `wall_${ui.nextId++}`,
          connections: [],
          props: {},
        }));
        if (doc.activeLevel === 'L2' && placed.some(p => {
          const bb = getModuleBBox(p.mod, p.dir);
          return !regionForLevel('L1').containsFootprint(p.mod, p.dir, p.x_mm, p.y_mm) ||
            wouldOverlap(p.x_mm, p.y_mm, bb, p.mod, p.dir);
        })) {
          flashReject(ui.mouseCanvasX, ui.mouseCanvasY);
          return;
        }
        doc.entities.push(...placed);
        history.push({ type: 'placeMany', modules: placed });
        future.length = 0;
        ui.snapTarget = null;
        markModelChanged();
        return;
      }

      const onL2 = doc.activeLevel === 'L2';
      const mod = ui.dragState.mod, dir = ui.dragState.dir;
      const bb = getModuleBBox(mod, dir);
      let pos = ui.snapTarget;
      // Free placement at cursor when nothing snaps: no walls on active level yet, or on L2.
      const hasWallsOnLevel = doc.entities.some(
        p => (p.kind === 'wall' || p.kind === 'iwall') && p.level === doc.activeLevel
      );
      if (!pos && (!hasWallsOnLevel || onL2)) {
        pos = { x_mm: mx - bb.w / 2, y_mm: my - bb.h / 2 };
      }
      // INTERIOR free placement on L1: an interior wall that didn't snap may drop
      // free INSIDE the enclosed shell — but only if the shell is closed, the
      // footprint lies fully inside the region, and it doesn't bury into / stack
      // on any wall. No connection → no blocking until it later abuts a wall.
      if (!pos && mod.interior && !onL2) {
        const region = regionForLevel(doc.activeLevel);
        const cand = { x_mm: mx - bb.w / 2, y_mm: my - bb.h / 2 };
        if (region.isEnclosed &&
            region.containsFootprint(mod, dir, cand.x_mm, cand.y_mm) &&
            !wouldOverlap(cand.x_mm, cand.y_mm, bb, mod, dir)) {
          pos = cand;
        }
      }
      // L2 GATE: a new L2 module must sit entirely inside the L1 build region.
      // Off-region drops are REJECTED with the red-flag feedback (§5).
      if (pos && onL2 &&
          !regionForLevel('L1').containsFootprint(mod, dir, pos.x_mm, pos.y_mm)) {
        flashReject(ui.mouseCanvasX, ui.mouseCanvasY);
        return;
      }
      if (!pos && mod.interior) {
        // No snap AND free-placement guards failed — never a silent no-op.
        flashReject(ui.mouseCanvasX, ui.mouseCanvasY);
        return;
      }
      if (pos) {
        const entity = placedWallEntity({
          mod: ui.dragState.mod,
          system: doc.project.system || activeSystem().id,
          dir: ui.dragState.dir,
          x_mm: pos.x_mm,
          y_mm: pos.y_mm,
          level: doc.activeLevel,
          layer: doc.activeLayer,
          id: `${ui.dragState.mod.interior ? 'iwall' : 'wall'}_${ui.nextId++}`,
          connections: pos.connection ? [pos.connection] : [],
          props: {},
        });
        doc.entities.push(entity);
        history.push({ type: 'place', module: entity });
        future.length = 0;
        ui.snapTarget = null;
        markModelChanged();
      }
    }
  });

  canvas.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (ui.dragState) {
      ui.dragState = null;
      ui.snapTarget = null;
      requestDraw();
    }
  });
}

// =====================================================
// HOTKEYS
// =====================================================
const HOTKEYS = [
  { key: 'Escape', ctrl: false, shift: false, action: () => {
      if (document.getElementById('panel-info-modal')?.classList.contains('open')) {
        closePanelInfo();
        return;
      }
      clearToolModes();
      requestDraw();
  }},
  { key: 'z', ctrl: true,  shift: false, action: undoLast },
  { key: 'z', ctrl: true,  shift: true,  action: redoLast },
  { key: 'r', ctrl: false, shift: false, action: rotateCW },
  { key: 'f', ctrl: false, shift: false, action: fitView2D },
  { key: 'm', ctrl: false, shift: false, action: toggleMove },
  { key: 'd', ctrl: false, shift: false, action: toggleMeasure },
  { key: 'c', ctrl: false, shift: false, action: () => { ui.blockingMode = 'C'; requestDraw(); }},
  { key: 't', ctrl: false, shift: false, action: () => { ui.blockingMode = 'T'; requestDraw(); }},
];

const OPEN_MODAL_SEL = '#options-modal.open, #foundation-modal.open, #export-modal.open, #custom-save-modal.open, #panel-info-modal.open, #filename-prompt.open';

function wireHotkeys() {
  document.addEventListener('keydown', (e) => {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const home = document.getElementById('home-view');
    const homeOpen = !!(home && home.style.display !== 'none');
    const modalOpen = !!document.querySelector(OPEN_MODAL_SEL);
    if (e.code === 'Space' && !ui.spaceDown) {
      if (tag === 'BUTTON' || tag === 'A' || homeOpen || modalOpen || !framingEditable()) return;
      e.preventDefault();
      ui.spaceDown = true;
      canvas.style.cursor = 'grab';
      return;
    }
    const modKey = !!(e.ctrlKey || e.metaKey);
    for (const hk of HOTKEYS) {
      if (e.key.toLowerCase() === hk.key.toLowerCase() &&
          modKey === hk.ctrl &&
          !!e.shiftKey === hk.shift) {
        if (hk.key !== 'Escape' && (homeOpen || modalOpen)) return;
        e.preventDefault();
        hk.action();
        return;
      }
    }
  });
  const releaseSpace = () => {
    if (_moveDrag) { cancelMoveDrag(); requestDraw(); }
    if (!ui.spaceDown && !ui.isPanning) return;
    ui.spaceDown = false;
    ui.isPanning = false;
    canvas.style.cursor = ui.dragState ? 'copy' : (ui.eraseMode ? 'not-allowed' : (ui.moveMode ? 'move' : (ui.claimMode ? 'pointer' : 'crosshair')));
  };
  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space') releaseSpace();
  });
  window.addEventListener('blur', releaseSpace);
}

// =====================================================
// INIT
// =====================================================
function swapPanel(target, nextMod) {
  const prevMod = target.mod, prevAssembly = target.props?.assembly;
  target.mod = nextMod;
  if (prevAssembly) delete target.props.assembly;
  history.push({ type: 'swap', entity: target, prevMod, nextMod, prevAssembly });
  future.length = 0;
  ui.swapTarget = null;
  markModelChanged();
}

function addCoach(hud, goal, preview = false) {
  if (!framingEditable() || doc.activeLevel !== 'L1') return;
  const proposal = () => {
    const fix = suggestRepair(doc.entities, doc.project, goal);
    if (!fix) return;
    if (fix.panels?.some(p => wouldOverlap(p.x_mm,p.y_mm,getModuleBBox(p.mod,p.dir),p.mod,p.dir))) return;
    return fix;
  };
  const fix = proposal();
  if (!fix) return;
  const button = document.createElement('button');
  button.className = 'repair-action';
  button.textContent = 'Preview correction';
  hud.append(button);
  button.onclick = () => {
    ui.repairPreview = fix.panels || [fix.panel];
    requestDraw();
    button.textContent = fix.panels?.length > 1 ? 'Fill gap · ' + fix.panels.length + ' panels' : 'Apply ' + fix.panel.mod.label;
    const cancel = button.cloneNode();
    cancel.textContent = 'Cancel';
    hud.append(cancel);
    cancel.onclick = () => {
      ui.repairPreview = null;
      requestDraw();
      cancel.remove();
      button.remove();
      addCoach(hud, goal);
    };
    button.onclick = () => {
      if (!framingEditable() || doc.activeLevel !== 'L1') return;
      const fresh = proposal();
      if (!fresh || fresh.target !== fix.target) return;
      if (fresh.target) return swapPanel(fresh.target, fresh.panel.mod);
      for (const p of fresh.panels) p.id = 'wall_' + ui.nextId++;
      doc.entities.push(...fresh.panels);
      history.push({ type:'placeMany', modules:fresh.panels });
      future.length = 0;
      markModelChanged();
    };
  };
  if (preview) button.click();
  return true;
}

export function initUI() {
  try { ui.libMode = localStorage.getItem('iconic.libMode') || ui.libMode; } catch (e) { /* ignore */ }
  buildDirSelector();
  buildLibMode();
  buildLibTabs();
  buildSidebar();
  wireCanvas();
  wireFloorSwitch();
  wireHotkeys();

  // Save Work & Share Link
  document.getElementById('btn-save-work').addEventListener('click', () => saveLayout());
  document.getElementById('btn-project-settings')?.addEventListener('click', () => reopenProjectOptions());
  document.getElementById('btn-share-link')?.addEventListener('click', async () => {
    if (doc.entities.length === 0) { alert('Place at least one module before sharing.'); return; }
    try {
      const url = await buildShareUrl(serializeDoc(doc, false));
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
        const toast = document.getElementById('trade-toast');
        if (toast) {
          toast.textContent = 'Shareable design link copied to clipboard!';
          toast.classList.add('show');
          setTimeout(() => toast.classList.remove('show'), 2600);
        }
      } else {
        window.prompt('Copy this shareable link:', url);
      }
    } catch (err) {
      alert(`Could not build share link: ${err.message}`);
    }
  });

  const handoffToVillage = async () => {
    if (doc.entities.length === 0) { alert('Place at least one module before sending to Village.'); return; }
    try {
      const payload = { ...serializeDoc(doc, false), missionComplete: missionPassed(doc.entities, doc.project) };
      if (doc.project.planner?.whole) {
        const {getCatalog} = await import('./bom.js');
        const {measureBuild,estimateWork} = await import('./economics.js');
        const plan = measureBuild(doc.entities, doc.project.stories, getCatalog(), doc.project);
        const work = estimateWork(plan, doc.project.planner);
        if (!work.partial) payload.buildEstimate = {usd:work.total, personHours:work.labor};
      }
      const token = await encodeSharePayload(payload);
      const base = resolveVillageUrl();
      const url = `${base}#importHome=${token}`;
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      alert(`Could not export home to Village: ${err.message}`);
    }
  };

  document.getElementById('bom-content').addEventListener('click', event => {
    const button = event.target.closest('[data-advice]');
    if (!button) return;
    if (!framingEditable() || doc.activeLevel !== 'L1') {
      alert('Return to unlocked Level 1 Framing to review a correction.');
      return;
    }
    const hud = document.getElementById('mission-hud');
    hud.querySelectorAll('.repair-action, .advisor-note').forEach(el => el.remove());
    ui.repairPreview = null;
    requestDraw();
    const note = document.createElement('div');
    note.className = 'advisor-note';
    note.textContent = button.closest('td').title;
    hud.append(note);
    if (!addCoach(hud, button.dataset.advice, true)) {
      note.append(' No compatible single-panel correction found.');
    }
  });
  document.getElementById('btn-place-village')?.addEventListener('click', handoffToVillage);
  window.addEventListener('iconic:model', () => {
    setActiveChallenge(doc.project.challenge);
    renderMissionHud(doc.entities, doc.project, handoffToVillage, addCoach);
  });
  window.addEventListener('iconic:loaded', () => renderMissionHud(doc.entities, doc.project, handoffToVillage, addCoach));

  // Toolbar
  document.getElementById('btn-clear').addEventListener('click', clearAll);
  document.getElementById('btn-undo').addEventListener('click', undoLast);
  document.getElementById('btn-redo').addEventListener('click', redoLast);
  document.getElementById('btn-move')?.addEventListener('click', toggleMove);
  document.getElementById('btn-measure')?.addEventListener('click', toggleMeasure);
  document.getElementById('btn-flip-h')?.addEventListener('click', flipHorizontal);
  document.getElementById('btn-erase').addEventListener('click', toggleErase);
  document.getElementById('btn-claim')?.addEventListener('click', toggleClaim);
  document.getElementById('btn-fit')?.addEventListener('click', fitView2D);
  document.getElementById('btn-rotate').addEventListener('click', rotateCW);
  document.getElementById('btn-panel-info-close')?.addEventListener('click', closePanelInfo);
  document.getElementById('panel-info-modal')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('panel-info-modal')) closePanelInfo();
  });
  window.addEventListener('iconic:fit2d', () => requestAnimationFrame(fitView2D));
  window.addEventListener('iconic:loaded', () => requestAnimationFrame(fitView2D));
  window.addEventListener('iconic:redraw', () => requestDraw());
  window.addEventListener('iconic:auto-crew', () => {
    if (!framingEditable()) { alert('Unlock Framing to assign crew claims.'); return; }
    const raw = window.prompt('Enter builder names/initials separated by commas (e.g. Alice, Bob, Sam, Jo):', 'Alice, Bob, Sam');
    if (!raw) return;
    const names = raw.split(',').map(s => s.trim()).filter(Boolean);
    const changes = autoAssignCrew(doc.entities, names);
    if (!changes.length) return;
    for (const c of changes) c.entity.owner = c.nextOwner;
    history.push({ type: 'bulkClaim', changes });
    future.length = 0;
    markModelChanged();
  });
  window.addEventListener('iconic:rotate-compass', () => {
    doc.project.northDeg = ((doc.project.northDeg || 0) + 90) % 360;
    markModelChanged();
  });

  // Load input (hidden file picker)
  document.getElementById('load-input').addEventListener('change', loadLayout);
  document.getElementById('custom-library-input').addEventListener('change', async (event) => {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    try {
      await loadLibraryZipFiles(files, activeSystem());
      if (ui.libCategory === 'assemblies') buildSidebar();
    } catch (err) {
      alert(`Could not load library: ${err.message}`);
    }
  });

  const customSaveModal = document.getElementById('custom-save-modal');
  const customSaveTitle = document.getElementById('custom-save-title');
  const customSaveAuthor = document.getElementById('custom-save-author');
  function openCustomSaveModal() {
    customSaveTitle.value = doc.project.name && doc.project.name !== 'Untitled Eco Home'
      ? `${doc.project.name} Assembly`
      : 'Custom Wall Assembly';
    customSaveAuthor.value = '';
    customSaveModal.classList.add('open');
    requestAnimationFrame(() => { customSaveTitle.select(); customSaveTitle.focus(); });
  }
  function closeCustomSaveModal() {
    customSaveModal.classList.remove('open');
  }
  async function confirmCustomSave() {
    const title = customSaveTitle.value.trim();
    const author = customSaveAuthor.value.trim();
    if (!title || !author) return;
    closeCustomSaveModal();
    try {
      await saveCustomModuleFromDocument({ title, author });
    } catch (err) {
      // saveCustomModuleFromDocument already toasts failures.
    }
  }
  document.getElementById('btn-save-module').addEventListener('click', openCustomSaveModal);
  document.getElementById('btn-custom-save-cancel').addEventListener('click', closeCustomSaveModal);
  document.getElementById('btn-custom-save-confirm').addEventListener('click', confirmCustomSave);
  customSaveModal.addEventListener('click', (e) => { if (e.target === customSaveModal) closeCustomSaveModal(); });
  for (const input of [customSaveTitle, customSaveAuthor]) {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') confirmCustomSave();
      if (e.key === 'Escape') { e.stopPropagation(); closeCustomSaveModal(); }
    });
  }

  // Sidebar panel toggles (independent on/off)
  document.getElementById('btn-toggle-3d').addEventListener('click', () => {
    _preview3dOn = !_preview3dOn;
    document.getElementById('btn-toggle-3d').classList.toggle('active', _preview3dOn);
    document.getElementById('preview-container').style.display = _preview3dOn ? '' : 'none';
    set3dPreviewEnabled(_preview3dOn);
  });
  document.getElementById('btn-toggle-bom').addEventListener('click', () => {
    const on = document.getElementById('btn-toggle-bom').classList.toggle('active');
    document.getElementById('bom-content').style.display = on ? '' : 'none';
  });

  // Export modal
  const exportModal = document.getElementById('export-modal');
  const filenamePrompt = document.getElementById('filename-prompt');
  const filenameInput = document.getElementById('filename-prompt-input');
  const filenameExt = document.getElementById('filename-prompt-ext');
  let _pendingExport = null;
  let _pendingExt = '';

  function promptFilename(defaultName, cb) {
    const dot = defaultName.lastIndexOf('.');
    const base = dot > 0 ? defaultName.slice(0, dot) : defaultName;
    _pendingExt = dot > 0 ? defaultName.slice(dot) : '';
    filenameInput.value = base;
    filenameExt.textContent = _pendingExt;
    filenamePrompt.classList.add('open');
    _pendingExport = cb;
    requestAnimationFrame(() => { filenameInput.select(); filenameInput.focus(); });
  }

  function confirmFilename() {
    const base = filenameInput.value.trim() || 'export';
    filenamePrompt.classList.remove('open');
    if (_pendingExport) { _pendingExport(base + _pendingExt); _pendingExport = null; }
  }

  function cancelFilename() {
    filenamePrompt.classList.remove('open');
    _pendingExport = null;
  }

  document.getElementById('btn-filename-confirm').addEventListener('click', confirmFilename);
  document.getElementById('btn-filename-cancel').addEventListener('click', cancelFilename);
  filenameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmFilename();
    if (e.key === 'Escape') { e.stopPropagation(); cancelFilename(); }
  });

  document.getElementById('btn-export-menu').addEventListener('click', () => exportModal.classList.add('open'));
  document.getElementById('btn-export-modal-close').addEventListener('click', () => exportModal.classList.remove('open'));
  exportModal.addEventListener('click', (e) => { if (e.target === exportModal) exportModal.classList.remove('open'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') exportModal.classList.remove('open'); });

  function closeAndExport(fn) { exportModal.classList.remove('open'); fn(); }

  document.getElementById('btn-modal-fcstd').addEventListener('click', () => {
    if (isManifestSystemActive()) { showSystemDisabled('FreeCAD export'); return; }
    // A house.FCStd is only a real house once the foundation trade is done.
    // Otherwise warn it will be framing-only before emitting (CAD-AUD-008).
    if (!houseExportReady() && !window.confirm(
      'No completed foundation yet — this FreeCAD export will be FRAMING-ONLY, ' +
      'not a full house (no foundation/floor system). Export anyway?')) return;
    promptFilename('house.FCStd', (f) => closeAndExport(() => exportFcstd(f, document.getElementById('export-roof').checked).catch(e => alert(e.message))));
  });
  document.getElementById('btn-modal-ifc').addEventListener('click', () =>
    isManifestSystemActive() ? showSystemDisabled('IFC export') :
    promptFilename(ifcFilename(doc.project && doc.project.name), (f) => closeAndExport(() => exportIfc(f, document.getElementById('export-roof').checked))));
  document.getElementById('btn-modal-export-json').addEventListener('click', () =>
    isManifestSystemActive() ? showSystemDisabled('Export menu paths') :
    promptFilename('layout.json', (f) => closeAndExport(() => exportJSON(f))));
  document.getElementById('btn-modal-fab').addEventListener('click', () =>
    isManifestSystemActive() ? showSystemDisabled('Fab drawings') :
    promptFilename('fab-drawings.html', (f) => closeAndExport(() => exportFabDrawings(f))));
  document.getElementById('btn-modal-summary').addEventListener('click', () =>
    isManifestSystemActive() ? showSystemDisabled('Build summary and fab cards') :
    promptFilename('build-summary.html', (f) => closeAndExport(() => generateBuildSummary(f))));

  // Trade rail buttons (FRAMING / FOUNDATION / 3D PREVIEW) are wired by
  // trades.js (initTrades), which drives the view + render mode per trade.

  // Keep the big 3D viewport sized to its container.
  window.addEventListener('resize', () => { if (ui.activeTab === '3d') resize3d(); });
  window.addEventListener('iconic:project', () => {
    if (isManifestSystemActive() && !['walls', 'fixtures', 'assemblies'].includes(ui.libCategory)) ui.libCategory = 'walls';
    buildLibTabs();
    buildDirSelector();
    buildSidebar();
  });

  switchTab('2d');
}
