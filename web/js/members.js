// =====================================================
// MEMBERS — the framing "member list", the atom of the system.
//
// enumerateMembers(mod) is the source of truth for a wall panel's framing in the
// WEB outputs: the 3D view (render3d.js), the BOM/cut list (bom.js), the fab
// drawing (render_fab.js), and the build summary (render_summary.js). It is a
// pure, deterministic, dependency-light function: imports constants only — no
// DOM, no three.js.
//
// NOTE — the browser itself does NOT build geometry from this list at runtime.
// fcstd.js translates PRE-BAKED BREP assets (web/assets/lib/<module>__<dir>.brp)
// and imports enumerateMembers() only for panel HEIGHT. But those BREPs are no
// longer an independent implementation of the framing math: since the
// single-enumerator refactor (design_decisions.md Decision 6), THIS function's
// output is exported by `node scripts/export_members.mjs` to the committed
// web/assets/lib/members.json, which seh_lib/wall_builder.py (used by both
// generate_wall_library.py and every library/modules/<id>/compiler.py) reads to
// build the framing-lumber solids that scripts/bake_geometry.py then bakes into
// those BREPs. So this IS the source for framing lumber end-to-end; the one
// exception is OSB sheathing, which the Python side still generates separately
// (see the NOTE at the top of seh_lib/wall_builder.py — CAD-AUD-005, not
// resolved by this refactor). `build_lib.py --verify --no-thumbs`, enforced in
// CI (see CAD-AUD-009), keeps members.json and the baked BREPs in sync with
// this function.
//
// render3d.js consumes this list directly, so framing-policy changes belong
// here and flow to preview, BOM, fab output, and the exported Python input.
//
// Member = {
//   role:     'bottom_plate'|'top_plate'|'stud'|'king'|'jack'|'header'|
//             'top_cripple'|'lower_cripple'|'sill'|'subheader'|'sill_block'|'sheathing'|
//             house walls: 'opening_plate'|'short_stud'|'upper_plate'|'upper_stud'|'flat_stud'|'block',
//   nominal:  '2x4'|'2x6'|'2x8'|'2x12'|'OSB',
//   x_mm, z_mm, w_mm, h_mm,   // panel-local interior-face elevation:
//                             //   x_mm = distance from panel's left edge (across width)
//                             //   z_mm = distance from the floor (vertical)
//                             //   w_mm = horizontal extent, h_mm = vertical extent
//   length_mm,                // the cut length: long axis of the piece
//   plies,                    // 1 by default; header carries its spec header_plies
//   y_mm, d_mm,               // only when the piece is not the full depth of the wall:
//                             //   y_mm = distance in from the outside face, d_mm = depth
//   ply_y_mm,                 // house-wall headers: where each 1.5 in board stands in the wall
// }
//
// dir is NOT a parameter: the member list is the panel "as built flat".
// Orientation (which way it faces, which side the OSB is on) is a consumer
// concern handled by render3d when it maps members into the 3D scene.
// =====================================================
import { IN_TO_MM, STUD_THICK, STUD_DEPTH, OSB_THICK, LUMBER_DEPTH } from './constants.js';

function member(role, nominal, x_mm, z_mm, w_mm, h_mm, plies = 1) {
  return {
    role, nominal, x_mm, z_mm, w_mm, h_mm,
    length_mm: Math.max(w_mm, h_mm), // long axis: h for studs, w for plates
    plies,
  };
}

// [y, depth] of each board of a member, in from the outside face. Most pieces
// fill the wall depth D.
export function memberDepths(m, D) {
  if (m.ply_y_mm) return m.ply_y_mm.map(y => [y, STUD_THICK]);
  return [m.d_mm === undefined ? [0, D] : [m.y_mm, m.d_mm]];
}

export function enumerateMembers(mod) {
  if (mod.frame) return enumerateHouseWall(mod);
  return mod.aperture ? enumerateAperture(mod) : enumerateWall(mod);
}

