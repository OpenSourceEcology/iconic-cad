// =====================================================
// OPTIONS — the Project Options modal.
// A one-time, write-once project-setup popup shown on "DESIGN ECO HOME".
// Captures project-level intent (name, stories, climate zone) and bakes it into
// doc.project. Mirrors the export-modal pattern. NOTE: there is no per-story
// wall-height field — wall height follows from module choice. (Per-story height
// UI is a deferred feature, see CAD-AUD-003; do not infer one from this modal.)
//
// WRITE-ONCE: the only exit is GO. No X, no backdrop, no Esc. Once GO fires the
// modal closes and is NOT reopenable this session. Editing-after-confirm is a
// separate future feature and is deliberately out of scope here.
//
// This page ONLY writes doc.project. It does NOT touch doc.levels, the
// enumerator, the library, 3D, or any trade. The climate bundle is latent —
// stored for later features to read. See the seam comment below.
// =====================================================
import { doc, ui, history, future, ensureLevel2 } from './state.js';
import { setActiveSystem } from './systems.js';
import { generateStarterPlan, SHELL_PRESETS } from './shells.js';
import { markModelChanged } from './app.js';

// ---------------------------------------------------------------------------
// resolveClimate(zone) — PURE. The reference implementation of the
// "pick once at setup, autogenerate downstream" pattern. Given an IECC/IRC
// climate zone (1-8) returns a resolved climate bundle.
//
// frost_mm / snow_psf are zone-derived directional estimates — "autogenerate?"
// grade, NOT engineered values. wind_mph / seismic_class do NOT track thermal
// zones, so they are seeded from the OSE Missouri baseline (not zone-resolved).
// TODO: refine wind/seismic against real ASCE wind & seismic maps later.
//
// SEAM: the returned bundle is latent. Nothing consumes it yet. The foundation
// frost-skirt trade owns the first "autogenerate?" demo that reads frost_mm.
// Do NOT add an autogenerate hook here.
// ---------------------------------------------------------------------------
const CLIMATE_TABLE = {
  1: { frost_mm: 0,    snow_psf: 0  }, // Hot
  2: { frost_mm: 0,    snow_psf: 5  }, // Hot-humid/dry
  3: { frost_mm: 150,  snow_psf: 5  }, // Warm
  4: { frost_mm: 450,  snow_psf: 20 }, // Mixed
  5: { frost_mm: 750,  snow_psf: 30 }, // Cool (default — OSE / Missouri)
  6: { frost_mm: 1200, snow_psf: 50 }, // Cold
  7: { frost_mm: 1500, snow_psf: 70 }, // Very cold
  8: { frost_mm: 1800, snow_psf: 90 }, // Subarctic
};

export function resolveClimate(zone) {
  const z = CLIMATE_TABLE[zone] ? zone : 5;
  const { frost_mm, snow_psf } = CLIMATE_TABLE[z];
  return {
    iecc_zone: z,
    frost_mm,
    snow_psf,
    wind_mph: 115,        // Missouri baseline — not zone-resolved (TODO: wind maps)
    seismic_class: 'B',   // Missouri baseline — not zone-resolved (TODO: seismic maps)
  };
}

// ---------------------------------------------------------------------------
// Transient form state — local to the modal, flushed to doc.project on GO.
// ---------------------------------------------------------------------------
const form = {
  name: 'My Eco Home',
  system: 'seh',
  stories: 1,
  zone: 5,
  preset: 'ecohome',
  widthFt: 32,
  depthFt: 24,
  withOpenings: true,
};

let _confirmed = false; // write-once latch for initial setup
let _editMode = false;  // true when reopened via SETTINGS button

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
function renderStories() {
  const single = document.getElementById('opt-stories-single');
  const double = document.getElementById('opt-stories-double');
  const pill = document.getElementById('opt-stories-pill');
  if (!single || !double) return;
  single.classList.toggle('active', form.stories === 1);
  double.classList.toggle('active', form.stories === 2);
  // Slide the highlight thumb via a data-attr the CSS animates.
  if (pill) pill.dataset.pos = form.stories === 1 ? 'left' : 'right';
}

