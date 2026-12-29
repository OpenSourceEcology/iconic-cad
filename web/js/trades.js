// =====================================================
// TRADES — the build flow over the left trade rail + the bottom-center NEXT
// TRADE gate. Fixed order: FRAMING → FOUNDATION → 3D PREVIEW.
//
// FRONTIER MODEL. `ui.reachedTrade` is the index of the furthest trade committed
// via NEXT TRADE. A trade behind the frontier (index < reachedTrade) is LOCKED:
// read-only. Framing controls are disabled once you advance past framing. To
// change a locked trade you press its EDIT (framing) / REGENERATE (foundation)
// button, confirm the warning, and everything AHEAD of it is un-generated — the
// foundation entity is deleted, the frontier drops back, and editing resumes.
//
// Going BACK to a locked trade to LOOK is free (no regenerate). Going FORWARD
// again through already-done trades via NEXT is also free.
//
// Per-trade done-ness is DERIVED from the model (region enclosure / foundation
// entity), never stored.
// =====================================================
import { doc, ui } from './state.js';
import { regionForLevel } from './region.js';
import { switchTab } from './ui.js';
import { roofOptions } from './roof_floor.js';
import { stopSequence, setRenderMode, resize3d, setFoundationLayerVisible, setPreviewLayerVisible, setWalkthrough, toggleWalkthrough, hideInspectCard, fitCamera, setEnvMode, setSunHour, setVisualMode } from './render3d.js';
import { openFoundationModal } from './foundation.js';
import { markModelChanged } from './app.js';
import { shellEnclosed } from './export_gate.js';
import { isManifestSystemActive, manifestSystemNames } from './systems.js';
import { showSystemDisabled } from './notices.js';
import { silhouetteKey } from './spatial.js';

export const TRADES = ['framing', 'foundation', '3d'];

const RAIL_ID = { framing: 'btn-tab-framing', foundation: 'btn-tab-foundation', '3d': 'btn-tab-3d' };
const NEXT_HINT = {
  framing:    'Close the exterior walls into a loop (no gaps) to continue.',
  foundation: 'Generate the foundation to continue.',
  '3d':       'Final step — view your whole build.',
};

function framingBlockerHint() {
  const extL1 = doc.entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
  if (extL1.length === 0) {
    return 'Place exterior walls from the library below to enclose a 4-wall outline.';
  }
  const r1 = regionForLevel('L1');
  if (!r1.isEnclosed) {
    return 'Level 1 has an open wall gap (look for amber highlights on open ends) — connect exterior walls into a closed loop.';
  }
  if (doc.project?.stories === 2) {
    const extL2 = doc.entities.filter(e => e.kind === 'wall' && e.level === 'L2');
    const r2 = regionForLevel('L2');
    if (!r2.isEnclosed) {
      return extL2.length === 0
        ? 'Level 1 is closed! Switch to LEVEL 2 (top-right) to enclose Story 2, or switch to 1 Story in Project Settings.'
        : 'Level 2 has an open wall gap (amber highlights) — close the Story 2 perimeter to continue.';
    }
  }
  return 'Framing enclosed — click NEXT TRADE to generate your foundation!';
}
const EDIT_LABEL = { framing: 'EDIT', foundation: 'REGENERATE' };

// ---- Derived done-conditions ---------------------------------------------
// Every required story is a closed silhouette. Identical to the export gate's
// shellEnclosed() — one source, so the trade gate and the framing-pack warning
// can never disagree. (A 2-story project must have an ENCLOSED Story 2, not just
// an enclosed Story 1; shellEnclosed() forces L2 into the required set.)
export function framingDone() {
  return shellEnclosed();
}
export function foundationDone() {
  return doc.entities.some(e => e.kind === 'foundation');
}
export function tradeDone(trade) {
  if (trade === 'framing')    return framingDone();
  if (trade === 'foundation') return foundationDone();
  return true; // 3d preview is terminal — no gate
}