function framingPolicy(mod) {
  const height_mm = Number(mod.height_mm);
  const stud_spacing_mm = Number(mod.stud_spacing_mm);
  const top_plate_count = Number(mod.top_plate_count);
  if (!(height_mm > 0)) throw new Error(`${mod.id}: invalid height_mm`);
  if (!(stud_spacing_mm > 0)) throw new Error(`${mod.id}: invalid stud_spacing_mm`);
  if (!Number.isInteger(top_plate_count) || top_plate_count < 1) {
    throw new Error(`${mod.id}: invalid top_plate_count`);
  }
  return { height_mm, stud_spacing_mm, top_plate_count };
}

function emitTopPlates(out, nominal, width, height, plateThickness, count) {
  const stackBottom = height - count * plateThickness;
  for (let i = 0; i < count; i++) {
    out.push(member('top_plate', nominal, 0, stackBottom + i * plateThickness, width, plateThickness));
  }
  return stackBottom;
}

// ---- Plain wall (ported from render3d.buildWall3D) ------------------------
function enumerateWall(mod) {
  const isInt = mod.interior;
  const out = [];

  const W = mod.width_mm;
  const { height_mm: H, stud_spacing_mm: oc, top_plate_count: topPlateCount } = framingPolicy(mod);
  const O = isInt ? 0 : OSB_THICK;
  const PT = STUD_THICK;
  const ST = STUD_THICK;
  const studNom = isInt ? '2x4' : '2x6';

  const studPos = [0];
  let cur = oc;
  while (cur + ST <= W - ST) { studPos.push(cur); cur += oc; }
  studPos.push(W - ST);

  out.push(member('bottom_plate', studNom, 0, 0, W, PT));
  const zStudTop = emitTopPlates(out, studNom, W, H, PT, topPlateCount);
  const studH = zStudTop - PT;
  for (const sx of studPos) out.push(member('stud', studNom, sx, PT, ST, studH));
  if (O > 0) out.push(member('sheathing', 'OSB', 0, 0, W, H));

  return out;
}

