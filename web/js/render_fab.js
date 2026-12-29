// =====================================================
// RENDER FAB — the per-design fabrication CARD (parametric SVG).
//
// The card is a THIRD consumer of the member list (after the 3D view and the
// BOM). Its LEFT/derived half — elevation, dimensions, cut list — is drawn
// straight from enumerateMembers(mod) so it can never drift from the model.
// Its RIGHT/authored half — materials, tools, procedure, QC, interconnect
// detail — comes from a per-archetype JSON template (web/data/card_templates)
// merged with instance numbers. Browser-only: no server, no kernel.
//
// Also hosts the build-book composer (buildBookHTML) + download helper, reused
// by the build-summary packet (render_summary.js).
// =====================================================
import { enumerateMembers } from './members.js';
import { IN_TO_MM, STUD_THICK, LUMBER_DEPTH } from './constants.js';
import { doc, ui } from './state.js';
import { cutListGrouped } from './bom.js';
import { shellEnclosed } from './export_gate.js';
import {
  esc, f2, inFrac, ftInLabel, lumberStyle, SHEATH_DEFS,
  panelHeightMM, bayFaces, studLayoutIn, openingOf, designIdFor, archetypeOf,
} from './designs.js';
import { textWidth, wrapText } from './text_metrics.js';

const G = '#0f8a57'; // dimension green (§9)
const INK = '#14110c', SUB = '#4d483f', HEAD = '#5f594d', ACCENT = '#9a4f0f', RULE = '#cfc8ba';

// ---- instance numbers feeding the authored template tokens ----------------
const toIn = mm => mm / IN_TO_MM;
const fr = mm => inFrac(toIn(mm));
const byX = (a, b) => a.x_mm - b.x_mm;
const andList = xs => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs.join(''));
const xList = ms => andList(ms.slice().sort(byX).map(m => fr(m.x_mm)));

function numbers(mod, members = enumerateMembers(mod)) {
  const role = r => members.filter(m => m.role === r);
  const W = mod.width_mm, H = panelHeightMM(members);
  const widthIn = toIn(W), heightIn = toIn(H);
  const fullHeight = role('king')[0] || role('stud')[0];
  const gaps = bayFaces(members).map(b => b.gap);
  const wrapWidth = inFrac(widthIn + 12.75);
  const nums = {
    width: inFrac(widthIn),
    height: inFrac(heightIn),
    stud_len: fullHeight ? fr(fullHeight.h_mm) : '0',
    stud_count: String(role('stud').length),
    plate_count: String(1 + mod.top_plate_count),
    // which plates the studs are fastened to while the frame lies flat
    stud_plates: mod.top_plate_count > 1 ? 'bottom plate and first top plate' : 'bottom plate and top plate',
    // a gap no wider than a stud between two studs takes no batt
    batt_count: String(gaps.filter(g => g > STUD_THICK).length),
    oc: inFrac(toIn(mod.stud_spacing_mm)),
    layout: andList(studLayoutIn(members)),
    last_bay: gaps.length ? fr(gaps[gaps.length - 1]) : '—',
    wrap_size: `${wrapWidth}″ wide`,
    gasket_len: String(Math.round(widthIn * 2 + 9)),
  };
  const ro = openingOf(members);
  if (ro) {
    const header = role('header')[0], sideStuds = role('jack').length ? role('jack') : role('stud');
    const topCripples = role('top_cripple'), lowCripples = role('lower_cripple');
    const plate = role('bottom_plate')[0];
    Object.assign(nums, {
      ro_w: fr(ro.x1 - ro.x0), ro_h: fr(ro.z1 - ro.z0), ro_x: fr(ro.x0),
      header_bottom: fr(ro.z1), sill_h: fr(ro.z0),
      header_plies: String(header.plies), header_nominal: header.nominal, header_len: fr(header.w_mm),
      king_layout: xList(role('king')), side_layout: xList(sideStuds), side_len: fr(sideStuds[0].h_mm),
      cripple_layout: xList(topCripples), cripple_count: String(topCripples.length),
      cripple_len: topCripples.length ? fr(topCripples[0].h_mm) : '0',
      low_cripple_count: String(lowCripples.length),
      low_cripple_len: lowCripples.length ? fr(lowCripples[0].h_mm) : '0',
      plate_piece: fr(plate.w_mm),
      ...(role('short_stud').length ? { short_count: String(role('short_stud').length), short_len: fr(role('short_stud')[0].h_mm), short_layout: xList(role('short_stud')) } : {}),
      ...(role('block').length ? { block_up: fr(role('block')[0].z_mm) } : {}),
    });
  }
  return nums;
}