// Framing editing is allowed ONLY while framing is the frontier (nothing built
// downstream). Once you advance, framing locks until an explicit EDIT.
export function framingEditable() {
  return ui.activeTrade === 'framing' && ui.reachedTrade === 0;
}

// ---- Downstream invalidation ---------------------------------------------
function clearFoundation() {
  for (let i = doc.entities.length - 1; i >= 0; i--) {
    if (doc.entities[i].kind === 'foundation') doc.entities.splice(i, 1);
  }
}
// Un-generate every trade's work AHEAD of trade index `keepIdx`.
function ungenerateAbove(keepIdx) {
  if (keepIdx < 1) clearFoundation(); // foundation is trade index 1's output
  // 3d preview (index 2) produces no document entities — nothing to clear.
}

// ---- View + layout per trade ---------------------------------------------
// framing → 2D build grid (library shown). foundation/3d → 3D viewport with the
// library tray HIDDEN so the viewport grows into that space.
function applyLayout(trade) {
  const is3d = trade !== 'framing';
  const footer = document.getElementById('footer-bar');
  if (footer) footer.style.display = is3d ? 'none' : '';

  const inFoundation = trade === 'foundation';
  if (trade === 'framing') {
    switchTab('2d');
    setRenderMode('solid');
  } else if (inFoundation) {
    switchTab('3d');
    setRenderMode('foundation-review');
  } else {
    switchTab('3d');
    setRenderMode('solid');
  }
  if (is3d) resize3d(); // viewport reclaims the hidden library tray
  document.getElementById('next-trade-wrap')?.classList.toggle('lowered', is3d);

  // Show/hide the beam+skirt layer toggles in the 3D viewport.
  const layerCtrl = document.getElementById('fnd-layer-controls');
  if (layerCtrl) layerCtrl.style.display = inFoundation ? '' : 'none';
  if (trade !== '3d') {
    stopSequence(true);
    setWalkthrough(false);
    hideInspectCard();
  }
  const v3dCtrl = document.getElementById('view3d-layer-controls');
  if (v3dCtrl) {
    v3dCtrl.style.display = trade === '3d' ? '' : 'none';
    const twoStory = doc.project?.stories === 2;
    const floorLbl = document.getElementById('v3d-show-floor')?.closest('label');
    const stairLbl = document.getElementById('v3d-show-stair')?.closest('label');
    if (floorLbl) floorLbl.style.display = twoStory ? 'block' : 'none';
    if (stairLbl) stairLbl.style.display = twoStory ? 'block' : 'none';
  }

  // Dim + disable framing controls when viewing a locked framing trade.
  const locked = trade === 'framing' && ui.reachedTrade > 0;
  document.getElementById('main-area')?.classList.toggle('editing-locked', locked);
}

export function setActiveTrade(trade) {
  ui.activeTrade = trade;
  applyLayout(trade);
  refreshTradeUI();
  // Foundation at the frontier and not yet generated → open the autogen popup.
  // Reviewing a locked (already-generated) foundation just shows the review.
  if (trade === 'foundation' && TRADES.indexOf(trade) === ui.reachedTrade && !foundationDone()) {
    openFoundationModal();
  }
}