// ---- Window/door aperture (ported from render3d.buildAperture3D) ----------
function enumerateAperture(mod) {
  const isInt = mod.interior;
  const a = mod.aperture;
  const out = [];

  const W = mod.width_mm;
  const { height_mm: H, stud_spacing_mm: oc, top_plate_count: topPlateCount } = framingPolicy(mod);
  const O = isInt ? 0 : OSB_THICK;
  const PT = STUD_THICK, ST = STUD_THICK;
  const studNom = isInt ? '2x4' : '2x6';
  const hdrNom = a.header_nominal;

  const roW = a.ro_w_in * IN_TO_MM;
  const roX0 = (W - roW) / 2, roX1 = roX0 + roW;
  const roZ0 = a.sill_in * IN_TO_MM;
  const roZ1 = roZ0 + a.ro_h_in * IN_TO_MM;
  const isWin = a.type === 'window' && roZ0 > 0;
  const hdrDep = LUMBER_DEPTH[a.header_nominal] || 7.25 * IN_TO_MM;
  const zStudTop = H - topPlateCount * PT, zStudBot = PT;

  const cripX = [];
  let g = oc;
  while (g + ST < roX1) { if (g > roX0) cripX.push(g); g += oc; }
  if (!cripX.length) cripX.push((roX0 + roX1) / 2 - ST / 2);

  // helper: emit a member only if it has positive extent (mirrors render3d's guard)
  function emit(role, nominal, runStart, runLen, z0, zLen, plies = 1) {
    if (runLen <= 0 || zLen <= 0) return;
    out.push(member(role, nominal, runStart, z0, runLen, zLen, plies));
  }

  // Bottom plate: continuous under a window, cut out across a door opening.
  if (isWin) emit('bottom_plate', studNom, 0, W, 0, PT);
  else { emit('bottom_plate', studNom, 0, roX0, 0, PT); emit('bottom_plate', studNom, roX1, W - roX1, 0, PT); }
  emitTopPlates(out, studNom, W, H, PT, topPlateCount);

  // King studs (full height each side).
  emit('king', studNom, 0, ST, zStudBot, zStudTop - zStudBot);
  emit('king', studNom, W - ST, ST, zStudBot, zStudTop - zStudBot);

  // Interior (non-bearing) door, measured in docs/aperture_framing_reference.md
  // "Interior 2x4 door": no jack studs — full-height inner studs frame the
  // opening and a single flat 2x4 header (1.5" vertical) is nailed between
  // them at the RO top (CAD-AUD-010). Exterior apertures keep jacks under a
  // header of full nominal depth that spans jack to jack.
  let zAbove;
  if (isInt) {
    emit('stud', studNom, roX0 - ST, ST, zStudBot, zStudTop - zStudBot);
    emit('stud', studNom, roX1, ST, zStudBot, zStudTop - zStudBot);
    emit('header', hdrNom, roX0, roW, roZ1, PT, a.header_plies || 1);
    zAbove = roZ1 + PT;
  } else {
    emit('jack', studNom, roX0 - ST, ST, zStudBot, roZ1 - zStudBot);
    emit('jack', studNom, roX1, ST, zStudBot, roZ1 - zStudBot);
    // NOTE: render3d draws the header as ONE solid box of full nominal depth, not
    // header_plies separate plies. Keep it one member; carry plies as metadata so a
    // later cut list / fab label can expand it. Faithful port — do not split here.
    emit('header', hdrNom, roX0 - ST, roW + 2 * ST, roZ1, hdrDep, a.header_plies || 1);
    zAbove = roZ1 + hdrDep;
  }
  // A gap thinner than a stud gets no cripples (Marcin Jakubowski, December 2026:
  // the 1/4 in pieces over the 8 ft double door are dropped).
  if (zStudTop - zAbove >= ST) for (const cx of cripX) emit('top_cripple', studNom, cx, ST, zAbove, zStudTop - zAbove);

  if (isWin) {
    const zSillBot = roZ0 - PT;
    emit('sill', studNom, roX0, roW, zSillBot, PT);
    const lowerZoneH = zSillBot - zStudBot;
    const hasSubheader = lowerZoneH > PT + 1;
    if (hasSubheader) {
      emit('subheader', studNom, roX0, roW, zStudBot, PT);
    }
    const zCripBot = zStudBot + (hasSubheader ? PT : 0);
    for (const cx of cripX) emit('lower_cripple', studNom, cx, ST, zCripBot, zSillBot - zCripBot);
    if (hasSubheader) {
      const blockSpacing = 24 * IN_TO_MM;
      for (let zb = zCripBot + blockSpacing; zb + PT < zSillBot - 1; zb += blockSpacing) {
        emit('sill_block', studNom, roX0, roW, zb, PT);
      }
    }
  }

  // OSB sheathing (exterior only) — full-panel layout, split around the opening,
  // matching render3d so the 3D OSB and the fab-drawing OSB come from one source.
  if (O > 0) {
    emit('sheathing', 'OSB', 0, roX0, 0, H);
    emit('sheathing', 'OSB', roX1, W - roX1, 0, H);
    emit('sheathing', 'OSB', roX0, roW, roZ1, H - roZ1);
    if (roZ0 > 0) emit('sheathing', 'OSB', roX0, roW, 0, roZ0);
  }

  return out;
}

// ---- House walls: the double door and garage walls of the Seed Eco-Home 4 ---
// Here the header sits at the top of the frame, between the king studs, and the
// opening is topped by a flat board or by the header itself. Dimensions are in
// inches from the house model; tests/house_walls.mjs compares every piece with it.
// Two header boards together at the outside face and one flush with the inside.
const HEADER_BOARDS = [0, 1.5, 4];

