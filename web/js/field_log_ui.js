import { saveDraft } from './autosave.js';
import { doc } from './state.js';
import { isManifestSystemActive } from './systems.js';
import { loadCardTemplates, cardSVG } from './render_fab.js';
import { fieldPanels, validateReview, fieldPacket, readFieldPacket } from './field_log.js';

const dialog = document.createElement('dialog');
dialog.id = 'field-log';
dialog.setAttribute('aria-labelledby','field-title');
dialog.innerHTML = `
  <button id="field-close" style="float:right">Close</button>
  <h2 id="field-title">Workshop log</h2>
  <p id="field-project"></p>
  <p>Logs stay in this browser. Save your project after starting a log so its workshop ID travels with it. Moving or replacing a panel hides its previous entry.</p>
  <div id="field-main">
    <div>
      <label>Fabrication panel<select id="field-panel"></select></label>
      <div id="field-card"></div>
      <p>Framing study only. Peer comments do not certify construction.</p>
    </div>
    <div>
      <label>Builder<input id="field-builder" maxlength="80" placeholder="Name or initials"></label>
      <fieldset id="field-checks"></fieldset>
      <label>What happened?<textarea id="field-notes" maxlength="4000"></textarea></label>
      <label>Proposed change<textarea id="field-proposal" maxlength="4000"></textarea></label>
      <label>Photo stage<select id="field-stage"></select></label>
      <label>Add a workshop photo<input type="file" accept="image/png,image/jpeg,image/webp" id="field-photo"></label>
      <div id="field-images"></div>
      <fieldset id="field-review">
        <legend>Peer review</legend>
        <label>Reviewer<input id="field-reviewer" maxlength="80"></label>
        <label>Decision<select id="field-decision"><option value="pending">Pending</option><option value="revise">Request changes</option><option value="reviewed">Reviewed</option></select></label>
        <label>Feedback<textarea id="field-feedback" maxlength="4000"></textarea></label>
      </fieldset>
      <button id="field-save">Save panel</button>
      <button id="field-delete">Delete entry</button>
    </div>
  </div>
  <p>On a new device, extract and load project.json in CAD first. Then import the original ZIP to restore matching panels.</p>
  <button id="field-import">Import workshop ZIP</button>
  <input hidden type="file" accept=".zip,application/zip" id="field-archive">
  <p id="field-status" role="status"></p>
  <button id="field-download">Download contribution ZIP</button>
  <p>Includes the full project and all saved entries matching its current panels, including photos and names. Check consent before sharing.</p>
`;
document.body.append(dialog);
const el = id => dialog.querySelector('#field-' + id);
const message = text => { el('status').textContent = text; };
const fields = ['builder','notes','proposal','reviewer','decision','feedback'];
let db, panels, templates, panel, photos, dirty, busy;
let logs = new Map();
const urls = [];

function openStore() {
  return new Promise((resolve,reject) => {
    const req = indexedDB.open('iconic-cad-field-log', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('entries');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function store(method, key, value) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction('entries', method === 'get' ? 'readonly' : 'readwrite');
    const s = tx.objectStore('entries');
    const req = method === 'put' ? s.put(value,key) : s[method](key);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error || Error('Browser storage unavailable.'));
  });
}

async function run(task) {
  if (busy) return;
  busy = true;
  dialog.inert = true;
  try { await task(); }
  catch (err) { message(err.message); }
  finally { dialog.inert = false; busy = false; }
}

function resetUrls() {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url);
}

function change(review = false) {
  dirty = true;
  if (!review) el('decision').value = 'pending';
  message('Unsaved changes');
}

function images() {
  resetUrls();
  el('images').replaceChildren();
  photos.forEach(({blob,stage}, i) => {
    const link = document.createElement('a');
    link.target = '_blank';
    link.rel = 'noopener';
    const img = document.createElement('img');
    img.src = link.href = URL.createObjectURL(blob);
    urls.push(img.src);
    const title = panel.steps.find(s => s.id === stage)?.title || stage;
    img.alt = title;
    link.append(img, title);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.onclick = () => { photos.splice(i,1); images(); change(); };
    el('images').append(link,remove);
  });
}

function list() {
  el('panel').replaceChildren(...panels.map((p,i) => new Option(
    [p.label,p.tag,p.entity.level,p.designId,p.entity.owner,logs.get(p.key)?.decision].filter(Boolean).join(' · '), i)));
  el('panel').selectedIndex = panels.indexOf(panel);
  el('project').textContent = doc.project.name + ' · ' + logs.size + '/' + panels.length + ' panels logged';
  el('download').disabled = !logs.size;
}

function select(p) {
  panel = p;
  list();
  const log = logs.get(p.key);
  el('delete').disabled = !log;
  for (const f of fields) el(f).value = log?.[f] ?? (f === 'decision' ? 'pending' : f === 'builder' ? p.entity.owner || '' : '');
  el('checks').innerHTML = '<legend>Completed stages</legend>';
  el('stage').replaceChildren();
  for (const step of p.steps) {
    const label = document.createElement('label');
    const check = document.createElement('input');
    check.type = 'checkbox';
    check.value = step.id;
    check.checked = log?.done.includes(step.id) || false;
    label.append(check, ' ' + step.title);
    el('checks').append(label);
    el('stage').add(new Option(step.title,step.id));
  }
  photos = [...(log?.photos || [])];
  images();
  el('card').innerHTML = cardSVG(p.entity,{label:p.label, templates});
  dirty = false;
  message(log ? 'Saved ' + new Date(log.updated).toLocaleString() : '');
}