function validate() {
  // Every field defaults valid, so GO is green on open. Name is optional and
  // never blocks. Gray only ever appears if a future required field is cleared.
  const valid = form.stories === 1 || form.stories === 2;
  const go = document.getElementById('opt-go');
  if (go) go.disabled = !valid;
  return valid;
}

function renderPresetUI() {
  const wrap = document.getElementById('opt-preset-wrap');
  const customRow = document.getElementById('opt-custom-dims');
  if (wrap) {
    // Only show starter shell presets on fresh SEH designs (not when editing settings later).
    wrap.style.display = (!_editMode && form.system === 'seh' && doc.entities.length === 0) ? '' : 'none';
  }
  if (customRow) {
    customRow.style.display = form.preset === 'custom' ? 'flex' : 'none';
  }
}

function closeEditModal() {
  if (!_editMode) return;
  _editMode = false;
  document.getElementById('options-modal')?.classList.remove('open');
}

function purgeLevel2History(stack) {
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
}

// ---------------------------------------------------------------------------
// GO — flush form → doc.project, close, latch shut.
// ---------------------------------------------------------------------------
function onGo() {
  if (!validate()) return;

  const wasEdit = _editMode;
  const prevStories = doc.project?.stories || 1;
  const prevZone = doc.project?.climate?.iecc_zone || 5;
  let keepTrade = false;

  if (wasEdit) {
    // 2 → 1 story demotion: always return to L1 and drop L2 level + L2 history
    // even if L2 currently has 0 walls, so user is never stranded on hidden L2.
    if (prevStories === 2 && form.stories === 1) {
      const hasL2 = doc.entities.some(e => e.level === 'L2');
      if (hasL2 && !confirm('Switching to single story will remove all Level 2 walls. Continue?')) return;
      for (let i = doc.entities.length - 1; i >= 0; i--) {
        if (doc.entities[i].level === 'L2') doc.entities.splice(i, 1);
      }
      purgeLevel2History(history);
      purgeLevel2History(future);
      doc.levels = doc.levels.filter(l => l.id !== 'L2');
      doc.activeLevel = 'L1';
    }
    // 1 → 2 story promotion: unlock framing so L2 can be framed before downstream trades.
    if (prevStories === 1 && form.stories === 2 && ui.reachedTrade > 0) {
      ui.reachedTrade = 0;
    }
    // Climate zone change while a foundation exists: invalidate stale frost skirt.
    if (prevZone !== form.zone && doc.entities.some(e => e.kind === 'foundation')) {
      if (!confirm('Changing climate zone invalidates the current foundation frost depth. Clear foundation so it regenerates?')) return;
      for (let i = doc.entities.length - 1; i >= 0; i--) {
        if (doc.entities[i].kind === 'foundation') doc.entities.splice(i, 1);
      }
      ui.foundationSilhouette = null;
      ui.reachedTrade = Math.min(ui.reachedTrade, 1);
    }
    // Rename-only edit: stay on the user's current trade (don't yank back to Framing).
    keepTrade = (prevStories === form.stories && prevZone === form.zone);
  }

  doc.project = {
    ...(wasEdit && doc.project?.planner ? {planner:doc.project.planner} : {}),
    ...(wasEdit && doc.project?.roof ? { roof: doc.project.roof } : {}),
    ...(wasEdit && doc.project?.challenge ? { challenge: doc.project.challenge } : {}),
    ...(wasEdit && doc.project?.workshopId ? { workshopId: doc.project.workshopId } : {}),
    ...(doc.project && doc.project.roomNames ? { roomNames: doc.project.roomNames } : {}),
    ...([90, 180, 270].includes(doc.project?.northDeg) ? { northDeg: doc.project.northDeg } : {}),
    name: (form.name || '').trim() || 'Untitled Eco Home',
    system: form.system,
    stories: form.stories,
    climate: resolveClimate(form.zone),
  };
  setActiveSystem(form.system);
  if (form.stories === 2) ensureLevel2();

  // Starter plan generation on fresh SEH designs when a preset was chosen.
  const shouldGenerate = !wasEdit && form.system === 'seh' &&
    doc.entities.length === 0 && form.preset && form.preset !== 'blank';
  if (shouldGenerate) {
    const plan = generateStarterPlan(form.preset, {
      widthFt: form.widthFt,
      depthFt: form.depthFt,
      withOpenings: form.withOpenings,
      startId: ui.nextId,
    });
    if (plan.stories === 2 && doc.project.stories !== 2) {
      doc.project.stories = 2;
      ensureLevel2();
    }
    if (plan.roomNames && Object.keys(plan.roomNames).length) {
      doc.project.roomNames = { ...(doc.project.roomNames || {}), ...plan.roomNames };
    }
    if (plan.entities.length) {
      doc.entities.push(...plan.entities);
      ui.nextId += plan.entities.length;
    }
  }

  _confirmed = true;
  _editMode = false;
  document.getElementById('options-modal').classList.remove('open');
  if (shouldGenerate) {
    markModelChanged();
    window.dispatchEvent(new Event('iconic:fit2d'));
  } else if (doc.entities.length > 0) {
    markModelChanged();
  }
  // Tell the UI the project intent is set (floor switcher, trades).
  window.dispatchEvent(new CustomEvent('iconic:project', { detail: { keepTrade } }));
}