const fill = (str, nums) => String(str).replace(/\{(\w+)\}/g, (_, k) => (k in nums ? nums[k] : `{${k}}`));

// ---- template loading (cached) --------------------------------------------
export const CARD_TEMPLATES = ['standard', 'window', 'door', 'seh4_double_door', 'seh4_garage'];
let _templates = null;
export async function loadCardTemplates() {
  if (_templates) return _templates;
  const out = {};
  for (const n of CARD_TEMPLATES) {
    try { out[n] = await (await fetch(`data/card_templates/${n}.json`)).json(); }
    catch (e) { console.warn(`card template ${n}.json unavailable`, e); out[n] = null; }
  }
  _templates = out;
  return out;
}

function templateFor(templates, mod) {
  const t = templates && (templates[mod.frame] || templates[archetypeOf(mod)]);
  return t || (templates && templates.standard) || {};
}

// A template line is a string or an object; `if` lists conditions that must all
// hold for this panel. They are read off the member list, so a card never asks
// for a part the panel does not have.
function conditions(members) {
  const has = r => members.some(m => m.role === r);
  const exterior = has('sheathing');
  return {
    exterior, interior: !exterior,
    jacks: has('jack'), sill: has('sill'),
    top_cripples: has('top_cripple'),
    // plates one above the other, not end to end
    double_top_plate: new Set(members.filter(m => m.role === 'top_plate').map(m => m.z_mm)).size > 1,
  };
}
function linesFor(list, members, nums) {
  const c = conditions(members);
  return (list || [])
    .map(it => (typeof it === 'string' ? { text: it } : it))
    .filter(it => (it.if || []).every(k => c[k]))
    .map(it => ({ ...it, text: fill(it.text, nums), ...(it.qty === undefined ? {} : { qty: fill(it.qty, nums) }) }));
}

// Authored non-lumber materials for one instance, tokens filled. Used by the
// build-summary pick list to tally non-lumber across all placed instances.
export function instanceMaterials(templates, mod) {
  const members = enumerateMembers(mod);
  return linesFor(templateFor(templates, mod).materials_nonlumber, members, numbers(mod, members))
    .map(({ qty, text }) => ({ qty, text }));
}

// Whole sheets for the exterior face, 48″ wide plus the remainder (OSE Wall
// Module Specification, width policy). The opening is cut out of the sheets on
// install (docs/aperture_framing_reference.md), so the strips the 3D model
// draws around an opening are not pieces to cut.
function sheathingRows(members, mod) {
  const osb = members.filter(m => m.role === 'sheathing');
  if (!osb.length) return [];
  const w = toIn(Math.max(...osb.map(m => m.x_mm + m.w_mm)) - Math.min(...osb.map(m => m.x_mm)));
  const h = toIn(panelHeightMM(osb));
  const full = Math.floor(w / 48 + 1e-6), rest = w - full * 48;
  const row = (qty, width, h) => ({ qty, part: 'OSB sheathing', nominal: '7/16″', lengthLabel: `${inFrac(width)}×${inFrac(h)}″` });
  // Nobody covers a 16 ft opening: a sheet each side, strips over the header, then the upper row.
  if (mod.frame === 'seh4_garage') return [row(2, 24, 96), row(2, 96, 96 - mod.aperture.ro_h_in), row(5, 48, h - 96)];
  return [...(full ? [row(full, 48, h)] : []), ...(rest > 0.01 ? [row(1, rest, h)] : [])];
}

// Things a builder must know before cutting: a header that does not fit under
// the top plate, or cripples too short to be a real piece.
function fitWarnings(members) {
  const header = members.find(m => m.role === 'header');
  if (!header) return [];
  const space = Math.min(...members.filter(m => m.role === 'top_plate').map(m => m.z_mm)) - header.z_mm;
  const over = header.h_mm - space;
  if (over > 0.1) {
    return [`Do not cut this panel. The header is ${fr(header.h_mm)}″ tall and the space for it is ${fr(space)}″.`];
  }
  const cripple = members.find(m => m.role === 'top_cripple');
  if (cripple && cripple.h_mm < STUD_THICK) {
    return [`Ask the crew lead before you cut. The cripples above the header are only ${fr(cripple.h_mm)}″ long.`];
  }
  return [];
}