function discard() {
  return !dirty || confirm('Discard unsaved field notes and photos for this panel?');
}

document.getElementById('btn-field-log').onclick = () => run(async () => {
  if (isManifestSystemActive()) return alert('Workshop logs are available for SEH wall panels.');
  // Persist only a random reference in layout files. Photos and notes remain local.
  doc.project.workshopId ??= Array.from(crypto.getRandomValues(new Uint8Array(16)),
    n => n.toString(16).padStart(2, '0')).join('');
  panels = fieldPanels(doc);
  if (!panels.length) return alert('Place a wall first.');
  if (new Set(panels.map(p => p.key)).size !== panels.length) return alert('Resolve duplicate panels before recording notes.');
  dialog.showModal();
  message('Reading local logs…');
  el('import').disabled = true;
  el('main').hidden = true;
  el('download').disabled = true;
  el('project').textContent = '';
  dirty = false;
  db ??= await openStore();
  templates = await loadCardTemplates();
  const records = await Promise.all(panels.map(async p => [p.key, await store('get',p.key)]));
  logs = new Map(records.filter(([,value]) => value));
  select(panels[0]);
  el('main').hidden = false;
  el('import').disabled = false;
});

dialog.onkeydown = e => e.stopPropagation();
dialog.oncancel = e => { if (busy || !discard()) e.preventDefault(); };
dialog.onclose = resetUrls;
el('close').onclick = () => { if (discard()) dialog.close(); };
el('panel').onchange = e => {
  if (discard()) select(panels[e.target.selectedIndex]);
  else e.target.selectedIndex = panels.indexOf(panel);
};
dialog.oninput = e => {
  if (![el('photo'),el('panel'),el('stage'),el('archive')].includes(e.target)) change(el('review').contains(e.target));
};

el('photo').onchange = e => run(async () => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (photos.length >= 8 || file.size > 15*1024*1024) throw Error('Use up to eight photos per panel, each under 15 MB.');
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1440 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  image.close();
  const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/jpeg',0.85));
  if (!blob) throw Error('Could not read the photo.');
  photos.push({ blob, stage:el('stage').value, attached:new Date().toISOString() });
  images();
  change();
});
el('save').onclick = () => run(async () => {
  const log = Object.fromEntries(fields.map(f => [f, el(f).value.trim()]));
  validateReview(log);
  log.done = [...el('checks').querySelectorAll(':checked')].map(c => c.value);
  log.updated = new Date().toISOString();
  log.photos = photos;
  await store('put',panel.key,log);
  logs.set(panel.key,log);
  select(panel);
  if (!saveDraft(doc)) message('Saved locally. Download the project to retain its workshop ID.');
});
el('delete').onclick = () => run(async () => {
  if (!confirm('Delete these notes, review and photos from this browser?')) return;
  await store('delete',panel.key);
  logs.delete(panel.key);
  select(panel);
});
el('download').onclick = () => run(async () => {
  if (dirty) throw Error('Save this panel before exporting.');
  message('Preparing project and evidence…');
  const bytes = await fieldPacket(doc, panels, logs, templates);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([bytes],{ type:'application/zip' }));
  link.download = 'iconic-workshop.zip';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  message('Prepared ' + logs.size + ' panel entries.');
});

el('import').onclick = () => {
  if (dirty) return message('Save this panel before importing.');
  el('archive').click();
};

el('archive').onchange = e => run(async () => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (dirty) throw Error('Save this panel before importing.');
  message('Checking project, panels and evidence…');
  const {records, skipped} = await readFieldPacket(file,doc,panels);
  const matches = panels.filter(p => records.has(p.key));
  const conflicts = matches.filter(p => logs.has(p.key));
  const warning = conflicts.length
    ? '\nReplace existing notes, photos and reviews for ' + conflicts.map(p => p.label).join(', ') + '?'
    : '';
  const count = matches.length + (matches.length === 1 ? ' matching entry' : ' matching entries');
  const skippedText = skipped ? ' Skipping ' + skipped + ' unmatched.' : '';
  if (!confirm('Import ' + count + '?' + skippedText + warning)) return message('Import canceled.');
  // Atomic write. If a new entry appeared in another tab after the dialog
  // opened, add() will abort the batch instead of replacing it silently.
  await new Promise((resolve,reject) => {
    const tx = db.transaction('entries','readwrite');
    const entries = tx.objectStore('entries');
    tx.oncomplete = resolve;
    tx.onabort = () => reject(Error('Import canceled. Check browser storage and reopen the workshop log.'));
    for (const [key,record] of records) {
      if (logs.has(key)) entries.put(record,key);
      else entries.add(record,key);
    }
  });
  for (const [key,record] of records) logs.set(key,record);
  select(matches[0]);
  message('Imported ' + count + '.' + (skipped ? ' Skipped ' + skipped + ' unmatched.' : ''));
});
