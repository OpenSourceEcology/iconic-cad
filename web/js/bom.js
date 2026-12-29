// =====================================================
// BOM ESTIMATOR — runs on model change only (not per mousemove).
//
// Model: the BOM is the SUM of generic line items {material_key, qty, unit},
// contributed by one source per trade layer, priced against a flat material
// catalog (pricing.json lumber + hardware). Today there is exactly one source:
// structural framing (via lineItemsForEntity -> enumerateMembers). A future
// trade (electrical, foundation, roofing…) is just another source emitting the
// same shape into the same aggregator. The aggregator below is therefore
// generic: it sums by material_key and never references roles/nominals/studs.
// =====================================================
import { doc, ui } from './state.js';
import { enumerateMembers } from './members.js';
import { IN_TO_MM } from './constants.js';
import { computeRegion } from './region.js';
import { getModuleBBox } from './geometry.js';
import { inFrac, ownerInitials, ownerColor, esc } from './designs.js';
import { isManifestSystemActive, manifestSystemNames } from './systems.js';
import { footprintDimensions, totalLivingSqFt, fmtFtIn } from './spatial.js';
import { floorRoofEstimate } from './roof_floor.js';
import { analyzeDesign, solarEstimate } from './advisor.js';

let pricingData = null;

export async function loadPricing() {
  const resp = await fetch('pricing.json');
  pricingData = await resp.json();
}

// Member roles that are cut from stud stock vs plate stock (display + stocking).
const STUD_ROLES = new Set(['stud', 'king', 'jack', 'top_cripple', 'lower_cripple', 'short_stud', 'upper_stud', 'flat_stud']);
const PLATE_ROLES = new Set(['bottom_plate', 'top_plate', 'sill', 'subheader', 'sill_block', 'opening_plate', 'upper_plate']);

// Stock board lengths (ft) carried per nominal, ascending. Stud and header
// stock is bought in the smallest board that covers the cut length.
const STOCK_LENGTHS = {
  '2x4': [8, 10], '2x6': [8, 10, 12],
  '2x8': [10, 12, 16], '2x10': [10, 12, 16], '2x12': [10, 12, 16, 20],
};

// Pick the smallest stock board (by nominal) that covers a cut of lengthIn.
// Falls back to the longest carried length if nothing covers it.
export function pickStock(nominal, lengthIn) {
  const lenFt = lengthIn / 12;
  const opts = STOCK_LENGTHS[nominal] || [8];
  const ft = opts.find(o => o + 1e-6 >= lenFt) ?? opts[opts.length - 1];
  return `${nominal}_${ft}ft`;
}

// Saw kerf (in) charged between two cuts taken from the same board.
const KERF_IN = 0.125;

// Pack plate cuts (in) into stock boards of one nominal: first-fit decreasing,
// opening the smallest board that covers each cut that fits no open board.
// Returns {stock_key: qty}. A cut longer than every stocked board throws
// rather than silently buying the longest board (SOL-11).
export function packCuts(nominal, cutsIn) {
  const opts = STOCK_LENGTHS[nominal] || [8];
  const boards = []; // { ft, left }
  for (const cut of [...cutsIn].sort((a, b) => b - a)) {
    const open = boards.find(b => b.left + 1e-6 >= cut + KERF_IN);
    if (open) { open.left -= cut + KERF_IN; continue; }
    const ft = opts.find(o => o * 12 + 1e-6 >= cut);
    if (ft === undefined) throw new Error(`${cut}" ${nominal} cut exceeds longest stock (${opts[opts.length - 1]} ft)`);
    boards.push({ ft, left: ft * 12 - cut });
  }
  const out = {};
  for (const b of boards) { const k = `${nominal}_${b.ft}ft`; out[k] = (out[k] || 0) + 1; }
  return out;
}

