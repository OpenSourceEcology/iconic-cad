/**
 * Fab-card layout and content, measured from the SVG in plain Node.
 *
 * Every text on the card is turned into a box (its printed width comes from
 * text_metrics.js, checked below against widths measured in a browser), then
 * boxes are compared with the page border, the columns, each other and the
 * drawn lumber. Runs for every module, so a new module is covered on arrival.
 *
 * Run from repo root: node tests/fab_card_layout.mjs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { ALL_MODULES, IN_TO_MM } from '../web/js/constants.js';
import { enumerateMembers } from '../web/js/members.js';
import { cardSVG, instanceMaterials, CARD_TEMPLATES } from '../web/js/render_fab.js';
import { ftInLabel, inFrac, openingOf, designIdFor } from '../web/js/designs.js';
import { cutListGrouped } from '../web/js/bom.js';
import { textWidth, wrapText } from '../web/js/text_metrics.js';
import { namedFraming } from '../ichl_wall/framing.mjs';

let passed = 0, failed = 0;
const check = (cond, label) => { if (cond) passed++; else { failed++; console.error(`  FAIL ${label}`); } };
const eq = (a, b, label) => check(a === b, `${label}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`);

const templates = Object.fromEntries(CARD_TEMPLATES.map(n =>
  [n, JSON.parse(readFileSync(new URL(`../web/data/card_templates/${n}.json`, import.meta.url), 'utf8'))]));
const mod = id => ALL_MODULES.find(m => m.id === id);
const card = (m, t = templates) => cardSVG({ kind: m.interior ? 'iwall' : 'wall', mod: m }, { label: 'P-01', templates: t });

// ---- SVG -> boxes ----------------------------------------------------------
const attrs = s => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], m[2]]));
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function texts(svg) {
  return [...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].map(([, raw, body]) => {
    const a = attrs(raw), t = unesc(body), size = +a['font-size'], x = +a.x, y = +a.y;
    const w = textWidth(t, size, { bold: a['font-weight'] === '700', spacing: +(a['letter-spacing'] || 0) });
    const back = a['text-anchor'] === 'middle' ? w / 2 : a['text-anchor'] === 'end' ? w : 0;
    const up = size * 0.74, down = size * 0.21;
    if (!a.transform) return { t, size, x0: x - back, x1: x - back + w, y0: y - up, y1: y + down };
    if (!a.transform.startsWith('rotate(-90 ')) throw new Error(`unexpected transform ${a.transform}`);
    return { t, size, x0: x - up, x1: x + down, y0: y + back - w, y1: y + back };
  });
}
const wood = svg => [...svg.matchAll(/<rect ([^>]*data-role=[^>]*)\/>/g)].map(([, raw]) => {
  const a = attrs(raw);
  return { role: a['data-role'], t: a['data-role'], x0: +a.x, y0: +a.y, x1: +a.x + +a.width, y1: +a.y + +a.height };
});
const hits = (a, b, slack = 0.3) =>
  Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > slack && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > slack;

function layoutProblems(svg) {
  const T = texts(svg), out = [];
  if (!svg.includes('viewBox="0 0 850 1040"')) out.push('not one 850×1040 page');
  if (T.length < 15) out.push(`only ${T.length} texts found`);
  for (const a of T) {
    if (a.x0 < 16 || a.x1 > 834 || a.y0 < 16 || a.y1 > 1026) out.push(`outside the border: ${a.t}`);
    if (a.y0 > 80 && a.y1 < 1000 && a.x0 < 482 && a.x1 > 482) out.push(`crosses the column line: ${a.t}`);
    if (a.y0 > 1000 && a.y0 < 1008) out.push(`runs into the footer: ${a.t}`);
    if (a.size < 10) out.push(`too small to read on paper: ${a.t}`);
  }
  T.forEach((a, i) => T.slice(i + 1).forEach(b => { if (hits(a, b)) out.push(`overlap: "${a.t}" and "${b.t}"`); }));
  for (const r of wood(svg)) {
    if (r.x0 < 40 || r.x1 > 470) out.push(`${r.role} drawn outside the left column`);
    for (const a of T) if (hits(a, r)) out.push(`"${a.t}" printed on the ${r.role}`);
  }
  return out;
}

// ---- 1. the width table is honest: widths in px at 100px, Chromium ---------
const measured = [ // text, Helvetica Neue, Arial
  ['Cut 4 studs to 91½″ (= 96″ − 3 plates × 1½″).', 2043, 1982],
  ['Mark the left edge of each stud on the bottom plate', 2303, 2257],
  ['house wrap, 9′ × 60¾″', 1029, 991],
  ['ROUGH OPENING', 841, 861],
  ['3-⅛″ and 2½″ T25 screws', 1185, 1142],
];
for (const [str, helveticaNeue, arial] of measured) {
  const w = textWidth(str, 100), real = Math.max(helveticaNeue, arial);
  check(w >= real * 0.995 && w <= real * 1.15, `textWidth("${str}") = ${w.toFixed(0)}, browser ${real}`);
}
check(wrapText('one two three four five six', 60, 12).every(l => textWidth(l, 12) <= 60), 'wrapText keeps to the width');

// ---- 2. the checker itself reports what it is meant to report --------------
{
  const page = body => `<svg viewBox="0 0 850 1040">${body}</svg>`;
  const t = (x, y, s, extra = '') => `<text x="${x}" y="${y}" font-size="12" fill="#000"${extra}>${s}</text>`;
  const found = (body, word) => layoutProblems(page(body)).some(m => m.includes(word));
  check(found(t(700, 300, 'Screw studs through the bottom and first top plate'), 'outside the border'), 'checker sees text past the border');
  check(found(t(100, 96, 'ELEVATION') + t(120, 90, 'top stack', ' text-anchor="middle" transform="rotate(-90 120 90)"'), 'overlap'), 'checker sees rotated overlap');
  check(found(t(100, 300, 'plates') + '<rect data-role="stud" x="105" y="200" width="7" height="300"/>', 'printed on the stud'), 'checker sees text on lumber');
}

// ---- 3. every module's card -------------------------------------------------
const OWN_PROCESS = /TBD|pending|stub|derived|template|model|authored|\{\w+\}|undefined|NaN/i;
for (const m of ALL_MODULES) {
  for (const [kind, t] of [['full', templates], ['no templates', null]]) {
    const problems = layoutProblems(card(m, t));
    check(problems.length === 0, `${m.id} (${kind}):\n    ${problems.join('\n    ')}`);
  }
  const all = texts(card(m)).map(a => a.t);
  const bad = all.filter(s => OWN_PROCESS.test(s));
  check(bad.length === 0, `${m.id}: text not meant for a builder: ${bad.join(' | ')}`);
  for (const head of ['CUT LIST', 'OTHER MATERIALS', 'TOOLS', 'STEPS', 'CHECK']) check(all.includes(head), `${m.id}: has ${head}`);

  // Every lumber member is drawn, at one scale.
  const members = enumerateMembers(m), lumber = members.filter(x => x.role !== 'sheathing');
  const drawn = wood(card(m)).filter(r => r.role !== 'sheathing');
  eq(drawn.length, lumber.length, `${m.id}: lumber drawn`);
  const topPlate = drawn.findIndex(r => r.role === 'top_plate'), scale = (drawn[topPlate].x1 - drawn[topPlate].x0) / lumber[topPlate].w_mm;
  check(drawn.every((r, i) => Math.abs((r.x1 - r.x0) - lumber[i].w_mm * scale) < 0.02 && Math.abs((r.y1 - r.y0) - lumber[i].h_mm * scale) < 0.02),
    `${m.id}: members drawn to one scale`);

  // OSE's answers on the sheets (December 2026): wrap goes on at house level except at windows, interior
  // panels are nailed together, and the header, jacks, cripples and second top plate are nailed.
  const job = all.join(' '), isWindow = m.aperture?.type === 'window';
  check(/staple house wrap/i.test(job) === isWindow && instanceMaterials(templates, m).some(it => /house wrap/i.test(it.text)) === isWindow, `${m.id}: only window panels are wrapped`);
  check(!/9′ ×|18″ bottom/.test(job), `${m.id}: no fixed wrap length or overhang`);
  // The garage wall is framed in place, so it has no panel joints to bolt.
  check(/BOLT HOLES/.test(job) === (!m.interior && m.frame !== 'seh4_garage') && !(m.interior && /\bbolt|drill bits/i.test(job)), `${m.id}: bolts only on exterior panels`);
  check(!/Fasten (a jack|the jack|the \d+ header|the header|the \d+ cripples|the second top)/.test(job), `${m.id}: nailed joints say so`);

  // An interior panel has no exterior layers, so its card must not ask for them.
  if (m.interior) {
    const exterior = all.filter(s => /OSB|wrap|R-19|gasket|insulation|exterior|staple/i.test(s));
    check(exterior.length === 0, `${m.id}: exterior layers on an interior card: ${exterior.join(' | ')}`);
    check(instanceMaterials(templates, m).every(it => !/wrap|R-19|gasket/i.test(it.text)), `${m.id}: pick list has no exterior layers`);
  }
}
eq(texts(cardSVG({ kind: 'wall', mod: ALL_MODULES[0] }, { label: designIdFor(ALL_MODULES[0]), templates })).filter(a => a.t.includes('W-01'))[0].t,
  'W-01', 'design id is not printed twice');

// ---- 4. the opening, against the module's aperture definition --------------
const custom = structuredClone(mod('window_4x10_2x6_36x48'));
Object.assign(custom.aperture, { ro_w_in: 30.5, ro_h_in: 40, sill_in: 33.25 }); // sizes no stock module has
for (const m of [...ALL_MODULES.filter(x => x.aperture), custom]) {
  const a = m.aperture, ro = openingOf(enumerateMembers(m)), near = (x, y) => Math.abs(x / IN_TO_MM - y) < 1e-6;
  check(near(ro.x1 - ro.x0, a.ro_w_in) && near(ro.z1 - ro.z0, a.ro_h_in) && near(ro.z0, a.sill_in), `${m.id}: opening measured from members`);
  const svg = card(m), T = texts(svg), all = T.map(x => x.t), name = `${m.id} ${a.ro_w_in}×${a.ro_h_in}`;
  check(all.includes(`${inFrac(a.ro_w_in)}″ × ${inFrac(a.ro_h_in)}″`), `${name}: opening size printed`);
  const topOf = { seh4_double_door: 'top of opening', seh4_garage: 'header' }[m.frame] || 'bottom of header';
  check(all.includes(`${inFrac(a.sill_in + a.ro_h_in)}″ to ${topOf}`), `${name}: header height printed`);
  eq(all.includes(`${inFrac(a.sill_in)}″ sill`), a.type === 'window', `${name}: sill height printed on windows only`);
  const offset = `${inFrac((m.width_mm / IN_TO_MM - a.ro_w_in) / 2)}″`;
  check(all.filter(s => s === offset).length >= 2, `${name}: offset ${offset} printed at both edges`);
  // the printed size sits inside the opening it describes
  const R = wood(svg), hdr = R.find(r => r.role === 'header'), box = T.find(x => x.t.includes('″ × ') && x.size === 14);
  check(box.y0 > hdr.y1 && box.x0 > hdr.x0 && box.x1 < hdr.x1, `${name}: size printed inside the opening`);
}
check(openingOf(enumerateMembers(mod('wall_4x8_2x6_16oc'))) === null, 'plain wall has no opening');

// ---- 5. pieces that cannot be built as drawn are flagged -------------------
const warned = ALL_MODULES.filter(m => texts(card(m)).some(a => /^(Do not cut|Ask the crew)/.test(a.t))).map(m => m.id);
eq(warned.join(), 'garage_9x8_2x6_96x84', 'only the panels that do not fit carry a warning');
check(!cutListGrouped([{ kind: 'wall', mod: mod('double_door_8x8_2x6_72x83') }]).some(r => r.part === 'Cripple'),
  'no cripples in a gap thinner than a stud');

// ---- 6. steps name only the plate screw that standard.json names -----------
const fastener = /\b(screws?|nails?|bolts?|T25|O\.C\.|spac\w+)\b/i;
for (const n of ['window', 'door']) {
  const named = templates[n].procedure.map(s => s.text).filter(s => fastener.test(s));
  check(named.length > 0 && named.every(s => /^Screw through the \{stud_plates\} into each .*\(3-⅛″ T25\)\.$/.test(s) || /^Drill the bolt holes/.test(s)
    // Nails for these four joints: Marcin Jakubowski, December 2026. He gave no size or spacing, so a step may not either.
    || (/^Nail (a jack|the jack|the \{header_plies\} header|the header|the \{cripple_count\} cripples|the second top plate)/.test(s) && !/\d+d\b|\d″|o\.c\.|every \d/i.test(s))),
    `${n}: fastener with no OSE source: ${named.join(' | ')}`);
}

// ---- the garage wall: cut sizes and the side it is seen from ---------------
{
  const garage = texts(card(mod('garage_20x13_2x6_194x85'))).map(a => a.t);
  for (const t of ['GARAGE DOOR WALL', '6¾″', '24×96″', '96×11¼″', '48×55½″', 'ELEVATION · FROM OUTSIDE']) check(garage.includes(t), `garage wall sheet shows ${t}`);
}

// ---- 7. feet and inches -----------------------------------------------------
for (const [inches, label] of [
  [95.9999, '96″ (8′-0″)'], [95.99999999999999, '96″ (8′-0″)'], [96, '96″ (8′-0″)'], [47.99999999999999, '48″ (4′-0″)'],
  [48, '48″ (4′-0″)'], [91.5, '91½″ (7′-7½″)'], [11.99, '12″ (1′-0″)'], [102, '102″ (8′-6″)'], [11.9, '11⅞″ (0′-11⅞″)'], [0.5, '½″ (0′-½″)'],
]) eq(ftInLabel(inches), label, `ftInLabel(${inches})`);

// ---- 8. framing sheet: as many named dimensions as the package allows ------
for (const spacing of [16, 24]) {
  const { names } = namedFraming(spacing);
  const everything = ['wall.width', 'wall.height', ...names.map(n => `${n}.length`), ...names.filter(n => n.startsWith('stud')).map(n => `${n}.offset`)];
  // 12 is the limit in ichl_wall/contract.py; take them from both ends of the list.
  for (const dimensions of [everything.slice(0, 12), everything.slice(-12), [...everything.slice(0, 6), ...[1, 2, 3, 4, 5, 6].map(i => `stud.gone${i}.offset`)]]) {
    const svg = execFileSync(process.execPath, ['ichl_wall/sheet.mjs', String(spacing), JSON.stringify(dimensions)], { encoding: 'utf8' });
    const problems = layoutProblems(svg);
    check(problems.length === 0, `framing sheet OC${spacing}:\n    ${problems.join('\n    ')}`);
    eq((svg.match(/data-feature=/g) || []).length, dimensions.length, `OC${spacing}: one group per chosen dimension`);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