// ---------------------------------------------------------------------------
// Reset — called from home.js when a fresh design starts. Drops the write-once
// latch and the transient form so "Design new home" re-prompts cleanly each
// time (previously GO latched shut for the whole session, so a 2nd new-design
// silently skipped the modal and kept stale state).
// ---------------------------------------------------------------------------
export function resetProjectOptions() {
  _confirmed = false;
  _editMode = false;
  form.name = 'My Eco Home';
  form.system = 'seh';
  form.stories = 1;
  form.zone = 5;
  form.preset = 'ecohome';
  form.widthFt = 32;
  form.depthFt = 24;
  form.withOpenings = true;
  const nameInput = document.getElementById('opt-name');
  if (nameInput) nameInput.value = form.name;
  const zoneSel = document.getElementById('opt-zone');
  if (zoneSel) zoneSel.value = String(form.zone);
  const systemSel = document.getElementById('opt-system');
  if (systemSel) {
    systemSel.value = form.system;
    systemSel.disabled = doc.entities.length > 0;
  }
  const presetSel = document.getElementById('opt-preset');
  if (presetSel) presetSel.value = form.preset;
  const widthIn = document.getElementById('opt-width-ft');
  if (widthIn) widthIn.value = String(form.widthFt);
  const depthIn = document.getElementById('opt-depth-ft');
  if (depthIn) depthIn.value = String(form.depthFt);
  const openingsCb = document.getElementById('opt-with-openings');
  if (openingsCb) openingsCb.checked = form.withOpenings;
  renderPresetUI();
}

// ---------------------------------------------------------------------------
// Open — called from home.js right after showDesign(). No-op once confirmed.
// ---------------------------------------------------------------------------
export function openProjectOptions() {
  if (_confirmed) return; // write-once: never reopen automatically this session
  _editMode = false;
  const closeBtn = document.getElementById('opt-close');
  if (closeBtn) closeBtn.style.display = 'none';
  const goBtn = document.getElementById('opt-go');
  if (goBtn) goBtn.textContent = 'GO';
  document.getElementById('options-modal').classList.add('open');
  renderStories();
  renderPresetUI();
  validate();
}