// Map one framing member to its catalog stock key. Plates, like studs, are
// bought by their own cut length (SOL-11: a 12" door stub was charged as the
// panel-width 12 ft board). plateLenFt is kept for call compatibility only.
export function stockKeyFor(m, is2x4, plateLenFt) { // eslint-disable-line no-unused-vars
  if (PLATE_ROLES.has(m.role)) return pickStock(is2x4 ? '2x4' : '2x6', m.length_mm / IN_TO_MM);
  // Headers: buy 2x8/2x10/2x12 stock by actual span (was returning a bare nominal
  // key that the catalog lacked, pricing every header at $0).
  if (m.role === 'header' || m.role === 'flat_stud') return pickStock(m.nominal, m.length_mm / IN_TO_MM);
  // Stud-like: select by actual cut length, not a flat 8ft (a 117" king stud is
  // 9.75ft and must buy 10ft stock, not be miscounted as an 8ft 2x6).
  return pickStock(is2x4 ? '2x4' : '2x6', m.length_mm / IN_TO_MM);
}

// The ONE adapter that knows about "members". Everything downstream is generic.
// For a structural framing entity it expands the member list into stock line
// items; other (future) layers return their own items or nothing.
export function lineItemsForEntity(entity, prices = pricingData) {
  const items = [];
  if (entity.kind !== 'wall' && entity.kind !== 'iwall') return items; // ignore non-framing layers
  const mod = entity.mod;
  const is2x4 = !!mod.interior;
  const s = prices?.module_specs?.[mod.id];
  const plateCuts = [], blockCuts = {};

  for (const m of enumerateMembers(mod)) {
    if (m.role === 'sheathing') continue; // OSB sourced as sheets via the shim below
    if (PLATE_ROLES.has(m.role)) { // packed below so short plate cuts share a board
      for (let i = 0; i < (m.plies || 1); i++) plateCuts.push(m.length_mm / IN_TO_MM);
      continue;
    }
    if (m.role === 'block') { (blockCuts[m.nominal] ||= []).push(m.length_mm / IN_TO_MM); continue; }
    items.push({ material_key: stockKeyFor(m, is2x4), qty: m.plies || 1, unit: 'each' });
  }
  for (const [key, qty] of Object.entries(packCuts(is2x4 ? '2x4' : '2x6', plateCuts))) {
    items.push({ material_key: key, qty, unit: 'each' });
  }

  for (const [nominal, cuts] of Object.entries(blockCuts)) {
    for (const [key, qty] of Object.entries(packCuts(nominal, cuts))) items.push({ material_key: key, qty, unit: 'each' });
  }

  // Framing-specific shim: quantities the enumerator does not model yet (OSB
  // sheets, nails, screws). These become derived once their enumerators exist.
  if (s) {
    if (s.osb_sheets) items.push({ material_key: 'osb_7_16_4x8', qty: s.osb_sheets, unit: 'sheet' });
    const nails = (s.nails_edge || 0) + (s.nails_center || 0);
    if (nails) items.push({ material_key: 'nail_16d_sinker', qty: nails, unit: 'each' });
    if (s.corner_screws) items.push({ material_key: 'screw_3in', qty: s.corner_screws, unit: 'each' });
  }
  return items;
}

// Framing-aware DISPLAY breakdown (studs vs plates per nominal). Only the cost
// aggregator must stay generic; the rendered rows may name framing concepts.
export function framingBreakdown(placed) {
  const b = { studs2x6: 0, plates2x6: 0, studs2x4: 0, plates2x4: 0 };
  for (const p of placed) {
    if (p.kind !== 'wall' && p.kind !== 'iwall') continue;
    for (const m of enumerateMembers(p.mod)) {
      if (m.nominal !== '2x6' && m.nominal !== '2x4') continue;
      const is2x4 = m.nominal === '2x4';
      if (STUD_ROLES.has(m.role)) b[is2x4 ? 'studs2x4' : 'studs2x6']++;
      else if (PLATE_ROLES.has(m.role)) b[is2x4 ? 'plates2x4' : 'plates2x6']++;
    }
  }
  return b;
}

