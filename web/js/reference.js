// Optional local reference planes. No entity creation, uploads or persistence.
let planes = [], mode, opacity, owner, generation = 0;
const schema = 'iconic.reference/0.1';
export function paintReference(ctx, view, doc) {
  if (owner !== doc.project || !planes.length || mode.value === 'off') return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (const p of planes) {
    if (mode.value === 'active' ? p.id !== doc.activeLevel :
        mode.value !== 'both' && mode.value !== p.id) continue;
    ctx.globalAlpha = Number(opacity.value) * (mode.value === 'both' ? 0.77 : 1);
    ctx.drawImage(p.surface, view.offsetX + p.x_mm * view.zoom, view.offsetY + p.y_mm * view.zoom,
      p.w_mm * view.zoom, p.h_mm * view.zoom);
  }
  ctx.restore();
}

async function decode(p) {
  if (!p || !['L1','L2'].includes(p.id) ||
      ![p.x_mm,p.y_mm,p.w_mm,p.h_mm].every(n => Number.isFinite(n) && Math.abs(n) <= 200000) ||
      p.w_mm < 100 || p.h_mm < 100 || typeof p.png !== 'string' ||
      !p.png.startsWith('data:image/png;base64,')) throw Error('Invalid plane');
  const raw = atob(p.png.slice(22));
  const hdr = new DataView(Uint8Array.from(raw.slice(0,24), c => c.charCodeAt(0)).buffer);
  if (hdr.getUint32(0) !== 0x89504e47 || hdr.getUint32(4) !== 0x0d0a1a0a ||
      hdr.getUint32(12) !== 0x49484452 || hdr.getUint32(16)>5000 || hdr.getUint32(20)>5000 ||
      hdr.getUint32(16)*hdr.getUint32(20)>10000000) throw Error('Invalid PNG bounds');
  const img = new Image();
  img.src = p.png;
  await img.decode();
  const surface = document.createElement('canvas');
  surface.width = img.naturalWidth;
  surface.height = img.naturalHeight;
  const c = surface.getContext('2d');
  c.drawImage(img,0,0);
  const pixels = c.getImageData(0,0,surface.width,surface.height), d = pixels.data;
  const ink = p.id === 'L1' ? [255,185,103] : [88,225,255];
  for (let i=0;i<d.length;i+=4) {
    d[i+3] = d[i+3] * (1 - Math.min(d[i],d[i+1],d[i+2])/255);
    d[i] = ink[0]; d[i+1] = ink[1]; d[i+2] = ink[2];
  }
  c.putImageData(pixels,0,0);
  return { ...p, png:undefined, surface };
}

export function referenceTools(wrap, canvas, view, doc, redraw) {
  const box = document.createElement('details');
  box.style.cssText = 'position:absolute;left:10px;bottom:38px;z-index:11;color:white;background:#10233d;padding:7px;border-radius:6px;font:12px sans-serif;max-width:92%';
  box.innerHTML = `<summary style="cursor:pointer">Plan reference</summary>
    <button type="button">Open .icref</button>
    <input type="file" accept=".icref" hidden>
    <select aria-label="Reference floor"><option value="both">Both plans</option>
    <option value="active">Active floor</option><option value="L1">L1 amber</option>
    <option value="L2">L2 blue</option><option value="off">Hidden</option></select>
    <input type="range" min="0" max="1" step="0.05" value="0.9" style="width:68px" aria-label="Reference opacity">
    <button type="button">Fit</button><button type="button">Remove</button>
    <div role="status" style="max-width:350px;margin-top:5px">Local overlay only. Excluded from saves and exports.</div>`;
  wrap.appendChild(box);
  const [open,fit,remove] = box.querySelectorAll('button');
  const [input,fade] = box.querySelectorAll('input');
  const message = box.querySelector('div');
  mode = box.querySelector('select'); opacity = fade;
  mode.onchange = fade.oninput = () => redraw();
  open.onclick = () => input.click();
  fit.onclick = () => {
    if (!planes.length || owner !== doc.project || !canvas.width || !canvas.height) return;
    const x = Math.min(...planes.map(p=>p.x_mm)), y = Math.min(...planes.map(p=>p.y_mm));
    const w = Math.max(...planes.map(p=>p.x_mm+p.w_mm))-x;
    const h = Math.max(...planes.map(p=>p.y_mm+p.h_mm))-y;
    view.zoom = Math.min(0.5, 0.82*canvas.width/w, 0.72*canvas.height/h);
    view.offsetX = (canvas.width-w*view.zoom)/2 - x*view.zoom;
    view.offsetY = (canvas.height-h*view.zoom)/2 - y*view.zoom;
    redraw();
  };
  remove.onclick = () => {
    ++generation; planes = []; owner = null;
    message.textContent = 'No reference loaded.'; redraw();
  };
  window.addEventListener('iconic:project', () => {
    if (owner && owner !== doc.project) remove.click();
  });
  input.onchange = async () => {
    const file = input.files[0]; input.value = '';
    if (!file) return;
    const request = ++generation, project = doc.project;
    try {
      if (file.size>8000000) throw Error('File exceeds 8 MB');
      const data = JSON.parse(await file.text());
      if (data.schema !== schema || data.units !== 'mm' || !Array.isArray(data.planes) ||
          data.planes.length !== 2 || new Set(data.planes.map(p=>p.id)).size !== 2)
        throw Error('Expected a two-floor .icref file');
      const next = await Promise.all(data.planes.map(decode));
      if (generation !== request || doc.project !== project) return;
      planes = next; owner = project; mode.value = 'both';
      message.textContent = 'Draft alignment · L1 amber / L2 blue · reference only · excluded from saves and exports';
      fit.click();
    } catch (e) {
      if (generation === request) message.textContent = 'Reference unchanged. ' + e.message;
    }
  };
}
