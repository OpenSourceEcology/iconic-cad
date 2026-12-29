// =====================================================
// ROOF & FLOOR — PURE parametric L2 floor-joist deck (with automatic stair
// cutout) and SEH tapered/shed roof framing generator + material estimate.
// Conceptual/estimating framing — not engineered trusses or structural calcs.
// =====================================================
import { IN_TO_MM } from './constants.js';
import { getFixtureBBox } from './fixtures.js';

const JOIST_THICK_MM = 1.5 * IN_TO_MM;   // 1.5"
const JOIST_2X12_MM  = 11.25 * IN_TO_MM; // 2x12 depth
const RAFTER_2X10_MM = 9.25 * IN_TO_MM;  // 2x10 depth
const SUBFLOOR_MM    = 0.75 * IN_TO_MM;  // 3/4" T&G OSB
const ROOF_OSB_MM    = 0.5 * IN_TO_MM;   // 1/2" roof sheathing
const JOIST_OC_MM    = 16 * IN_TO_MM;    // 16" OC floor joists
const RAFTER_OC_MM   = 24 * IN_TO_MM;    // 24" OC roof rafters
const EAVE_MM        = 12 * IN_TO_MM;    // 12" conceptual eave overhang

// Extract bounding box of any stair fixture on L1 (for floor-joist cutout).
function stairCutouts(entities) {
  const out = [];
  for (const e of entities) {
    if (e.kind !== 'fixture' || e.fixtureType !== 'stairs') continue;
    if ((e.level || 'L1') !== 'L1') continue;
    const bb = getFixtureBBox(e.mod, e.dir);
    out.push({ x0: e.x_mm, y0: e.y_mm, x1: e.x_mm + bb.w, y1: e.y_mm + bb.h });
  }
  return out;
}

// Compute exact trimmed bounds from region.rects (avoids the 3" cell over-mark in bbox_mm).
function trimmedBounds(region) {
  if (!region || !region.isEnclosed || !region.rects || !region.rects.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of region.rects) {
    minX = Math.min(minX, r.x_mm);
    minY = Math.min(minY, r.y_mm);
    maxX = Math.max(maxX, r.x_mm + r.w_mm);
    maxY = Math.max(maxY, r.y_mm + r.h_mm);
  }
  return { minX, minY, maxX, maxY };
}

// Generate 2x12 rim joists + 16" OC joists across the L1 enclosed bounding box,
// trimming joists around any placed stair cutout. Returns box descriptors in
// world plan mm (z measured relative to deckBaseZ).
export function generateFloorJoists(region, entities, deckBaseZ) {
  const b = trimmedBounds(region);
  if (!b) return { joists: [], subfloor: null };
  const { minX, minY, maxX, maxY } = b;
  const W = maxX - minX, D = maxY - minY;
  if (W < 600 || D < 600) return { joists: [], subfloor: null };

  const cutouts = stairCutouts(entities);
  const joists = [];
  const zCenter = deckBaseZ - JOIST_2X12_MM / 2;

  // Rim joists (north & south along X)
  joists.push({ role: 'rim', dx: W, dy: JOIST_THICK_MM, dz: JOIST_2X12_MM, cx: minX + W / 2, cy: minY + JOIST_THICK_MM / 2, cz: zCenter });
  joists.push({ role: 'rim', dx: W, dy: JOIST_THICK_MM, dz: JOIST_2X12_MM, cx: minX + W / 2, cy: maxY - JOIST_THICK_MM / 2, cz: zCenter });

  // Interior joists spanning Y, spaced 16" OC along X, always closing the East end.
  const innerD = Math.max(100, D - 2 * JOIST_THICK_MM);
  const xStart = minX + JOIST_THICK_MM / 2;
  const xEnd = maxX - JOIST_THICK_MM / 2;
  const xs = [];
  for (let x = xStart; x < xEnd - 1; x += JOIST_OC_MM) xs.push(x);
  xs.push(xEnd);

  const yStart = minY + JOIST_THICK_MM;
  const yEnd = maxY - JOIST_THICK_MM;
  for (const cx of xs) {
    const hits = cutouts
      .filter(c => cx >= c.x0 - JOIST_THICK_MM && cx <= c.x1 + JOIST_THICK_MM)
      .sort((a, b) => a.y0 - b.y0);
    if (!hits.length) {
      joists.push({ role: 'joist', dx: JOIST_THICK_MM, dy: innerD, dz: JOIST_2X12_MM, cx, cy: minY + D / 2, cz: zCenter });
    } else {
      let curY = yStart;
      for (const h of hits) {
        if (h.y0 > curY + 100) {
          const len = h.y0 - curY;
          joists.push({ role: 'joist', dx: JOIST_THICK_MM, dy: len, dz: JOIST_2X12_MM, cx, cy: curY + len / 2, cz: zCenter });
        }
        curY = Math.max(curY, h.y1);
      }
      if (yEnd > curY + 100) {
        const len = yEnd - curY;
        joists.push({ role: 'joist', dx: JOIST_THICK_MM, dy: len, dz: JOIST_2X12_MM, cx, cy: curY + len / 2, cz: zCenter });
      }
    }
  }

  return {
    joists,
    subfloor: { dx: W, dy: D, dz: SUBFLOOR_MM, cx: minX + W / 2, cy: minY + D / 2, cz: deckBaseZ + SUBFLOOR_MM / 2 },
  };
}

