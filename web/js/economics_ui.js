import { budgetRecord } from './budget_record.js';
import { doc } from './state.js';
import { aggregateLineItems, getCatalog } from './bom.js';
import { isManifestSystemActive } from './systems.js';
import { measureBuild, parseBrief, estimateWork, starters, matches, poolCuts } from './economics.js';
import { serializeDoc } from './serialize.js';
import { applyLoadedData } from './load.js';
import { markModelChanged } from './app.js';
import { setActiveChallenge, getActiveChallenge } from './challenges.js';
import { esc } from './designs.js';

const byId = id => document.getElementById(id);
const dialog = byId('wall-budget');
const form = byId('wall-inputs');
const launch = byId('wall-budget-launch');
const money = value => value.toLocaleString('en-US', {style:'currency', currency:'USD'});
const number = value => Number(value.toFixed(2));
let current, pinned, options, selected, settings, cachedOptions;
const inputs = form.elements;
function scope() {
  const whole = inputs.whole.value === '1';
  byId('build-rates').hidden = !whole;
  byId('build-rates').querySelectorAll('input').forEach(input => { input.disabled = !whole; });
  byId('wall-scope').textContent = (whole
    ? 'Planning estimate with sample allowances. Before slab generation we project a 4″ slab, 12 × 18″ beam and climate-based skirt.'
    : 'Wall framing and panel labor only. For foundations, decks, openings and other trades choose Whole build.') +
    (inputs.green.value === '1' ? ' Greenhouse starters add a windowed east room with a standard roof. Growing performance is unverified.' : '');
}
byId('wall-apply').onclick = () => {
  const input = byId('wall-brief');
  const parsed = parseBrief(input.value.trim() || input.placeholder);
  const labels = { budget:'budget', crew:'crew size', beds:'bedrooms', days:'workdays', green:'greenhouse' };
  const names = Object.keys(parsed);
  byId('wall-read').textContent = names.length ? 'Updated ' + names.map(k => labels[k]).join(', ') +
    '. Other values stay as entered. Review all fields.' : 'No values recognized. Use the example format or enter values below.';
  if (!names.length) return;
  for (const k of names) inputs[k].value = parsed[k];
  inputs.whole.value = '1';
  byId('wall-type').value = 'plans';
  scope();
  refresh();
};
byId('wall-brief').onkeydown = event => { if (event.key === 'Enter') byId('wall-apply').click(); };


function metrics(plan) {
  return [money(plan.materials), plan.boards, plan.bedrooms, Math.round(plan.area), number(plan.labor), plan.duration, money(plan.total)];
}

function row(label, plan, action = '') {
  return '<tr><th scope="row">' + esc(label) + '</th>' +
    metrics(plan).map(n => '<td>' + n + '</td>').join('') + '<td>' + action + '</td></tr>';
}

function update() {
  if (isManifestSystemActive() || !Object.keys(getCatalog()).length) {
    launch.hidden = true;
    return;
  }
  launch.hidden = byId('bom-content').style.display === 'none';
  if (!settings) {
    inputs.concrete.value = getCatalog().concrete_m3.unit_price;
    inputs.insulation.value = getCatalog().eps_skirt_sf.unit_price;
    scope();
  }
  current = measureBuild(doc.entities, doc.project.stories, getCatalog(),doc.project);
  refresh();
}

function refresh() {
  const valid = form.checkValidity();
  byId('budget-remove').hidden = !doc.project.planner;
  byId('budget-save').disabled = !valid;
  if (valid) {
    settings = Object.fromEntries([...new FormData(form)].map(([k,v]) => [k,Number(v)]));
  }
  const work = estimateWork(current, settings);
  launch.textContent = current.panels
    ? (settings.whole ? 'Build · ' : 'Walls · ') + (work.partial ? 'Partial ' : '') + money(work.total) + ' · ' + number(work.labor) + ' h ↗'
    : 'Plan by budget ↗';
  if (!dialog.open) return;
  byId('wall-results').hidden = !valid;
  byId('wall-message').textContent = !valid ? 'Enter valid values in all fields.'
    : current.missing.length ? 'Partial estimate. Missing prices for ' + current.missing.join(', ')
    : !current.panels ? 'Choose a starter to begin.'
    : work.partial ? 'Close the exterior on every level for a whole-build estimate. Showing wall costs only.'
    : money(Math.abs(settings.budget - work.total)) + (work.total > settings.budget ? ' over budget' : ' left') +
      ' · ' + (work.duration > settings.days ? (work.duration - settings.days) + ' days late' : 'Within schedule') +
      (work.area ? ' · ' + money(work.total / work.area) + ' per enclosed ft²' : '');
  const breakdown = byId('build-breakdown');
  breakdown.textContent = '';
  if (!valid) return;
  if (settings.whole && work.complete) {
    const labels = {walls:'Walls',foundation: (work.existing ? 'Foundation' : 'Projected foundation') +
      ' (' + number(work.concrete) + ' m³, ' + Math.round(work.insulation) + ' ft² skirt)',
      roof:'Roof (' + Math.round(work.roofArea) + ' ft²)',floor:'Upper deck (' + Math.round(work.floorArea) + ' ft²)',
      openings:work.openings + ' openings',finish:'Finish + MEP',growing:'Grow equipment',site:'Site',labor:'Crew'};
    breakdown.textContent = Object.entries(work.costs).filter(([,v]) => v).map(([k,v]) => labels[k] + ' ' + money(v)).join(' · ');
  }
  if (work.panels && (work.bedrooms < settings.beds || (settings.green && !work.greenhouse))) {
    byId('wall-message').textContent += ' · Room requirements unmet';
  }
  byId('wall-pin').disabled = !work.panels || !!work.missing.length;
  byId('wall-unpin').hidden = !pinned;
  const rows = [row('Current', work)];
  if (pinned) {
    rows.push(row('Pinned · ' + pinned.file.project.name, estimateWork(pinned.metrics, settings),
      '<button data-choice="pin">Restore</button>'));
  }
  const key = JSON.stringify([doc.project.roof,doc.project.climate?.frost_mm]);
  if (cachedOptions !== key) { options = starters(getCatalog(),doc.project); cachedOptions = key; }
  selected = matches(options, settings, byId('wall-type').value);
  for (const [index, choice] of selected.entries()) {
    rows.push(row(choice.name, choice.work, '<button data-choice="' + index + '">Edit</button>'));
  }
  byId('wall-comparison').innerHTML = rows.join('');
  byId('wall-zero').hidden = !!selected.length;
}