// =====================================================
// DRAWING PRIMITIVES
// =====================================================
// Every text carries its own size, colour and font, so nothing depends on a
// stylesheet and the layout can be measured from the SVG alone.
function text(p, x, y, str, o = {}) {
  const a = [`x="${f2(x)}" y="${f2(y)}"`, `font-size="${o.size || 12}"`, `fill="${o.fill || INK}"`];
  if (o.anchor) a.push(`text-anchor="${o.anchor}"`);
  if (o.bold) a.push('font-weight="700"');
  if (o.spacing) a.push(`letter-spacing="${o.spacing}"`);
  if (o.rotate) a.push(`transform="rotate(${o.rotate} ${f2(x)} ${f2(y)})"`);
  p.push(`<text ${a.join(' ')}>${esc(str)}</text>`);
}
function line(p, x1, y1, x2, y2, stroke, width) {
  p.push(`<line x1="${f2(x1)}" y1="${f2(y1)}" x2="${f2(x2)}" y2="${f2(y2)}" stroke="${stroke}" stroke-width="${width}"/>`);
}
// Dimensions: green, tick-slash, witness lines.
const DIM = { size: 12, fill: G };
const slash = (p, x, y) => line(p, x - 3, y + 3, x + 3, y - 3, G, 0.9);
function dimV(p, x, ya, yb, label) {
  line(p, x, ya, x, yb, G, 0.8);
  slash(p, x, ya); slash(p, x, yb);
  if (label) text(p, x - 5, (ya + yb) / 2, label, { ...DIM, anchor: 'middle', rotate: -90 });
}
function dimH(p, y, xa, xb, label) {
  line(p, xa, y, xb, y, G, 0.8);
  slash(p, xa, y); slash(p, xb, y);
  // Over the line, or under it when the span is too short to hold the number.
  const fits = textWidth(label, DIM.size) < xb - xa;
  text(p, (xa + xb) / 2, y + (fits ? -5 : 14), label, { ...DIM, anchor: 'middle' });
}
const witness = (p, x1, y1, x2, y2) => line(p, x1, y1, x2, y2, G, 0.5);

const TYPE_TITLE = { double_door: 'DOUBLE DOOR WALL PANEL', sliding: 'SLIDING DOOR WALL PANEL', garage: 'GARAGE DOOR WALL PANEL' };

// ---- framing-sheet dimensions, chosen by name ------------------------------
// `<member id>.length`, `<stud id>.offset`, `wall.width`, `wall.height`. The
// value is measured from the member that gets drawn. null: no such feature.
function namedDimension(key, members, names, W, H) {
  if (key === 'wall.width') return { side: 'below', a: 0, b: W, value: W, wall: true };
  if (key === 'wall.height') return { side: 'left', a: 0, b: H, value: H, wall: true };
  const cut = key.lastIndexOf('.');
  const m = members[names.indexOf(key.slice(0, cut))], what = key.slice(cut + 1);
  if (!m) return null;
  if (what === 'offset' && m.role === 'stud') return { side: 'below', a: 0, b: m.x_mm, value: m.x_mm };
  if (what !== 'length') return null;
  if (m.role === 'stud') return { side: 'stud', m, a: m.z_mm, b: m.z_mm + m.h_mm, value: m.h_mm };
  return { side: m.role === 'top_plate' ? 'above' : 'below', a: m.x_mm, b: m.x_mm + m.w_mm, value: m.w_mm };
}