function enumerateHouseWall(mod) {
  const out = [];
  const T = 1.5, W = mod.width_mm / IN_TO_MM, H = mod.height_mm / IN_TO_MM, a = mod.aperture;
  const left = (W - a.ro_w_in) / 2, right = left + a.ro_w_in;
  const add = (role, nominal, x, z, w, h, extra = {}) => {
    const { plies = 1, y, d, boards } = extra;
    const m = member(role, nominal, x * IN_TO_MM, z * IN_TO_MM, w * IN_TO_MM, h * IN_TO_MM, plies);
    if (d !== undefined) Object.assign(m, { y_mm: y * IN_TO_MM, d_mm: d * IN_TO_MM });
    if (role === 'block') m.length_mm = m.w_mm; // a short block can be taller than it is long
    if (boards) m.ply_y_mm = boards.map(v => v * IN_TO_MM);
    out.push(m);
  };
  if (mod.frame === 'seh4_double_door') doubleDoor(); else garageWall();

  for (const [x, z, w, h] of [[0, 0, left, H], [right, 0, W - right, H], [left, a.ro_h_in, a.ro_w_in, H - a.ro_h_in]]) add('sheathing', 'OSB', x, z, w, h);
  return out;

  function doubleDoor() {
    const top = H - T, header = top - 11.25, under = header - T;
    for (const x of [0, right]) add('bottom_plate', '2x6', x, 0, left, T);
    add('top_plate', '2x6', 0, top, W, T);
    for (const x of [0, W - T]) add('king', '2x6', x, T, T, top - T);
    for (const x of [left - 2 * T, left - T, right, right + T]) add('jack', '2x6', x, T, T, under - T);
    add('header', '2x12', T, header, W - 2 * T, 11.25, { plies: a.header_plies, boards: HEADER_BOARDS });
    add('upper_plate', '2x6', T, under, W - 2 * T, T);
    add('opening_plate', '2x6', left, a.ro_h_in, a.ro_w_in, T);
    for (let x = 15.25; x + T < right; x += 16) add('short_stud', '2x6', x, a.ro_h_in + T, T, under - a.ro_h_in - T);
    for (const x of [T, right + 2 * T]) add('block', '2x4', x, 9.75, left - 3 * T, 3.5, { y: 4, d: T });
  }

  function garageWall() {
    const header = a.ro_h_in, base = header + 11.25, top = H - T, end = W - T;
    // Up to the top of the header.
    for (const x of [T, right]) {
      add('bottom_plate', '2x6', x, 0, left - T, T);
      add('upper_plate', '2x6', x, header - T, left - T, T);
    }
    for (const x of [0, end]) add('king', '2x6', x, 0, T, base);
    const hangers = [left - 3 * T, left - 2 * T, left - T, right, right + T, right + 2 * T];
    for (const x of [T, ...hangers, W - 8, W - 3]) add('jack', '2x6', x, T, T, header - 2 * T);
    add('flat_stud', '2x4', W - 6.5, T, 3.5, header - 2 * T, { y: 4, d: T });
    add('header', '2x12', T, header, W - 2 * T, 11.25, { plies: a.header_plies, boards: HEADER_BOARDS });
    // Five 4 ft frames on top of the header, with three studs over each side of the door.
    const corner = W - 8.5, fixed = [...hangers, corner], studs = [...fixed];
    for (let g = 0; g < W; g += 48) {
      add('upper_plate', '2x6', g, base, 48, T);
      add('top_plate', '2x6', g, top, 48, T);
      for (const x of [g, g + 15.25, g + 31.25, g + 46.5]) if (fixed.every(s => Math.abs(x - s) >= T)) studs.push(x);
    }
    studs.sort((p, q) => p - q);
    for (const x of studs) add('upper_stud', '2x6', x, base + T, T, top - base - T);
    add('flat_stud', '2x6', W - 7, base + T, 5.5, top - base - T, { y: 4, d: T });
    // One flat 2x8 block, flush with the inside face, in every space between studs wider than 2 in.
    const faces = [...studs.map(x => [x, x + T]), [W - 7, W - 1.5]].sort((p, q) => p[0] - q[0]);
    for (let i = 1; i < faces.length; i++) {
      const gap = faces[i][0] - faces[i - 1][1];
      if (gap > 2 + 1e-6) add('block', '2x8', faces[i - 1][1], 110, gap, 7.25, { y: 4, d: T });
    }
  }
}