// Generate 2x10 roof rafters @ 24" OC + sheathing cap over the top enclosed story.
export function roofOptions(roof) {
  const style = ['flat','gable','shed'].includes(roof?.style) ? roof.style : 'shed';
  const pitch = Number.isFinite(roof?.pitch) ? Math.max(0, Math.min(12, roof.pitch)) : 3;
  return { style, pitch: style === 'flat' ? 0 : pitch };
}

export function generateRoofFraming(topRegion, topZ, options) {
  const b = trimmedBounds(topRegion);
  if (!b) return { rafters: [], decks: [], deck: null };
  const {style, pitch} = roofOptions(options);
  const { minX, minY, maxX, maxY } = b;
  const width = maxX - minX + 2 * EAVE_MM;
  const depth = maxY - minY + 2 * EAVE_MM;
  const count = style === 'gable' ? 2 : 1;
  const run = depth / count, rise = run * pitch / 12;
  const length = Math.hypot(run, rise);
  const x0 = minX - EAVE_MM, y0 = minY - EAVE_MM;
  const rafters = [], decks = [];
  const base = topZ + RAFTER_2X10_MM / 2;
  const cx = (minX + maxX) / 2;
  for (let side = 0; side < 2; side++) {
    rafters.push({role:'fascia', dx:width, dy:JOIST_THICK_MM, dz:RAFTER_2X10_MM,
      cx, cy:y0 + (side ? depth - JOIST_THICK_MM/2 : JOIST_THICK_MM/2),
      cz:base + (!side && style === 'shed' ? rise : 0), angle:0});
  }
  for (let i = 0; i < count; i++) {
    const angle = Math.atan(pitch / 12) * (count === 2 && i === 0 ? -1 : 1);
    const cy = y0 + run * (i + 0.5), cz = base + rise / 2;
    const last = width - JOIST_THICK_MM;
    for (let step = 0; step <= Math.ceil(last / RAFTER_OC_MM); step++) {
      rafters.push({role:'rafter', dx:JOIST_THICK_MM, dy:length, dz:RAFTER_2X10_MM,
        cx:x0 + JOIST_THICK_MM/2 + Math.min(step * RAFTER_OC_MM,last), cy, cz, angle});
    }
    decks.push({dx:width, dy:length, dz:ROOF_OSB_MM, cx, cy,
      cz:cz + (RAFTER_2X10_MM + ROOF_OSB_MM) / (2*Math.cos(angle)), angle});
  }
  return {rafters, decks, deck:decks[0], rise, run, bounds:b};
}

// Material count estimate for conceptual floor joists (if 2-story) + roof rafters & sheathing.
export function floorRoofEstimate(l1Region, topRegion, stories = 1, options) {
  if (!l1Region || !l1Region.isEnclosed) return null;
  const sheetAreaMM2 = (4 * 12 * IN_TO_MM) * (8 * 12 * IN_TO_MM); // 4x8 sheet
  const roof = generateRoofFraming(topRegion || l1Region, 0, options);
  const roofArea = roof.decks.reduce((n,d) => n + d.dx*d.dy, 0);
  const roofSheets = Math.ceil(roofArea / sheetAreaMM2);
  const rafterCount = roof.rafters.length;

  let joistCount = 0;
  let subfloorSheets = 0;
  if (stories === 2) {
    const floor = generateFloorJoists(l1Region, [], 0);
    joistCount = floor.joists.length;
    subfloorSheets = floor.subfloor ? Math.ceil((floor.subfloor.dx * floor.subfloor.dy) / sheetAreaMM2) : 0;
  }

  return {
    joistCount,
    subfloorSheets,
    rafterCount,
    roofSheets,
  };
}