// =====================================================
// THE CARD
// =====================================================
// opts: { label (instance tag e.g. "A-1"), templates (loaded map), framing }
//
// framing: draw the lumber frame alone, for a package that covers nothing else
// (ichl_wall/sheet.mjs). { id, title, template, names, dimensions } — names[i]
// is the id of framing member i, dimensions the named features to draw. No
// sheathing and no print date, so the same input always gives the same sheet.
export function cardSVG(entity, opts = {}) {
  const mod = entity.mod;
  const framing = opts.framing || null;
  const members = enumerateMembers(mod).filter(m => !(framing && m.role === 'sheathing'));
  const lumber = members.filter(m => m.role !== 'sheathing');
  const skinned = lumber.length < members.length;
  const isInt = !!mod.interior;
  const studNom = isInt ? '2x4' : '2x6';
  const nums = numbers(mod, members);
  const tpl = framing ? framing.template : templateFor(opts.templates, mod);
  const ro = openingOf(members);
  const steps = linesFor(tpl.procedure, members, nums);
  const materials = linesFor(tpl.materials_nonlumber, members, nums);
  const tools = linesFor(tpl.tools, members, nums).map(t => t.text);
  const checks = linesFor(tpl.qc, members, nums);
  const notes = linesFor(tpl.salient, members, nums);

  const W = mod.width_mm, H = panelHeightMM(members);
  const PT = STUD_THICK;
  const topPlateBottom = Math.min(...members.filter(m => m.role === 'top_plate').map(m => m.z_mm));

  const SVW = 850, SVH = 1040;
  const p = [];
  p.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SVW} ${SVH}" font-family="'Helvetica Neue',Arial,sans-serif">`);
  if (skinned) p.push(`<defs>${SHEATH_DEFS}</defs>`);
  p.push(`<rect x="0" y="0" width="${SVW}" height="${SVH}" fill="#ffffff"/>`);
  p.push(`<rect x="12" y="12" width="826" height="1016" fill="none" stroke="${RULE}" stroke-width="1"/>`);

  // ---- HEADER ----
  p.push('<rect x="12" y="12" width="826" height="60" fill="#faf8f4"/>');
  line(p, 12, 72, 838, 72, '#1a1a1a', 2);
  const typeTitle = (mod.frame && tpl.title) || (ro && TYPE_TITLE[mod.aperture.type]) || tpl.title || 'WALL PANEL';
  text(p, 40, 42, framing ? framing.title : (isInt ? `INTERIOR ${typeTitle}` : typeTitle), { size: 18, bold: true, spacing: 0.5 });
  const swing = mod.aperture && mod.aperture.swing ? ` · opens ${mod.aperture.swing}` : '';
  text(p, 40, 61, `${nums.width}″ × ${nums.height}″ · ${studNom} @ ${nums.oc}″ O.C.${swing}`, { size: 12, fill: SUB });
  text(p, 815, 48, framing ? framing.id : `${designIdFor(mod)}${opts.label && opts.label !== designIdFor(mod) ? ` · ${opts.label}` : ''}`, { size: 15, bold: true, anchor: 'end' });

  const LX = 40, LXE = 465, RX = 500, RXE = 815;
  const section = (x, xe, y, label) => {
    text(p, x, y, label, { size: 12, fill: HEAD, bold: true, spacing: 1.2 });
    line(p, x, y + 8, xe, y + 8, RULE, 0.8);
  };

  // ===================== LEFT — ELEVATION =====================
  section(LX, LXE, 96, mod.frame === 'seh4_garage' ? 'ELEVATION · FROM OUTSIDE' : skinned ? 'ELEVATION · INTERIOR FACE' : 'ELEVATION');

  // Named dimensions, sorted so a longer one sits outside a shorter one.
  const chosen = (framing ? framing.dimensions : []).map(key => ({ key, dim: namedDimension(key, members, framing.names, W, H) }));
  const on = side => chosen.filter(c => c.dim && c.dim.side === side).sort((a, b) => a.dim.value - b.dim.value);
  const ROW = 26;
  const elevTop = 130 + on('above').length * ROW;

  // The panel fits a fixed box: 400 high, and never wider than the column
  // leaves after the dimension lines on both sides.
  const BOX_X = 116, BOX_W = 278;
  const scale = Math.min(400 / H, BOX_W / W);
  const panelX = BOX_X + (BOX_W - W * scale) / 2;
  const px = x => panelX + x * scale;
  const py = z => elevTop + (H - z) * scale;
  const drawBot = py(0);

  lumber.forEach((m, i) => {
    const id = framing ? ` data-member="${esc(framing.names[i])}"` : '';
    p.push(`<rect${id} data-role="${m.role}" x="${f2(px(m.x_mm))}" y="${f2(py(m.z_mm + m.h_mm))}" width="${f2(m.w_mm * scale)}" height="${f2(m.h_mm * scale)}" ${lumberStyle(m.nominal)}/>`);
  });
  if (skinned) {
    p.push(`<rect data-role="sheathing" x="${f2(px(W) + 5)}" y="${f2(elevTop)}" width="8" height="${f2(H * scale)}" fill="url(#bs-sheath)" stroke="#c2b594" stroke-width=".6"/>`);
  }

  // ---- heights, left of the panel ----
  const inner = px(0) - 26, outer = px(0) - 54;
  if (!framing) {
    // The full-height studs, which in the garage wall stop at the top of the header.
    const post = members.find(m => m.role === 'king') || members.find(m => m.role === 'stud');
    const foot = post ? post.z_mm : PT, head = post ? post.z_mm + post.h_mm : topPlateBottom;
    for (const z of [foot, head]) witness(p, inner, py(z), px(0) - 2, py(z));
    for (const z of [0, H]) witness(p, outer, py(z), px(0) - 2, py(z));
    if (foot > 0) dimV(p, inner, py(0), py(foot));
    dimV(p, inner, py(foot), py(head), `${nums.stud_len}″ ${ro ? 'king stud' : 'stud'}`);
    const topDim = `${fr(H - head)}″`;
    const topFits = textWidth(topDim, DIM.size) + 6 < py(head) - py(H);
    dimV(p, inner, py(head), py(H), topFits ? topDim : undefined);
    // Plate thicknesses are too short to write along: outside the witness lines.
    if (!topFits) text(p, inner, py(H) - 6, topDim, { ...DIM, anchor: 'middle' });
    if (foot > 0) text(p, inner, py(0) + 14, `${fr(foot)}″`, { ...DIM, anchor: 'middle' });
    dimV(p, outer, py(0), py(H), ftInLabel(toIn(H)));
  }

  // ---- the opening: size inside it, heights on the right ----
  if (ro) {
    const cx = (px(ro.x0) + px(ro.x1)) / 2, cy = (py(ro.z0) + py(ro.z1)) / 2;
    text(p, cx, cy - 12, 'ROUGH OPENING', { size: 11.5, fill: SUB, bold: true, anchor: 'middle' });
    text(p, cx, cy + 6, `${nums.ro_w}″ × ${nums.ro_h}″`, { size: 14, bold: true, anchor: 'middle' });
    text(p, cx, cy + 22, 'width × height', { size: 10.5, fill: SUB, anchor: 'middle' });
    const right = px(W) + (skinned ? 14 : 2);
    const near = right + 22, far = ro.hasSill ? near + 28 : near;
    for (const z of [0, ro.z1]) witness(p, right, py(z), far, py(z));
    if (ro.hasSill) {
      witness(p, right, py(ro.z0), near, py(ro.z0));
      dimV(p, near, py(0), py(ro.z0), `${nums.sill_h}″ sill`);
      dimV(p, near, py(ro.z0), py(ro.z1), `${nums.ro_h}″ opening`);
    }
    const topLabel = `${nums.header_bottom}″ to ${members.some(m => m.role === 'opening_plate') ? 'top of opening' : 'bottom of header'}`;
    dimV(p, far, py(0), py(ro.z1), textWidth(topLabel, DIM.size) < py(0) - py(ro.z1) ? topLabel : `${nums.header_bottom}″ to header`);
  }

  // ---- widths, below the panel: bays, or the opening and its offsets ----
  let y = drawBot + 30;
  const spans = ro ? [[0, ro.x0], [ro.x0, ro.x1], [ro.x1, W]] : bayFaces(members).map(b => [b.l, b.r]);
  for (const x of new Set(spans.flat())) witness(p, px(x), drawBot + 2, px(x), y + 3);
  for (const [a, b] of spans) dimH(p, y, px(a), px(b), `${fr(b - a)}″`);
  if (!framing) {
    y += 28;
    for (const x of [0, W]) witness(p, px(x), drawBot + 2, px(x), y + 3);
    dimH(p, y, px(0), px(W), ftInLabel(toIn(W)));
  }

  // ---- the named dimensions of a framing sheet ----
  const feature = (key, dim, draw) => {
    p.push(`<g data-feature="${esc(key)}"${dim ? ` data-value-in="${Number(toIn(dim.value).toFixed(6))}"` : ''}>`);
    draw(dim && (dim.wall ? ftInLabel(toIn(dim.value)) : `${fr(dim.value)}″`));
    p.push('</g>');
  };
  const across = (dim, yy, label, panelEdge) => {
    for (const x of new Set([dim.a, dim.b])) witness(p, px(x), panelEdge, px(x), yy);
    // Too narrow to write over (a stud at 0″): the value goes to its right.
    const narrow = textWidth(label, DIM.size, DIM) > (dim.b - dim.a) * scale;
    if (!narrow) return dimH(p, yy, px(dim.a), px(dim.b), label);
    slash(p, px(dim.a), yy); slash(p, px(dim.b), yy);
    line(p, px(dim.a), yy, px(dim.b), yy, G, 0.8);
    text(p, px(dim.b) + 6, yy + 4, label, DIM);
  };
  on('above').forEach(({ key, dim }, i) => feature(key, dim, t => across(dim, elevTop - 12 - i * ROW, t, elevTop - 2)));
  on('left').forEach(({ key, dim }) => feature(key, dim, t => {
    for (const z of [dim.a, dim.b]) witness(p, inner, py(z), px(0) - 2, py(z));
    dimV(p, inner, py(dim.a), py(dim.b), t);
  }));
  on('stud').forEach(({ key, dim }) => feature(key, dim, t => {
    // In the clear bay beside the stud; the last stud uses the bay on its left.
    const last = dim.m.x_mm + dim.m.w_mm > W - 1;
    const x = last ? px(dim.m.x_mm) - 7 : px(dim.m.x_mm + dim.m.w_mm) + 21;
    dimV(p, x, py(dim.a), py(dim.b), t);
  }));
  for (const { key, dim } of on('below')) {
    y += ROW;
    feature(key, dim, t => across(dim, y, t, drawBot + 2));
  }
  y += 6;
  for (const { key } of chosen.filter(c => !c.dim)) {
    y += 20;
    feature(key, null, () => text(p, LX, y, `${key}: not on this wall`, { size: 12, fill: ACCENT, bold: true }));
  }

  // legend
  y += 16;
  let lx = LX;
  const key = (swatch, label) => {
    p.push(`<rect x="${f2(lx)}" y="${f2(y)}" width="14" height="10" ${swatch}/>`);
    text(p, lx + 20, y + 9, label, { size: 11, fill: SUB });
    lx += 20 + textWidth(label, 11) + 20;
  };
  key(lumberStyle(studNom), framing ? `${studNom} framing, ${fr(LUMBER_DEPTH[studNom])}″ deep` : `${studNom} framing`);
  const header = members.find(m => m.role === 'header');
  if (header && header.nominal !== studNom) key(lumberStyle(header.nominal), `${header.nominal} header`);
  if (skinned) key('fill="url(#bs-sheath)" stroke="#c2b594" stroke-width=".6"', '7/16″ OSB, exterior face');
  let ly = y + 32;

  // ---- INTERCONNECT DRILL DETAIL (authored) ----
  const drilled = tpl.hole_pattern && linesFor([{ text: '', if: tpl.hole_pattern.if }], members, nums).length > 0;
  if (drilled) {
    const hp = tpl.hole_pattern;
    const hpNotes = (hp.notes || []).flatMap(n => wrapText(n, 400, 11));
    const boxH = 92 + hpNotes.length * 15;
    p.push(`<rect x="${LX}" y="${f2(ly)}" width="${LXE - LX}" height="${boxH}" fill="#fcf8f2" stroke="#e3c9a6" stroke-width="1"/>`);
    text(p, 52, ly + 19, hp.label, { size: 12, fill: ACCENT, bold: true, spacing: 1.2 });
    // a stud strip with end + center holes (not to scale)
    const sx = 60, sw = 385, sy = ly + 54, hy = sy + 10;
    p.push(`<rect x="${sx}" y="${f2(sy)}" width="${sw}" height="20" ${lumberStyle(studNom)}/>`);
    text(p, sx, sy - 6, 'TOP', { size: 10.5, fill: SUB });
    text(p, sx + sw, sy - 6, 'BOTTOM', { size: 10.5, fill: SUB, anchor: 'end' });
    for (const h of [
      { x: sx + 66, label: `${hp.ends_in}″ from end` },
      { x: sx + sw / 2, label: 'center', pin: true },
      { x: sx + sw - 90, label: `${hp.ends_in}″ from end` },
    ]) {
      p.push(`<circle cx="${f2(h.x)}" cy="${f2(hy)}" r="4" fill="#fff" stroke="#14110c" stroke-width="1.3"/>`);
      line(p, h.x, sy - 2, h.x, sy - 10, G, 0.8);
      text(p, h.x, sy - 13, h.label, { ...DIM, size: 10.5, anchor: 'middle' });
      if (h.pin) p.push(`<circle cx="${f2(h.x - 13)}" cy="${f2(hy)}" r="2.6" fill="${ACCENT}"/>`);
    }
    hpNotes.forEach((n, i) => text(p, 52, sy + 38 + i * 15, n, { size: 11, fill: SUB }));
    ly += boxH + 26;
  }

  // ---- CHECKS + NOTES (authored) ----
  if (!drilled) ly += 16;
  if (checks.length) {
    section(LX, LXE, ly, 'CHECK'); ly += 27;
    for (const c of checks) {
      p.push(`<rect x="${LX}" y="${f2(ly - 9.5)}" width="10" height="10" fill="none" stroke="${INK}" stroke-width="1"/>`);
      for (const ln of wrapText(c.text, LXE - LX - 18, 12)) { text(p, LX + 18, ly, ln); ly += 15; }
      ly += 4;
    }
    ly += 14;
  }
  if (notes.length) {
    section(LX, LXE, ly, 'NOTES'); ly += 27;
    for (const n of notes) {
      text(p, LX, ly, '•');
      for (const ln of wrapText(n.text, LXE - LX - 12, 12)) { text(p, LX + 12, ly, ln); ly += 15; }
      ly += 4;
    }
  }

  // divider
  line(p, 482, 88, 482, 1000, '#e6e0d4', 1);

  // ===================== RIGHT COLUMN =====================
  let ry = 96;
  for (const w of fitWarnings(members)) {
    const lines = wrapText(w, RXE - RX - 24, 12.5, { bold: true });
    const h = 16 + lines.length * 16;
    p.push(`<rect x="${RX}" y="${f2(ry - 12)}" width="${RXE - RX}" height="${h}" fill="#fff3ec" stroke="#b3261e" stroke-width="1.6"/>`);
    lines.forEach((ln, i) => text(p, RX + 12, ry + 7 + i * 16, ln, { size: 12.5, fill: '#8c1d18', bold: true }));
    ry += h + 14;
  }

  // CUT LIST (from the member list)
  section(RX, RXE, ry, 'CUT LIST'); ry += 24;
  const small = { size: 10.5, fill: SUB };
  text(p, RX, ry, 'Qty', small);
  text(p, RX + 40, ry, 'Part', small);
  text(p, 690, ry, 'Size', small);
  text(p, RXE, ry, 'Cut to', { ...small, anchor: 'end' });
  ry += 5;
  line(p, RX, ry, RXE, ry, RULE, 0.8);
  ry += 15;
  for (const row of [...cutListGrouped([entity]).filter(r => r.nominal !== 'OSB'), ...sheathingRows(members, mod)]) {
    text(p, RX, ry, String(row.qty));
    text(p, RX + 40, ry, row.part);
    text(p, 690, ry, row.nominal, { fill: SUB });
    text(p, RXE, ry, row.lengthLabel, { anchor: 'end' });
    ry += 17;
  }
  ry += 15;

  if (materials.length) {
    section(RX, RXE, ry, 'OTHER MATERIALS'); ry += 24;
    for (const it of materials) {
      text(p, RX, ry, it.qty);
      for (const ln of wrapText(it.text, RXE - RX - 24, 12)) { text(p, RX + 24, ry, ln); ry += 15; }
      ry += 2;
    }
    ry += 14;
  }

  if (tools.length) {
    section(RX, RXE, ry, 'TOOLS'); ry += 24;
    for (const ln of wrapText(tools.join(', '), RXE - RX, 12)) { text(p, RX, ry, ln); ry += 15; }
    ry += 15;
  }

  if (steps.length) {
    section(RX, RXE, ry, 'STEPS'); ry += 24;
    steps.forEach((step, i) => {
      text(p, RX, ry, `${i + 1}.`, { fill: G, bold: true });
      for (const ln of wrapText(step.text, RXE - RX - 24, 12)) { text(p, RX + 24, ry, ln); ry += 14.5; }
      ry += 4.5;
    });
  }

  // ---- footer ----
  const printed = framing ? '' : ` · Printed ${new Date().toISOString().slice(0, 10)}`;
  text(p, SVW / 2, SVH - 18, `Iconic CAD / Open Source Ecology · CC BY-SA 4.0${printed}`, { size: 10, fill: SUB, anchor: 'middle' });

  p.push('</svg>');
  return p.join('\n');
}