// Generic aggregate: sum every source's line items by material_key. This is THE
// summation — the build-summary cut/pick sheet (render_summary.js) re-renders
// this, it does not re-sum. Pure over the entity list.
export function aggregateLineItems(entities, prices = pricingData) {
  const agg = {};
  for (const e of entities) {
    for (const li of lineItemsForEntity(e,prices)) agg[li.material_key] = (agg[li.material_key] || 0) + li.qty;
  }
  return agg;
}

// Flat priced catalog (lumber + hardware + foundation), or {} before pricing loads.
export function getCatalog() {
  return pricingData ? { ...pricingData.lumber, ...pricingData.hardware, ...pricingData.foundation } : {};
}

// Friendly part name per member role (cut-list display only; summation stays generic).
const PART_LABEL = {
  stud: 'Stud', king: 'King stud', jack: 'Jack stud',
  top_cripple: 'Cripple', lower_cripple: 'Cripple',
  bottom_plate: 'Plate', top_plate: 'Plate',
  sill: 'Sill', subheader: 'Subheader', sill_block: 'Sill block',
  short_stud: 'Short stud', upper_stud: 'Upper stud', flat_stud: 'Flat corner stud', block: 'Flat block',
  opening_plate: 'Board over opening', upper_plate: 'Plate',
  header: 'Header', sheathing: 'OSB sheathing',
};
// Upright pieces are cut to their height. member.length_mm is the longer side,
// which is the 1½″ thickness when a cripple is shorter than that.
const UPRIGHT = new Set(['stud', 'king', 'jack', 'top_cripple', 'lower_cripple', 'short_stud', 'upper_stud', 'flat_stud']);
const inRound = mm => Math.round(mm / IN_TO_MM);

// Framing cut list grouped by {part, nominal, length}. Framing-aware DISPLAY
// (like framingBreakdown), built from the one member enumerator — not a second
// BOM. Returns rows {part, nominal, lengthLabel, qty} sorted part then longest.
export function cutListGrouped(entities) {
  const map = new Map();
  for (const e of entities) {
    if (e.kind !== 'wall' && e.kind !== 'iwall') continue;
    for (const m of enumerateMembers(e.mod)) {
      const part = PART_LABEL[m.role] || m.role;
      let lengthLabel, sortLen;
      if (m.role === 'sheathing') { lengthLabel = `${inRound(m.w_mm)}×${inRound(m.h_mm)}″`; sortLen = 1e9; }
      // Cut length via the shared fractional formatter (nearest 1/8") — never
      // whole-inch rounding (an 81.5" jack must print 81½", not 82). Group by the
      // normalized fractional label so equal cut lengths stack into one row.
      else { const Lin = (UPRIGHT.has(m.role) ? m.h_mm : m.length_mm) / IN_TO_MM; lengthLabel = `${inFrac(Lin)}″`; sortLen = Lin; }
      const key = `${part}|${m.nominal}|${lengthLabel}`;
      const cur = map.get(key) || { part, nominal: m.nominal, lengthLabel, qty: 0, sortLen };
      cur.qty += (m.plies || 1);
      map.set(key, cur);
    }
  }
  return [...map.values()].sort((a, b) => a.part.localeCompare(b.part) || b.sortLen - a.sortLen);
}

// Foundation estimate — DERIVED from the foundation entity's params + the L1
// silhouette (same source the 3D geometry uses). Concrete = slab (silhouette
// area × thickness) + grade beam (perimeter × beam_w × beam_d). EPS skirt =
// perimeter × skirt_depth at skirt_thickness. Estimates, not engineered takeoff.
export function foundationEstimate(entities) {
  const f = entities.find(e => e.kind === 'foundation');
  if (!f) return null;
  const p = f.params;
  // Pure over the argument (SOL-16): the slab comes from the L1 walls passed in,
  // never from the cached global document (regionForLevel reads doc.entities).
  const region = computeRegion(entities.filter(e => (e.level || 'L1') === 'L1'));
  const slabArea = region.rects.reduce((s, r) => s + r.w_mm * r.h_mm, 0); // mm²
  let perim = 0; // sum of L1 exterior-wall run lengths = perimeter (incl. L-shapes)
  for (const w of entities) {
    if (w.kind !== 'wall' || (w.level || 'L1') !== 'L1') continue;
    const bb = getModuleBBox(w.mod, w.dir);
    perim += Math.max(bb.w, bb.h);
  }
  const concrete_m3 = (slabArea * p.slab_thickness_mm + perim * p.beam_w_mm * p.beam_d_mm) / 1e9;
  const eps_m2 = (perim * p.skirt_depth_mm) / 1e6;
  return { concrete_m3, eps_m2, eps_sf: eps_m2 * 10.7639 };
}