function showCuts() {
  const catalog = getCatalog();
  const plan = poolCuts(doc.entities, catalog);
  const details = byId('wall-cuts');
  details.hidden = !current.panels;
  details.open = false;
  if (!current.panels) return;
  const summary = details.querySelector('summary');
  const body = byId('wall-patterns');
  if (plan.error || current.missing.length) {
    summary.textContent = 'Stock comparison unavailable';
    body.textContent = plan.error || 'Some materials have no price.';
    return;
  }
  const lumber = Object.entries(aggregateLineItems(doc.entities))
    .filter(([key]) => /^2x\d+_\d+ft$/.test(key))
    .reduce((total,[key,qty]) => total + catalog[key].unit_price * qty, 0);
  const groups = new Map();
  for (const b of plan.boards) {
    const pattern = b.nominal + ' × ' + b.length / 12 + ' ft → ' +
      b.cuts.map(cut => +cut.toFixed(4)).join(' + ') + ' in';
    groups.set(pattern, (groups.get(pattern) || 0) + 1);
  }
  summary.textContent = 'Pool cuts · ' + current.boards + ' → ' + plan.boards.length + ' boards · ' +
    (plan.cost < lumber ? 'potential savings ' + money(lumber - plan.cost) : 'keep BOM pricing');
  body.textContent = 'Lumber only ' + money(lumber) + ' → ' + money(plan.cost) + '. About ' +
    number(plan.left / 12) + ' ft remaining before end trims. Assumes matching grades and ⅛ in between cuts. ' +
    'Check lengths, grades and saw allowances before cutting. BOM unchanged.\n\n' +
    [...groups].map(([pattern, count]) => count + ' × ' + pattern).join('\n');
}

launch.onclick = () => {
  dialog.showModal();
  if (!form.checkValidity()) {
    for (const input of form.elements) if (!input.validity.valid) input.value = settings[input.name] ?? input.defaultValue;
  }
  refresh();
  showCuts();
};
dialog.onkeydown = event => event.stopPropagation();
byId('wall-close').onclick = () => dialog.close();
form.oninput = e => {
  if (e.target === inputs.whole || e.target === inputs.green) scope();
  if (e.target === inputs.green || e.target === inputs.beds) byId('wall-type').value = 'plans';
  refresh();
};
form.onsubmit = event => event.preventDefault();
byId('wall-type').onchange = refresh;
byId('budget-save').onclick = () => {
  const planner=budgetRecord(settings);
  if (!planner || !form.reportValidity()) return;
  doc.project.planner=planner;
  byId('budget-sharing').textContent='Saved. These values travel in layout files and links. Village uses the whole-build estimate when available.';
  markModelChanged();
};
byId('budget-remove').onclick = () => {
  delete doc.project.planner;
  byId('budget-sharing').textContent='Rates removed from this project. The comparison still uses the displayed values.';
  markModelChanged();
};
window.addEventListener('iconic:loaded',()=>{
  if (doc.project.planner) {
    for (const [k,v] of Object.entries(doc.project.planner)) inputs[k].value=v;
    scope();
    update();
  }
  byId('budget-sharing').textContent=doc.project.planner ?
    'Loaded saved rates. Use Save rates again after editing.' :
    'Saved rates travel in layout files and links. Village uses the whole-build estimate when available.';
});
byId('wall-pin').onclick = () => {
  pinned = { metrics: current, file: structuredClone(serializeDoc(doc)), challenge: getActiveChallenge()?.id };
  refresh();
};
byId('wall-unpin').onclick = () => { pinned = null; refresh(); };
byId('wall-comparison').onclick = event => {
  const key = event.target.dataset.choice;
  if (!key) return;
  const restore = key === 'pin';
  const choice = selected[key];
  const file = restore ? pinned.file : serializeDoc({
    version: 2, units: 'mm', entities: choice.plan.entities,
    project: {
      name: choice.name, system: 'seh', climate: doc.project.climate, roof: doc.project.roof,
      stories: choice.plan.stories, roomNames: choice.plan.roomNames,
    },
  });
  if (doc.entities.length && !confirm('Open ' + file.project.name +
    '? This replaces your current design, undo history and autosave. Save or pin the current design first if needed.')) return;
  applyLoadedData(file);
  setActiveChallenge(restore ? pinned.challenge : null);
  dialog.close();
  markModelChanged();
  window.dispatchEvent(new Event('iconic:project'));
  window.dispatchEvent(new Event('iconic:loaded'));
};

// The existing BOM updates on pricing completion, project changes and edits.
new MutationObserver(update).observe(byId('bom-content'), { childList: true, attributes: true });
window.addEventListener('iconic:project', update);
update();