// =====================================================
// BUILD-BOOK COMPOSER + EXPORT
// =====================================================
// A sheet is { label, title?, sections:[{type,svg}], fullpage? }. Generalised
// so both the fab book and the build-summary packet feed the same composer.
// banner (optional): { label, warn } — a scope label (e.g. "FRAMING-ONLY PACK")
// and an optional warning line shown at the top of the book and in print, so an
// incomplete export is never presented as a finished house. (CAD-AUD-008)
export function buildBookHTML(sheets, docTitle = 'Iconic CAD — Fab Drawings', banner = null) {
  const bannerHTML = banner ? `
  <div class="export-banner">
    <strong>${esc(banner.label)}</strong>${banner.warn ? ` — ${esc(banner.warn)}` : ''}
  </div>` : '';
  const sheetHTML = sheets.map(sh => `
    <div class="panel-sheet${sh.fullpage ? ' fullpage' : ''}">
      ${sh.title === null ? '' : `<h2>${esc(sh.title || sh.label)}</h2>`}
      ${sh.sections.map(sec => `<div class="section section-${sec.type}">${sec.svg}</div>`).join('\n')}
    </div>`).join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${esc(docTitle)}</title>
<style>
  body { font-family: Helvetica, Arial, sans-serif; margin: 24px; color: #222; }
  h1 { font-size: 18px; }
  h2 { font-size: 13px; color: #444; margin: 0 0 8px; }
  .panel-sheet { margin-bottom: 32px; }
  .section svg { max-width: 100%; height: auto; }
  .export-banner { border: 2px solid #c1440e; background: #fff3ec; color: #7a2d0a;
    padding: 8px 12px; margin: 0 0 18px; font-size: 12px; border-radius: 4px; }
  @media print {
    body { margin: 0; }
    h1 { display: none; }
    .export-banner { display: block; }
    .panel-sheet { page-break-after: always; margin: 0; padding: 12px; }
  }
</style></head>
<body>
  <h1>${esc(docTitle)}</h1>
  ${bannerHTML}
  ${sheetHTML}
</body></html>`;
}

export function downloadText(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function openPrintWindow(html) {
  const w = window.open('', '_blank');
  if (w) { w.document.write(html); w.document.close(); w.focus(); w.print(); }
}

function buildSheets(panels, templates) {
  return panels.map((item, i) => {
    const entity = item.entity || item;
    const label = item.label || `P-${String(i + 1).padStart(2, '0')}`;
    return {
      label,
      title: `${label} — ${entity.mod.id}`,
      entity,
      sections: [{ type: 'card', svg: cardSVG(entity, { label, templates }) }],
    };
  });
}

// Zero-arg, reads `doc` itself. async because the authored card half loads from
// the template JSON.
export async function exportFabDrawings(filename) {
  const allPanels = doc.entities.filter(e => e.kind === 'wall' || e.kind === 'iwall');
  if (allPanels.length === 0) { alert('Place modules first.'); return; }

  // Assign stable whole-house panel labels BEFORE filtering to a builder packet.
  let tagged = allPanels.map((entity, i) => ({ entity, label: `P-${String(i + 1).padStart(2, '0')}` }));
  let activeBuilder = null;
  if (ui.claimFilter) {
    const owned = tagged.filter(x => x.entity.owner === ui.claimFilter);
    if (owned.length > 0) {
      tagged = owned;
      activeBuilder = ui.claimFilter;
    }
  }

  const templates = await loadCardTemplates();
  const sheets = buildSheets(tagged, templates);

  // Fab drawings are always a framing-only pack; warn if the shell isn't closed.
  const banner = framingPackBanner();
  if (activeBuilder) banner.label = `BUILDER PACKET · ${activeBuilder.toUpperCase()} (${tagged.length} PANELS)`;

  const title = activeBuilder ? `Iconic CAD — Fab Drawings (${activeBuilder})` : 'Iconic CAD — Fab Drawings';
  if (tagged.length === 1 && !activeBuilder) {
    downloadText(sheets[0].sections[0].svg, `fab-${sheets[0].label}.svg`, 'image/svg+xml');
  } else {
    downloadText(buildBookHTML(sheets, title, banner), filename || 'fab-drawings.html', 'text/html');
  }
  openPrintWindow(buildBookHTML(sheets, title, banner));
}

// The framing-only scope label shared by fab drawings and the build summary.
export function framingPackBanner() {
  return {
    label: 'FRAMING-ONLY PACK',
    warn: shellEnclosed() ? '' : 'shell is not yet a closed silhouette — review before building.',
  };
}
