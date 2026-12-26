/**
 * Dimensional-assertion harness for docs/aperture_framing_reference.md (#7).
 *
 * The reference doc is the ruling authority on aperture framing. This test
 * encodes its numbers as data and checks enumerateMembers() against them, per
 * member role: count, position, length/height and section (nominal). Every
 * assertion message names the reference section it comes from.
 *
 * Tolerance: 1/16 in. The doc records measured dimensions to 0.01 in (for
 * example 3.55 and 92.62 vs 92.63 for nominally identical studs), so anything
 * tighter would assert measurement noise.
 *
 * Only numbers the doc states are asserted. Where it is silent or ambiguous the
 * member/field is left out (see the comments marked LEFT OUT).
 *
 * EXPECTED_DEVIATIONS are fields where the enumerator knowingly differs from
 * the doc: either a pinned `known_issue` in the module's meta.yaml, or a
 * measured number that contradicts another written rule in docs/ (so the code
 * cannot follow both). Each must still deviate; if one starts matching, the
 * test fails so the marker gets removed rather than left stale.
 */
import { readFileSync } from 'node:fs';
import { ALL_MODULES, IN_TO_MM, LUMBER_DEPTH } from '../web/js/constants.js';
import { enumerateMembers } from '../web/js/members.js';

const TOL = 1 / 16; // inches
const DOC = 'aperture_framing_reference.md';
const S_INTERIOR = `${DOC} § Interior 2x4 door — exact measured layout`;
const S_HARD = `${DOC} § Verified hard numbers`;
const S_EXT = `${DOC} § Exterior 2x6 window/door — framing pattern`;
const S_CHECK_NEW = `${DOC} § Authoritative framing checklist (updated)`;
const S_PARAM = `${DOC} § Parametric model the generator encodes`;

let passed = 0;
const failures = [];
const xfails = [];
const xpasses = [];

const inch = mm => mm / IN_TO_MM;
const near = (a, b) => Math.abs(a - b) <= TOL;
const fmt = v => (Math.round(v * 1000) / 1000).toString();
const toIn = m => ({ ...m, x: inch(m.x_mm), z: inch(m.z_mm), w: inch(m.w_mm), h: inch(m.h_mm) });
const byPos = (a, b) => a.x - b.x || a.z - b.z;
const membersOf = mod => enumerateMembers(mod).map(toIn);
const modById = id => {
  const mod = ALL_MODULES.find(m => m.id === id);
  if (!mod) throw new Error(`no module ${id}`);
  return mod;
};

function check(cond, msg) {
  if (cond) passed++;
  else failures.push(msg);
}

// ---------------------------------------------------------------------------
// Expected deviations: key = `${module}|${member}|${field}`.
// ---------------------------------------------------------------------------
const PRECUT_CONFLICT =
  'CONTRADICTION: the measured table uses precut 92-5/8" studs in a 95.62" panel, but ' +
  `${S_CHECK_NEW} says "The generator currently uses theoretical dimensions (full-length ` +
  'equivalent)" and the module schema fixes module_height_in at 96.0. Unresolved; not chosen here.';
const CRIPPLE_X_CONFLICT =
  'CONTRADICTION: the measured table places the cripples at x=15.50 and 31.00, but ' +
  `${S_PARAM} says "Cripples above header ... at the wall's OC spacing" (16" OC gives 16.00 ` +
  'and 32.00). Unresolved; not chosen here.';

