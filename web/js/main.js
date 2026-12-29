// =====================================================
// MAIN — entry point. Wires init order: 3D renderer must exist before the UI
// switches tabs (switchTab -> setViewport touches the renderer).
// =====================================================
import { initUI } from './ui.js';
import { referenceTools } from './reference.js';
import { doc, view } from './state.js';
import { init3d } from './render3d.js';
import { loadPricing, updateBOM } from './bom.js';
import { draw2d, resizeCanvas } from './render2d.js';
import { initHome } from './home.js';
import { initProjectOptions } from './options.js';
import { initFoundationModal } from './foundation.js';
import { initTrades } from './trades.js';
import { loadSystemManifests } from './systems.js';

loadSystemManifests().catch(e => console.warn('Construction system manifests unavailable:', e));

try {
  init3d();
} catch (e) {
  console.warn('3D preview unavailable (no WebGL?):', e);
  document.getElementById('preview-container').textContent = '3D requires WebGL. You can still edit your plan.';
  document.getElementById('canvas3d-wrap').prepend('WebGL is unavailable. Return to Framing for your plan.');
  document.querySelectorAll('#view3d-layer-controls :is(button,input,select)').forEach(el => el.disabled = true);
}
initUI();
referenceTools(document.getElementById('canvas-wrap'), document.getElementById('design-canvas'), view, doc, draw2d);
initProjectOptions();
initFoundationModal();
initTrades();
initHome();
resizeCanvas();
loadPricing().then(updateBOM);

window.addEventListener('resize', resizeCanvas);
