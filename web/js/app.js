// =====================================================
// APP — orchestration seam. Splitting "model changed" from "view changed" is
// the core lag fix: the expensive work (3D rebuild + BOM) runs only when the
// document actually changes, never on a plain mousemove / pan / zoom.
// =====================================================
import { draw2d } from './render2d.js';
import { rebuildModel3D } from './render3d.js';
import { updateBOM } from './bom.js';
import { invalidateRegion } from './region.js';
import { invalidateSpatial, silhouetteKey } from './spatial.js';
import { doc, ui } from './state.js';
import { saveDraft } from './autosave.js';

// Document mutated (place / erase / undo / redo / clear / load).
export function markModelChanged({ skipAutosave = false } = {}) {
  // Check L1 exterior silhouette divergence BEFORE rebuilding BOM, 3D, 2D, and
  // autosave so no downstream view or saved draft ever sees a stale foundation.
  let foundationCleared = false;
  if (ui.foundationSilhouette != null && doc.entities.some(e => e.kind === 'foundation')) {
    if (silhouetteKey(doc.entities) !== ui.foundationSilhouette) {
      for (let i = doc.entities.length - 1; i >= 0; i--) {
        if (doc.entities[i].kind === 'foundation') doc.entities.splice(i, 1);
      }
      ui.foundationSilhouette = null;
      foundationCleared = true;
    }
  }
  ui.repairPreview = null;
  invalidateRegion(); // walls changed → drop the cached build region (before 3D rebuild reads it)
  invalidateSpatial();
  updateBOM();
  rebuildModel3D();
  draw2d();
  if (!skipAutosave) saveDraft(doc);
  if (foundationCleared) window.dispatchEvent(new Event('iconic:foundation-cleared'));
  // Trade gates (framing enclosure, foundation existence) are derived from the
  // model, so re-evaluate the trade rail / NEXT TRADE button on every change.
  window.dispatchEvent(new Event('iconic:model'));
}

// Only transient/view state changed (drag, pan, zoom, rotate, blocking mode).
export function requestDraw() {
  draw2d();
}