const EXPECTED_DEVIATIONS = new Map([
  ['idoor_4x8_2x4_38x83|panel|height', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Left_Stud (king)|h', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Stud_2|h', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Stud_005|h', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Right_Stud (king)|h', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Top_Plate|z', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Stud_004 (cripple)|h', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Stud_3 (cripple)|h', PRECUT_CONFLICT],
  ['idoor_4x8_2x4_38x83|Stud_004 (cripple)|x', CRIPPLE_X_CONFLICT],
  ['idoor_4x8_2x4_38x83|Stud_3 (cripple)|x', CRIPPLE_X_CONFLICT],
]);

// Single-top-plate exterior modules pinned by a meta.yaml known_issue. The
// text below must appear verbatim (whitespace-normalised) in that meta.yaml.
const PINNED_SINGLE_PLATE = new Map([
  ['double_door_8x8_2x6_72x83',
    'SOL-01 follow-up: the exterior double door requires two top plates, but its 83 in rough opening plus 2x12 header does not fit below a double stack in the 96 in envelope. It remains single-plate pending an explicit envelope/header decision.'],
  ['garage_9x8_2x6_96x84',
    'SOL-03: the exterior garage requires two top plates, but its 84 in rough opening plus 2x12 header does not fit the 96 in envelope. It remains single-plate pending an explicit envelope/header decision; the header intersects that plate (408.375 in3).'],
]);

const usedDeviations = new Set();
function checkField(modId, member, field, actual, expected, section) {
  const key = `${modId}|${member}|${field}`;
  const ok = near(actual, expected);
  const msg = `${modId} ${member}.${field} = ${fmt(actual)}, reference ${fmt(expected)} ±1/16 [${section}]`;
  if (EXPECTED_DEVIATIONS.has(key)) {
    usedDeviations.add(key);
    if (ok) xpasses.push(`${msg} — now matches; remove its EXPECTED_DEVIATIONS entry`);
    else xfails.push(`${msg}\n      ${EXPECTED_DEVIATIONS.get(key)}`);
    return;
  }
  check(ok, msg);
}

// ---------------------------------------------------------------------------
// 1. Interior 2x4 door — the doc's one exact measured table.
//    Size column is W×D×H: D=3.5 is the 2x4 wall depth, so every member is a
//    2x4; the header row (38.00 × 3.5 × 1.5) is laid flat (1.5 vertical).
// ---------------------------------------------------------------------------
const IDOOR = 'idoor_4x8_2x4_38x83';
const INTERIOR_DOOR_TABLE = [
  // name,                   role,           nominal, x,     z,     w,     h
  ['Bottom_Plate',          'bottom_plate', '2x4', 0.00, 0.00, 5.00, 1.5],
  ['Bottom_Plate001',       'bottom_plate', '2x4', 43.00, 0.00, 5.00, 1.5],
  ['Left_Stud (king)',      'king',         '2x4', 0.00, 1.50, 1.5, 92.62],
  ['Stud_2',                'stud',         '2x4', 3.55, 1.50, 1.5, 92.63],
  ['Stud_005',              'stud',         '2x4', 43.00, 1.50, 1.5, 92.63],
  ['Right_Stud (king)',     'king',         '2x4', 46.50, 1.50, 1.5, 92.63],
  ['Top_Plate001 (header)', 'header',       '2x4', 5.00, 83.00, 38.00, 1.5],
  ['Stud_004 (cripple)',    'top_cripple',  '2x4', 15.50, 84.50, 1.5, 9.62],
  ['Stud_3 (cripple)',      'top_cripple',  '2x4', 31.00, 84.50, 1.5, 9.62],
  ['Top_Plate',             'top_plate',    '2x4', 0.00, 94.13, 48.00, 1.5],
];
// The inner full-height studs ("Stud_2", "Stud_005") carry role 'stud': the
// table calls them "inner full-height stud (opening side)", and the notes say
// "no separate jack studs", so the jack role must be absent.

{
  const members = membersOf(modById(IDOOR));
  const roles = [...new Set(INTERIOR_DOOR_TABLE.map(r => r[1]))];
  for (const role of roles) {
    const rows = INTERIOR_DOOR_TABLE.filter(r => r[1] === role).sort((a, b) => a[3] - b[3] || a[4] - b[4]);
    const got = members.filter(m => m.role === role).sort(byPos);
    check(got.length === rows.length,
      `${IDOOR} role '${role}': ${got.length} members, reference ${rows.length} (${rows.map(r => r[0]).join(', ')}) [${S_INTERIOR}]`);
    if (got.length !== rows.length) continue;
    rows.forEach((row, i) => {
      const [name, , nominal, x, z, w, h] = row;
      const m = got[i];
      check(m.nominal === nominal, `${IDOOR} ${name} nominal ${m.nominal}, reference ${nominal} [${S_INTERIOR}]`);
      checkField(IDOOR, name, 'x', m.x, x, S_INTERIOR);
      checkField(IDOOR, name, 'z', m.z, z, S_INTERIOR);
      checkField(IDOOR, name, 'w', m.w, w, S_INTERIOR);
      checkField(IDOOR, name, 'h', m.h, h, S_INTERIOR);
    });
  }
  const jacks = members.filter(m => m.role === 'jack');
  check(jacks.length === 0,
    `${IDOOR}: ${jacks.length} jack studs, reference "no separate jack studs" [${S_INTERIOR}, Notes]`);
  const extra = members.filter(m => m.role !== 'jack' && !roles.includes(m.role));
  check(extra.length === 0,
    `${IDOOR}: members not in the measured table: ${extra.map(m => m.role).join(', ') || '-'} [${S_INTERIOR}]`);
  const top = members.reduce((mx, m) => Math.max(mx, m.z + m.h), 0);
  checkField(IDOOR, 'panel', 'height', top, 95.62, `${S_INTERIOR}, "48\\" wide panel, 95.62\\" tall"`);
  const right = members.reduce((mx, m) => Math.max(mx, m.x + m.w), 0);
  check(near(right, 48), `${IDOOR}: panel width ${fmt(right)}, reference 48 [${S_INTERIOR}]`);
  // Notes: "Rough opening = 38 W × 83 H (floor to header underside at z=83)"
  // and "Bottom plate is cut out across the door opening (x = 5 → 43)".
  const plates = members.filter(m => m.role === 'bottom_plate').sort(byPos);
  const header = members.find(m => m.role === 'header');
  if (plates.length === 2 && header) {
    check(near(plates[1].x - (plates[0].x + plates[0].w), 38),
      `${IDOOR}: bottom-plate cut-out ${fmt(plates[1].x - plates[0].x - plates[0].w)}, reference 38 [${S_INTERIOR}, Notes; ${S_HARD}]`);
    check(near(header.z, 83), `${IDOOR}: RO height (header underside) ${fmt(header.z)}, reference 83 [${S_INTERIOR}, Notes; ${S_HARD}]`);
  }
  check(!members.some(m => m.role === 'sheathing'), `${IDOOR}: interior has no OSB [${S_HARD}]`);
}

// ---------------------------------------------------------------------------
// 2. Verified hard numbers + exterior framing pattern, for every exterior
//    aperture module. The doc gives a PATTERN here, not a measured table
//    (Doorwindow.fcstd "geometry overlaps, used for pattern not exact dims"),
//    so positions are derived from the module's own RO/sill/header params by
//    the doc's stated rules.
//
//    LEFT OUT (doc silent/ambiguous):
//    - header horizontal extent: "spanning king-to-king" vs "Header sits
//      directly on the jacks" — only RO coverage and bearing height asserted;
//    - jack plies per side: "our 36\" RO uses double jacks (already in the
//      generator)" while the generator emits one jack per side — ambiguous
//      whether "double" means two plies or one each side; asserted only that
//      each side has a jack whose face is the RO edge;
//    - jack height "~42\"" (approximate, from an overlapping master);
//    - master header "doubled 2x12" (master only; modules author their own);
//    - OSB 7/16 thickness (not carried by the member list);
//    - 48" width for the 8'/9' double, sliding and garage panels (the
//      "standard" row covers 4' modules).
// ---------------------------------------------------------------------------
const PT = 1.5;
// House walls (mod.frame) follow the Seed Eco-Home 4 model, not this document:
// tests/house_walls.mjs compares them with it piece by piece.
for (const mod of ALL_MODULES.filter(m => m.aperture && !m.interior && !m.frame)) {
  const id = mod.id;
  const a = mod.aperture;
  const members = membersOf(mod);
  const W = inch(mod.width_mm), H = inch(mod.height_mm);
  const isWin = a.type === 'window' && a.sill_in > 0;
  const roX0 = (W - a.ro_w_in) / 2, roX1 = roX0 + a.ro_w_in;
  const roTop = a.sill_in + a.ro_h_in;
  const of = role => members.filter(m => m.role === role).sort(byPos);

  // Verified hard numbers
  if (W <= 48 + TOL) check(near(W, 48), `${id}: module width ${fmt(W)}, reference 48 [${S_HARD}, Module width (standard)]`);
  for (const m of members.filter(m => m.role !== 'sheathing' && m.role !== 'header')) {
    check(m.nominal === '2x6', `${id} ${m.role} at x=${fmt(m.x)}: nominal ${m.nominal}, reference 2x6 [${S_HARD}, Exterior stud lumber]`);
  }
  check(members.some(m => m.role === 'sheathing'), `${id}: exterior carries OSB sheathing [${S_HARD}, Exterior stud lumber]`);

  // Plates: double top plate (pinned exceptions), single bottom plate.
  const tops = of('top_plate');
  if (PINNED_SINGLE_PLATE.has(id)) {
    const text = PINNED_SINGLE_PLATE.get(id);
    const meta = readFileSync(new URL(`../library/modules/${id}/meta.yaml`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
    check(meta.includes(text), `${id}: meta.yaml known_issue text for the single top plate changed [${S_EXT}, Plates]`);
    if (tops.length === 2) xpasses.push(`${id}: now has a double top plate — remove its PINNED_SINGLE_PLATE entry and known_issue [${S_EXT}, Plates]`);
    else xfails.push(`${id}: ${tops.length} top plate(s), reference "double top plate" [${S_EXT}, Plates]\n      known_issue: ${text}`);
  } else {
    check(tops.length === 2, `${id}: ${tops.length} top plates, reference "double top plate" [${S_EXT}, Plates; checklist item 4]`);
  }
  tops.forEach((p, i) => check(near(p.x, 0) && near(p.w, W) && near(p.h, PT),
    `${id}: top plate ${i + 1} spans ${fmt(p.x)}+${fmt(p.w)}x${fmt(p.h)}, reference full width x 1.5 [${S_EXT}, Plates]`));
  const stackBottom = H - tops.length * PT;
  const bottoms = of('bottom_plate');
  for (const b of bottoms) check(near(b.z, 0) && near(b.h, PT), `${id}: bottom plate z=${fmt(b.z)} h=${fmt(b.h)}, reference single 1.5 plate on the floor [${S_EXT}, Plates]`);
  if (isWin) {
    check(bottoms.length === 1 && near(bottoms[0].x, 0) && near(bottoms[0].w, W),
      `${id}: window bottom plate must be continuous (got ${bottoms.length}) [${S_PARAM}, "continuous under a window"]`);
  } else {
    check(bottoms.length === 2, `${id}: door bottom plate pieces ${bottoms.length}, reference 2 (cut out) [${S_PARAM}, "Bottom plate cut out across a door opening"]`);
    if (bottoms.length === 2) {
      check(near(bottoms[0].x + bottoms[0].w, roX0) && near(bottoms[1].x, roX1),
        `${id}: bottom-plate cut-out ${fmt(bottoms[0].x + bottoms[0].w)}→${fmt(bottoms[1].x)}, reference RO ${fmt(roX0)}→${fmt(roX1)} [${S_PARAM}]`);
    }
  }

  // King studs: full height each side.
  const kings = of('king');
  check(kings.length === 2, `${id}: ${kings.length} king studs, reference one each side [${S_EXT}, King studs]`);
  if (kings.length === 2) {
    check(near(kings[0].x, 0) && near(kings[1].x + kings[1].w, W), `${id}: kings at panel edges [${S_EXT}, King studs]`);
    for (const k of kings) {
      check(near(k.z, PT) && near(k.z + k.h, stackBottom),
        `${id}: king at x=${fmt(k.x)} runs ${fmt(k.z)}→${fmt(k.z + k.h)}, reference full height ${PT}→${fmt(stackBottom)} [${S_EXT}, King studs]`);
    }
  }

  // Jack studs: inside the kings, bottom plate → header underside.
  const jacks = of('jack');
  const leftJ = jacks.filter(j => near(j.x + j.w, roX0));
  const rightJ = jacks.filter(j => near(j.x, roX1));
  check(leftJ.length >= 1 && rightJ.length >= 1,
    `${id}: jack faces at RO edges ${fmt(roX0)}/${fmt(roX1)}: left ${leftJ.length}, right ${rightJ.length} [${S_EXT}, Jack (trimmer) studs]`);
  for (const j of jacks) {
    check(near(j.z, PT) && near(j.z + j.h, roTop),
      `${id}: jack at x=${fmt(j.x)} runs ${fmt(j.z)}→${fmt(j.z + j.h)}, reference bottom plate→header underside ${PT}→${fmt(roTop)} [${S_EXT}, Jack studs; ${S_PARAM}]`);
    if (kings.length === 2) check(j.x >= kings[0].x + kings[0].w - TOL && j.x + j.w <= kings[1].x + TOL, `${id}: jack inside the kings [${S_EXT}]`);
  }

  // Header: directly on the jacks at RO top, depth = authored header nominal.
  const headers = of('header');
  check(headers.length === 1, `${id}: ${headers.length} headers, reference 1 [${S_EXT}, Header]`);
  const hdr = headers[0];
  if (hdr) {
    const depth = inch(LUMBER_DEPTH[a.header_nominal]);
    check(hdr.nominal === a.header_nominal, `${id}: header nominal ${hdr.nominal}, authored ${a.header_nominal} [${S_PARAM}, header_lumber_nominal]`);
    check(near(hdr.z, roTop), `${id}: header underside ${fmt(hdr.z)}, reference RO top ${fmt(roTop)} [${S_PARAM}, "top of RO = bottom of header"]`);
    check(near(hdr.h, depth), `${id}: header depth ${fmt(hdr.h)}, reference ${a.header_nominal} = ${fmt(depth)} [${S_EXT}, Header]`);
    check(hdr.x <= roX0 + TOL && hdr.x + hdr.w >= roX1 - TOL, `${id}: header covers the RO [${S_EXT}, Header; checklist item 2]`);
    check(hdr.plies === a.header_plies, `${id}: header plies ${hdr.plies}, authored ${a.header_plies} [${S_PARAM}, header_plies]`);
  }

  // Cripples above header: header top → top plate, at OC spacing.
  const oc = inch(mod.stud_spacing_mm);
  for (const c of of('top_cripple')) {
    if (hdr) check(near(c.z, hdr.z + hdr.h) && near(c.z + c.h, stackBottom),
      `${id}: top cripple at x=${fmt(c.x)} runs ${fmt(c.z)}→${fmt(c.z + c.h)}, reference header top→plate ${fmt(hdr.z + hdr.h)}→${fmt(stackBottom)} [${S_EXT}, Cripples above header]`);
    check(near(c.x / oc, Math.round(c.x / oc)), `${id}: top cripple x=${fmt(c.x)} on the ${oc}" OC grid [${S_EXT}; ${S_PARAM}]`);
  }

  // Window only: sill, lower cripples, subheader, blocking. Door: none.
  const sills = of('sill');
  if (isWin) {
    check(sills.length === 1, `${id}: ${sills.length} sills, reference 1 [${S_EXT}, Sill (window only)]`);
    check(a.sill_in >= 24, `${id}: sill height ${a.sill_in}, reference >= 24 [${S_HARD}, Window sill height]`);
    check(near(a.ro_w_in, 36) && near(a.ro_h_in, 48), `${id}: RO ${a.ro_w_in}x${a.ro_h_in}, reference 36x48 in all [${S_CHECK_NEW}, Module heights]`);
    const s = sills[0];
    if (s) {
      check(near(s.z + s.h, a.sill_in), `${id}: top of sill ${fmt(s.z + s.h)}, reference sill_height ${a.sill_in} [${S_HARD}; ${S_EXT}, Sill]`);
      check(near(s.x, roX0) && near(s.w, a.ro_w_in), `${id}: sill spans RO ${fmt(s.x)}+${fmt(s.w)} [${S_EXT}, Sill]`);
    }
    const sub = of('subheader');
    check(sub.length === 1 && near(sub[0].z, PT),
      `${id}: subheader just above the sole plate (got ${sub.length}${sub[0] ? ` at z=${fmt(sub[0].z)}` : ''}) [${S_CHECK_NEW}, Subheader]`);
    const lowerZone = a.sill_in - PT - PT; // sill underside to sole-plate top
    if (lowerZone < 24) {
      check(of('sill_block').length === 0,
        `${id}: ${of('sill_block').length} blocks in a ${fmt(lowerZone)}" lower zone, reference "only the subheader appears" [${S_CHECK_NEW}, Horizontal blocking]`);
    }
    const lower = of('lower_cripple');
    check(lower.length >= 1, `${id}: lower cripples present [${S_EXT}, Lower cripples (window only)]`);
    for (const c of lower) {
      const subTop = sub[0] ? sub[0].z + sub[0].h : PT;
      check(near(c.z, subTop) && s && near(c.z + c.h, s.z),
        `${id}: lower cripple at x=${fmt(c.x)} runs ${fmt(c.z)}→${fmt(c.z + c.h)}, reference subheader→sill [${S_EXT}, Lower cripples; ${S_CHECK_NEW}]`);
      check(near(c.x / oc, Math.round(c.x / oc)), `${id}: lower cripple x=${fmt(c.x)} on the ${oc}" OC grid [${S_PARAM}]`);
    }
  } else {
    for (const role of ['sill', 'lower_cripple', 'subheader', 'sill_block']) {
      check(of(role).length === 0, `${id}: door has ${of(role).length} ${role}, reference "Door has no sill" [${S_EXT}, Sill (window only)]`);
    }
  }

  // Opening centred in the panel.
  if (kings.length === 2 && hdr) check(near(roX0, W - roX1), `${id}: opening centred [${S_PARAM}]`);
}

for (const key of EXPECTED_DEVIATIONS.keys()) {
  if (!usedDeviations.has(key)) xpasses.push(`EXPECTED_DEVIATIONS entry never evaluated: ${key} (member missing or renamed?)`);
}

for (const x of xfails) console.log(`  XFAIL ${x}`);
for (const f of failures) console.error(`  FAIL ${f}`);
for (const x of xpasses) console.error(`  XPASS ${x}`);
console.log(`\n${passed} passed, ${failures.length} failed, ${xfails.length} expected deviations, ${xpasses.length} unexpected passes`);
process.exit(failures.length || xpasses.length ? 1 : 0);