// ---- Rail + NEXT/EDIT rendering ------------------------------------------
export function refreshTradeUI() {
  const ai = TRADES.indexOf(ui.activeTrade);
  const reached = ui.reachedTrade;

  TRADES.forEach((t, i) => {
    const btn = document.getElementById(RAIL_ID[t]);
    if (!btn) return;
    btn.classList.remove('trade-current', 'trade-done', 'trade-locked');
    if (i === ai)        btn.classList.add('trade-current'); // active highlight
    else if (i <= reached) btn.classList.add('trade-done');  // reached — blue, view it
    else                 btn.classList.add('trade-locked');  // ahead of frontier — gated
  });

  const wrap = document.getElementById('next-trade-wrap');
  const next = document.getElementById('btn-next-trade');
  const edit = document.getElementById('btn-edit-trade');
  const hint = document.getElementById('next-trade-hint');
  if (!wrap || !next || !hint) return;

  const terminal = ui.activeTrade === '3d';
  wrap.classList.toggle('terminal', terminal);
  hint.textContent = isManifestSystemActive() && ui.activeTrade === 'framing'
    ? `Foundation is disabled for ${manifestSystemNames().short}; continue directly to 3D preview.`
    : ui.activeTrade === 'framing'
      ? framingBlockerHint()
      : NEXT_HINT[ui.activeTrade];

  if (terminal) {
    next.style.display = 'none';
  } else {
    next.style.display = '';
    const ready = tradeDone(ui.activeTrade);
    next.classList.toggle('ready', ready);
    next.disabled = !ready;
  }

  // EDIT / REGENERATE — only when viewing a LOCKED (committed) trade.
  if (edit) {
    const locked = ai < reached;
    edit.style.display = locked ? '' : 'none';
    if (locked) edit.textContent = EDIT_LABEL[ui.activeTrade] || 'EDIT';
  }
}

