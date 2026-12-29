import { computeRuns } from './runs.js';
import { buildAssemblySteps } from './assembly_steps.js';
import { cardSVG } from './render_fab.js';
import { serializeDoc } from './serialize.js';

function panelKey(workshopId, entity, moduleId, direction) {
  return JSON.stringify([workshopId, entity.level, entity.id, moduleId, direction,
    ...[entity.x_mm, entity.y_mm].map(n => Math.round(n * 100))]);
}

export function fieldPanels(doc) {
  const byEntity = new Map(computeRuns(doc.entities).flatMap(run => run.modules.map(m => [m.entity, m])));
  return doc.entities.filter(e => byEntity.has(e)).map((entity, i) => {
    const { tag, designId } = byEntity.get(entity);
    const label = 'P-' + String(i+1).padStart(2,'0');
    const steps = buildAssemblySteps(entity.mod).map(({ id, title }) => ({ id, title }));
    // Labels can change when another panel moves. Keep records with geometry.
    const key = panelKey(doc.project.workshopId, entity, entity.mod.id, entity.dir);
    return { label, tag, designId, steps, key, entity };
  });
}

export function validateReview(log) {
  if (!log.builder.trim()) throw Error('Enter the builder’s name or initials.');
  if (log.decision !== 'pending') {
    if (!log.reviewer.trim() || !log.feedback.trim()) throw Error('Include the peer’s name and feedback.');
    if (log.reviewer.trim().toLowerCase() === log.builder.trim().toLowerCase()) {
      throw Error('Choose a peer other than the builder to review this panel.');
    }
  }
}

export async function fieldPacket(doc, panels, logs, templates) {
  const { default: JSZip } = await import('../vendor/jszip.min.mjs');
  const zip = new JSZip();
  const manifest = {
    schema: 'iconic.field-log/1', project: doc.project.name, exported: new Date().toISOString(),
    source: 'https://github.com/OpenSourceEcology/iconic-cad', layout: 'project.json', panels: [],
  };
  zip.file('project.json', JSON.stringify(serializeDoc(doc), null, 2));
  for (const { key, label, entity, steps, designId, tag } of panels) {
    const log = logs.get(key);
    if (!log) continue;
    validateReview(log);
    const { photos, ...notes } = log;
    const drawing = label + '/card.svg';
    zip.file(drawing, cardSVG(entity,{ label, templates }));
    const evidence = [];
    for (const [i, photo] of photos.entries()) {
      const path = label + '/photo-' + (i+1) + '.jpg';
      zip.file(path, await photo.blob.arrayBuffer());
      evidence.push({ path, stage: photo.stage, attached: photo.attached });
    }
    manifest.panels.push({ ...notes, panel: label, run: tag, level: entity.level, entity: entity.id,
      module: entity.mod.id, designId, owner: entity.owner || null, drawing, steps, evidence });
  }
  if (!manifest.panels.length) throw Error('Save a panel in this design before exporting.');
  zip.file('field-log.json', JSON.stringify(manifest, null, 2));
  const summary = [
    'ICONIC CAD  /  FIELD NOTES', manifest.project, manifest.exported, manifest.source, '',
    'Open project.json in Iconic CAD. Match each panel ID below to its card.svg and evidence photos.',
    'To restore evidence, load project.json then choose Export Menu > Workshop log > Import workshop ZIP.',
    'Peer feedback is a workshop observation. It does not certify construction or engineering.', '',
  ];
  for (const p of manifest.panels) {
    summary.push(p.panel + '  /  ' + p.run + '  /  ' + p.level + '  /  ' + p.module,
      'Builder  ' + p.builder + '  ·  ' + p.updated,
      ...p.steps.map(s => (p.done.includes(s.id) ? '[x] ' : '[ ] ') + s.title),
      'Observation  ' + p.notes, 'Proposed change  ' + p.proposal,
      'Review  ' + p.decision + '  ' + p.reviewer + '  ' + p.feedback,
      ...p.evidence.map(e => e.stage + '  ' + e.path), '');
  }
  zip.file('README.txt', summary.join('\n'));
  return zip.generateAsync({ type:'uint8array', compression:'DEFLATE' });
}