// Foundation line items priced into the aggregate, derived from the SAME
// foundationEstimate() quantities the BOM displays (concrete m³, EPS skirt sf),
// so the visible rows and the dollar total can never disagree. Does NOT re-derive
// quantities — wiring only (skirt geometry itself is CAD-AUD-004, out of scope).
export function foundationLineItems(entities) {
  const fe = foundationEstimate(entities);
  if (!fe) return [];
  return [
    { material_key: 'concrete_m3', qty: fe.concrete_m3, unit: 'm3' },
    { material_key: 'eps_skirt_sf', qty: fe.eps_sf, unit: 'sf' },
  ];
}

// THE total: framing aggregate + foundation line items, priced against the flat
// catalog. Pure over (entities, catalog) so updateBOM and tests share one path.
export function computeTotalCost(entities, catalog) {
  const agg = aggregateLineItems(entities);
  for (const li of foundationLineItems(entities)) {
    agg[li.material_key] = (agg[li.material_key] || 0) + li.qty;
  }
  let total = 0;
  for (const [key, qty] of Object.entries(agg)) {
    const c = catalog[key];
    if (c) total += qty * c.unit_price;
  }
  return total;
}

export function updateBOM() {
  const el = document.getElementById('bom-content');
  if (!el) return;
  const placed = doc.entities;
  const wallEnts = placed.filter(e => e.kind === 'wall' || e.kind === 'iwall');
  const fp = footprintDimensions(placed, 'L1');
  const sqFt = totalLivingSqFt(placed, doc.project?.stories || 1);

  if (isManifestSystemActive()) {
    el.innerHTML = `
      <table style="width:100%; border-collapse:collapse; margin-bottom:6px;">
        <tr><td>Modules</td><td style="text-align:right">${wallEnts.length}</td></tr>
        ${fp ? `<tr><td>Footprint</td><td style="text-align:right">${fmtFtIn(fp.width_ft)} × ${fmtFtIn(fp.depth_ft)}</td></tr>` : ''}
        ${sqFt > 0 ? `<tr><td>Living area</td><td style="text-align:right">${Math.round(sqFt)} sq ft</td></tr>` : ''}
      </table>
      <div style="color:#789;">BOM pricing is disabled for ${manifestSystemNames().notice}.</div>`;
    return;
  }
  if (!pricingData || wallEnts.length === 0) {
    el.innerHTML = 'Place modules to see estimate';
    return;
  }

  // Generic aggregate, priced against the flat catalog (framing + foundation).
  const catalog = getCatalog();
  const agg = aggregateLineItems(placed);
  const totalCost = computeTotalCost(placed, catalog);

  const unpriced = Object.keys(agg).filter(k => !catalog[k]).map(k => k.replace(/_(\d+)ft$/, ' × $1′'));
  const b = framingBreakdown(placed);
  const totalOSB = agg['osb_7_16_4x8'] || 0;
  const totalNails = agg['nail_16d_sinker'] || 0;
  const totalScrews = agg['screw_3in'] || 0;
  const fe = foundationEstimate(placed);
  const l1Reg = computeRegion(placed.filter(e => (e.level || 'L1') === 'L1'));
  const topReg = doc.project?.stories === 2 ? computeRegion(placed.filter(e => e.level === 'L2')) : l1Reg;
  const frEst = floorRoofEstimate(l1Reg, topReg.isEnclosed ? topReg : l1Reg, doc.project?.stories || 1, doc.project?.roof);
  const costPerSqFt = sqFt > 1 ? totalCost / sqFt : 0;
  const modCount = wallEnts.length;
  const checks = analyzeDesign(placed, doc.project || {});
  const northDeg = doc.project?.northDeg || 0;
  const solar = solarEstimate(placed, l1Reg, northDeg);
  const checkIcon = sev => sev === 'error' ? '<span style="color:#ff5252;">✕</span>' : (sev === 'warn' ? '<span style="color:#ffb300;">!</span>' : '<span style="color:#66bb6a;">✓</span>');
  const goals = {shell_open_l1:'shell',no_entry_door:'door',no_windows:'two_windows',no_interior_door:'fix_idoor',mixed_oc:'fix_oc'};
  const checkRows = checks.map(c =>
    `<tr><td colspan="2" title="${esc(c.detail)}" style="padding:2px 0;font-size:10px;line-height:1.35;">${checkIcon(c.severity)} ${esc(c.title)}${goals[c.code] ? ` <button type="button" class="repair-action" data-advice="${goals[c.code]}">Review</button>` : ''}</td></tr>`
  ).join('');
  const compassLbl = { 0: 'N ↑', 90: 'N →', 180: 'N ↓', 270: 'N ←' }[northDeg] || 'N ↑';

  // Swarm-build claim breakdown
  const claims = new Map();
  for (const e of wallEnts) {
    if (e.owner) claims.set(e.owner, (claims.get(e.owner) || 0) + 1);
  }
  // Clear stale claim filter when that owner no longer has any claimed walls.
  if (ui.claimFilter && !claims.has(ui.claimFilter)) ui.claimFilter = null;
  const claimRows = [...claims.entries()].sort((a, b) => b[1] - a[1]).map(([owner, cnt]) => {
    const active = ui.claimFilter === owner;
    const safeOwner = esc(owner);
    const safeInit = esc(ownerInitials(owner));
    return `<tr><td colspan="2"><button type="button" class="bom-claim-chip" data-claim-owner="${safeOwner}" style="width:100%; display:flex; justify-content:space-between; align-items:center; padding:3px 6px; margin:2px 0; background:${active ? '#2a3a5c' : '#0f1830'}; border:1px solid ${active ? '#4fc3f7' : '#2a3a5c'}; border-radius:4px; color:#ddeeff; cursor:pointer; font-size:10px; font-family:inherit;"><span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${ownerColor(owner)};margin-right:6px;"></span>${safeInit} (${safeOwner})</span><span>${cnt} panels</span></button></td></tr>`;
  }).join('');

  el.innerHTML = `
    <table style="width:100%; border-collapse:collapse;">
      <tr><td>Modules</td><td style="text-align:right">${modCount}</td></tr>
      ${fp ? `<tr><td>Footprint</td><td style="text-align:right">${fmtFtIn(fp.width_ft)} × ${fmtFtIn(fp.depth_ft)}</td></tr>` : ''}
      ${sqFt > 0 ? `<tr><td>Living area</td><td style="text-align:right">${Math.round(sqFt)} sq ft</td></tr>` : ''}
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold;">Lumber</td></tr>
      ${b.studs2x6 ? `<tr><td>2x6 studs</td><td style="text-align:right">${b.studs2x6}</td></tr>` : ''}
      ${b.plates2x6 ? `<tr><td>2x6 plates</td><td style="text-align:right">${b.plates2x6}</td></tr>` : ''}
      ${b.studs2x4 ? `<tr><td>2x4 studs</td><td style="text-align:right">${b.studs2x4}</td></tr>` : ''}
      ${b.plates2x4 ? `<tr><td>2x4 plates</td><td style="text-align:right">${b.plates2x4}</td></tr>` : ''}
      <tr><td>OSB sheets</td><td style="text-align:right">${totalOSB}</td></tr>
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold;">Hardware</td></tr>
      <tr><td>16d nails</td><td style="text-align:right">${totalNails}</td></tr>
      <tr><td>3" screws</td><td style="text-align:right">${totalScrews}</td></tr>
      ${fe ? `
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold;">Foundation <span style="color:#557; font-weight:normal;">(est.)</span></td></tr>
      <tr><td>Concrete</td><td style="text-align:right">${fe.concrete_m3.toFixed(2)} m³</td></tr>
      <tr><td>EPS skirt</td><td style="text-align:right">${fe.eps_sf.toFixed(0)} sf</td></tr>` : ''}
      ${frEst ? `
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold;">Floor &amp; Roof <span style="color:#557; font-weight:normal;">(est., excl. from $)</span></td></tr>
      ${frEst.joistCount ? `<tr><td>2x12 joists</td><td style="text-align:right">${frEst.joistCount}</td></tr><tr><td>Subfloor OSB</td><td style="text-align:right">${frEst.subfloorSheets} sht</td></tr>` : ''}
      <tr><td>2x10 rafters</td><td style="text-align:right">${frEst.rafterCount}</td></tr>
      <tr><td>Roof OSB</td><td style="text-align:right">${frEst.roofSheets} sht</td></tr>` : ''}
      ${claimRows ? `
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold;">Builder Claims <span style="color:#557; font-weight:normal;">(click to filter)</span></td></tr>
      ${claimRows}` : ''}
      <tr><td colspan="2" style="padding-top:4px;"><button type="button" id="btn-auto-crew" style="width:100%;padding:4px 6px;background:#16213e;border:1px solid #3a5a8a;border-radius:4px;color:#9fd8ff;cursor:pointer;font-size:10px;font-family:inherit;font-weight:bold;">Auto-Assign Crew…</button></td></tr>
      ${solar ? `
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold; display:flex; justify-content:space-between; align-items:center;"><span>Solar &amp; Compass</span><button type="button" id="btn-rotate-compass" style="padding:1px 5px;background:#0f1830;border:1px solid #3a5a8a;border-radius:3px;color:#ffd54f;cursor:pointer;font-size:10px;font-family:inherit;">${compassLbl}</button></td></tr>
      <tr><td>South windows</td><td style="text-align:right">${solar.southWindows} / ${solar.totalWindows}</td></tr>
      <tr><td>Roof PV (est.)</td><td style="text-align:right">${solar.pvPanels}× (~${solar.pvKw} kW)</td></tr>` : ''}
      ${checkRows ? `
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:4px; color:#667; font-weight:bold;">Design Check</td></tr>
      ${checkRows}` : ''}
      <tr><td colspan="2" style="border-top:1px solid #333; padding-top:6px; color:#4fc3f7; font-weight:bold;">Est. cost</td></tr>
      <tr><td colspan="2" style="text-align:right; font-size:14px; color:#4fc3f7; font-weight:bold;">$${totalCost.toFixed(2)}</td></tr>
      ${costPerSqFt > 0 ? `<tr><td style="color:#789;">Est. $/sq ft</td><td style="text-align:right; color:#789;">$${costPerSqFt.toFixed(2)}/sf</td></tr>` : ''}
      ${unpriced.length ? `<tr><td colspan="2">Not in the total, no price yet: ${unpriced.join(', ')}</td></tr>` : ''}
    </table>
  `;
  el.querySelectorAll('.bom-claim-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const owner = btn.dataset.claimOwner;
      ui.claimFilter = ui.claimFilter === owner ? null : owner;
      updateBOM();
      window.dispatchEvent(new Event('iconic:redraw'));
    });
  });
  document.getElementById('btn-auto-crew')?.addEventListener('click', () => {
    window.dispatchEvent(new Event('iconic:auto-crew'));
  });
  document.getElementById('btn-rotate-compass')?.addEventListener('click', () => {
    window.dispatchEvent(new Event('iconic:rotate-compass'));
  });
}