// ---- Flashes --------------------------------------------------------------
let _lockedTimer = null;
function flashLocked() {
  const el = document.getElementById('trade-locked-hint');
  if (!el) return;
  el.classList.add('show');
  clearTimeout(_lockedTimer);
  _lockedTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

// ---- Wiring ---------------------------------------------------------------
function onRailClick(trade) {
  if (isManifestSystemActive() && trade === 'foundation') {
    showSystemDisabled('Foundation trade');
    return;
  }
  const ti = TRADES.indexOf(trade);
  if (ti > ui.reachedTrade) { flashLocked(); return; } // ahead of frontier — gated
  setActiveTrade(trade);                                // reached/current → view it
}

function onNext() {
  const ai = TRADES.indexOf(ui.activeTrade);
  if (ai >= TRADES.length - 1) return;
  if (!tradeDone(ui.activeTrade)) return; // gray/disabled anyway
  if (isManifestSystemActive() && ui.activeTrade === 'framing') {
    ui.reachedTrade = 2;
    setActiveTrade('3d');
    return;
  }
  ui.reachedTrade = Math.max(ui.reachedTrade, ai + 1); // commit + lock the trade we leave
  setActiveTrade(TRADES[ai + 1]);
}

let _toastTimer = null;
function showTradeToast(msg) {
  const el = document.getElementById('trade-toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// EDIT (framing) / REGENERATE (foundation) a locked trade:
// Framing EDIT unlocks editing without immediately destroying the foundation.
// Only if the L1 exterior silhouette actually changes does the foundation clear.
function onEdit() {
  const ai = TRADES.indexOf(ui.activeTrade);
  if (ai >= ui.reachedTrade) return; // not a locked trade — nothing to edit

  if (ui.activeTrade === 'framing') {
    ui.reachedTrade = 0;
    setActiveTrade('framing'); // frontier → controls resume; foundation kept unless L1 footprint changes
    showTradeToast('Framing unlocked. Interior/aperture edits keep your foundation.');
  } else if (ui.activeTrade === 'foundation') {
    if (!confirm('Regenerating the foundation will replace the current foundation settings. Continue?')) return;
    ungenerateAbove(1);  // clear anything ahead of foundation (none yet)
    clearFoundation();   // drop the current foundation so the popup regenerates it
    ui.foundationSilhouette = null;
    ui.reachedTrade = 1;
    markModelChanged();
    setActiveTrade('foundation'); // frontier + not-done → reopens the autogen popup
  }
}

export function initTrades() {
  TRADES.forEach(t => {
    document.getElementById(RAIL_ID[t])?.addEventListener('click', () => onRailClick(t));
  });
  document.getElementById('btn-next-trade')?.addEventListener('click', onNext);
  document.getElementById('btn-edit-trade')?.addEventListener('click', onEdit);

  // Foundation layer toggles — each checkbox independently shows/hides its layer.
  document.getElementById('fnd-show-beam')?.addEventListener('change', e => {
    setFoundationLayerVisible('beam', e.target.checked);
  });
  document.getElementById('fnd-show-skirt')?.addEventListener('change', e => {
    setFoundationLayerVisible('skirt', e.target.checked);
  });

  // 3D Preview style, environment, sun-angle & layer toggles
  const roofStyle = document.getElementById('roof-style');
  const roofPitch = document.getElementById('roof-pitch');
  function syncRoof() {
    const roof = roofOptions(doc.project.roof);
    roofStyle.value = roof.style;
    roofPitch.value = roof.pitch;
    roofPitch.disabled = roof.style === 'flat';
  }
  function changeRoof() {
    const pitch = roofPitch.disabled ? 3 : roofPitch.valueAsNumber;
    doc.project.roof = roofOptions({style:roofStyle.value,pitch});
    syncRoof();
    markModelChanged();
  }
  roofStyle.onchange = roofPitch.onchange = changeRoof;
  window.addEventListener('iconic:project', syncRoof);
  window.addEventListener('iconic:loaded', syncRoof);
  syncRoof();
  document.getElementById('v3d-mode-framing')?.addEventListener('click', () => setVisualMode('framing'));
  document.getElementById('v3d-mode-finished')?.addEventListener('click', () => setVisualMode('finished'));
  document.getElementById('v3d-env-daylight')?.addEventListener('click', () => setEnvMode('daylight'));
  document.getElementById('v3d-env-blueprint')?.addEventListener('click', () => setEnvMode('blueprint'));
  document.getElementById('v3d-sun-slider')?.addEventListener('input', e => setSunHour(parseFloat(e.target.value)));

  document.getElementById('v3d-show-roof')?.addEventListener('change', e => {
    setPreviewLayerVisible('roof', e.target.checked);
  });
  document.getElementById('v3d-show-floor')?.addEventListener('change', e => {
    setPreviewLayerVisible('floor', e.target.checked);
  });
  document.getElementById('v3d-show-stair')?.addEventListener('change', e => {
    setPreviewLayerVisible('stair', e.target.checked);
  });
  document.getElementById('v3d-show-fixtures')?.addEventListener('change', e => {
    setPreviewLayerVisible('fixtures', e.target.checked);
  });
  document.getElementById('v3d-walkthrough')?.addEventListener('click', () => toggleWalkthrough());
  document.getElementById('v3d-fit')?.addEventListener('click', () => { setWalkthrough(false); fitCamera(); });

  // GO in the foundation popup wrote the entity → enter review + re-gate.
  window.addEventListener('iconic:foundation', () => {
    ui.foundationSilhouette = silhouetteKey(doc.entities);
    setRenderMode('foundation-review');
    refreshTradeUI();
  });

  // Foundation was auto-cleared by app.js before rebuild when L1 footprint changed.
  window.addEventListener('iconic:foundation-cleared', () => {
    showTradeToast('Level-1 footprint changed — foundation cleared for regeneration.');
  });

  // Model changed (place/erase/load) → re-evaluate trade gates.
  window.addEventListener('iconic:model', refreshTradeUI);

  // New design / Options GO → start fresh at framing unless this was a rename-only settings edit.
  window.addEventListener('iconic:project', (e) => {
    if (e?.detail?.keepTrade) { refreshTradeUI(); return; }
    setActiveTrade('framing');
  });

  // Successful load / resume → only lock framing if BOTH framing is enclosed AND
  // a foundation has already been generated; otherwise keep framing editable.
  window.addEventListener('iconic:loaded', () => {
    ui.foundationSilhouette = foundationDone() ? silhouetteKey(doc.entities) : null;
    ui.reachedTrade = (framingDone() && foundationDone()) ? 2 : 0;
    setActiveTrade('framing');
  });

  refreshTradeUI();
}