// Read only the two data files and the JPEGs referenced by matching panels.
// Ignore archived SVGs and regenerate cards from the open design.
export async function readFieldPacket(file, doc, panels) {
  const mb = 1024*1024;
  if (file.size > 128*mb) throw Error('Workshop ZIPs can be up to 128 MB.');
  const { default: JSZip } = await import('../vendor/jszip.min.mjs');
  const archive = await JSZip.loadAsync(await file.arrayBuffer());
  let remaining = 160*mb;
  function read(path, limit) {
    const entry = archive.file(path);
    if (!entry) throw Error('Missing ' + path + ' in workshop ZIP.');
    return new Promise((resolve,reject) => {
      const chunks = [];
      const stream = entry.internalStream('uint8array');
      stream.on('data', bytes => {
        limit -= bytes.length;
        remaining -= bytes.length;
        if (limit < 0 || remaining < 0) {
          stream.pause();
          reject(Error('Workshop data exceeds the import limit.'));
        } else chunks.push(bytes);
      });
      stream.on('error',reject);
      stream.on('end',() => resolve(new Blob(chunks)));
      stream.resume();
    });
  }
  const manifest = JSON.parse(await (await read('field-log.json',8*mb)).text());
  const layout = JSON.parse(await (await read('project.json',8*mb)).text());
  if (manifest?.schema !== 'iconic.field-log/1' || !Array.isArray(manifest.panels) ||
      !Array.isArray(layout?.entities)) throw Error('Expected an Iconic CAD workshop ZIP.');
  if (!doc.project.workshopId || layout.project?.workshopId !== doc.project.workshopId) {
    throw Error('Different workshop. Load the project.json from this ZIP in CAD first.');
  }
  const current = new Map(panels.map(p => [p.key,p]));
  const walls = layout.entities.filter(e => e?.kind === 'wall' || e?.kind === 'iwall');
  const records = new Map();
  const invalid = () => { throw Error('Invalid panel entry or evidence in workshop ZIP.'); };
  for (const row of manifest.panels) {
    if (!/^P-\d+$/.test(row?.panel)) invalid();
    const wall = walls[Number(row.panel.slice(2))-1];
    if (!wall || wall.id !== row.entity || wall.module !== row.module || wall.level !== row.level ||
        !Number.isFinite(wall.x_mm) || !Number.isFinite(wall.y_mm)) invalid();
    const key = panelKey(doc.project.workshopId, wall, wall.module, wall.direction);
    const match = current.get(key);
    if (!match || match.entity.kind !== wall.kind) continue;
    if (records.has(key)) invalid();
    const log = { photos: [] };
    for (const name of ['builder','reviewer','updated','decision','notes','proposal','feedback']) {
      const max = ['notes','proposal','feedback'].includes(name) ? 4000 : 80;
      if (typeof row[name] !== 'string' || row[name].length > max) invalid();
      log[name] = row[name];
    }
    if (!['pending','reviewed','revise'].includes(log.decision) || !Number.isFinite(Date.parse(log.updated))) invalid();
    validateReview(log);
    const validStage = id => match.steps.some(s => s.id === id);
    if (!Array.isArray(row.done) || !row.done.every(validStage) ||
        !Array.isArray(row.evidence) || row.evidence.length > 8) invalid();
    log.done = [...new Set(row.done)];
    for (const [i, photo] of row.evidence.entries()) {
      if (!validStage(photo?.stage) || photo.path !== row.panel + '/photo-' + (i+1) + '.jpg' ||
          typeof photo.attached !== 'string' || !Number.isFinite(Date.parse(photo.attached))) invalid();
      const bytes = await read(photo.path, 15*mb);
      const header = new Uint8Array(await bytes.slice(0,3).arrayBuffer());
      if (header[0] !== 255 || header[1] !== 216 || header[2] !== 255) invalid();
      const blob = bytes.slice(0,bytes.size,'image/jpeg');
      if (typeof createImageBitmap === 'function') {
        const image = await createImageBitmap(blob);
        image.close();
      }
      log.photos.push({ blob, stage:photo.stage, attached:photo.attached });
    }
    records.set(key,log);
  }
  if (!records.size) throw Error('No matching panels. Load project.json from this ZIP to recover the original layout.');
  return { records, skipped:manifest.panels.length - records.size };
}