// Reopen project settings in edit mode from the sidebar SETTINGS button.
export function reopenProjectOptions() {
  _editMode = true;
  form.name = doc.project?.name || 'Untitled Eco Home';
  form.system = doc.project?.system || 'seh';
  form.stories = doc.project?.stories || 1;
  form.zone = doc.project?.climate?.iecc_zone || 5;
  const nameInput = document.getElementById('opt-name');
  if (nameInput) nameInput.value = form.name;
  const zoneSel = document.getElementById('opt-zone');
  if (zoneSel) zoneSel.value = String(form.zone);
  const systemSel = document.getElementById('opt-system');
  if (systemSel) {
    systemSel.value = form.system;
    systemSel.disabled = doc.entities.length > 0;
  }
  const closeBtn = document.getElementById('opt-close');
  if (closeBtn) closeBtn.style.display = '';
  const goBtn = document.getElementById('opt-go');
  if (goBtn) goBtn.textContent = 'SAVE SETTINGS';
  document.getElementById('options-modal').classList.add('open');
  renderStories();
  renderPresetUI();
  validate();
}

// ---------------------------------------------------------------------------
// Init — call once from main.js. Wires inputs; no open/close-by-backdrop/Esc.
// ---------------------------------------------------------------------------
export function initProjectOptions() {
  const nameInput = document.getElementById('opt-name');
  if (nameInput) {
    nameInput.value = form.name;
    nameInput.addEventListener('input', () => { form.name = nameInput.value; validate(); });
  }

  const systemSel = document.getElementById('opt-system');
  if (systemSel) {
    systemSel.value = form.system;
    systemSel.addEventListener('change', () => {
      if (doc.entities.length > 0) {
        systemSel.value = form.system;
        return;
      }
      form.system = systemSel.value;
      setActiveSystem(form.system);
      renderPresetUI();
      validate();
    });
  }

  const presetSel = document.getElementById('opt-preset');
  if (presetSel) {
    presetSel.value = form.preset;
    presetSel.addEventListener('change', () => {
      form.preset = presetSel.value;
      const preset = SHELL_PRESETS.find(p => p.id === form.preset);
      if (preset && (preset.stories === 1 || preset.stories === 2) && form.preset !== 'blank' && form.preset !== 'custom') {
        form.stories = preset.stories;
        renderStories();
        validate();
      }
      renderPresetUI();
    });
  }
  const widthIn = document.getElementById('opt-width-ft');
  if (widthIn) {
    widthIn.value = String(form.widthFt);
    widthIn.addEventListener('input', () => { form.widthFt = Math.max(8, Math.min(64, parseInt(widthIn.value, 10) || 24)); });
  }
  const depthIn = document.getElementById('opt-depth-ft');
  if (depthIn) {
    depthIn.value = String(form.depthFt);
    depthIn.addEventListener('input', () => { form.depthFt = Math.max(8, Math.min(64, parseInt(depthIn.value, 10) || 16)); });
  }
  const openingsCb = document.getElementById('opt-with-openings');
  if (openingsCb) {
    openingsCb.checked = form.withOpenings;
    openingsCb.addEventListener('change', () => { form.withOpenings = openingsCb.checked; });
  }

  document.getElementById('opt-close')?.addEventListener('click', closeEditModal);
  document.getElementById('options-modal')?.addEventListener('click', (e) => {
    if (_editMode && e.target === document.getElementById('options-modal')) closeEditModal();
  });
  document.addEventListener('keydown', (e) => {
    if (_editMode && e.key === 'Escape') closeEditModal();
  });

  document.getElementById('opt-stories-single')
    ?.addEventListener('click', () => { form.stories = 1; renderStories(); validate(); });
  document.getElementById('opt-stories-double')
    ?.addEventListener('click', () => { form.stories = 2; renderStories(); validate(); });

  const zoneSel = document.getElementById('opt-zone');
  if (zoneSel) {
    zoneSel.value = String(form.zone);
    zoneSel.addEventListener('change', () => { form.zone = parseInt(zoneSel.value, 10); validate(); });
  }

  document.getElementById('opt-go')?.addEventListener('click', onGo);
}
