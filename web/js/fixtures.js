// =====================================================
// FIXTURES — PURE non-structural interior, MEP & site scale ghosts.
// Placed on the 'interiors' layer as kind:'fixture'. Completely ignored by
// structural BOM, foundation, FCStd, and IFC exporters so designers can verify
// room clearances, kitchen/bath/MEP layouts, and stair footprints without
// affecting structural framing or takeoff.
// =====================================================
import { IN_TO_MM } from './constants.js';
import { isHorizontal } from './geometry.js';

const FT = 12 * IN_TO_MM;

export const FIXTURES = [
  // Core architecture & MEP
  { id: 'stairs',        label: 'Stairs (4′×10′)',          short: 'STAIRS',  width_mm: 4 * FT,   depth_mm: 10 * FT,  height_mm: 8 * FT,   color: '#ffb300', hint: 'Stairwell footprint (cuts L2 joists)' },
  { id: 'utility_wall',  label: 'Utility Wall (8′×2′)',     short: 'UTIL',    width_mm: 8 * FT,   depth_mm: 2 * FT,   height_mm: 7 * FT,   color: '#80cbc4', hint: 'SEH mechanical / plumbing core' },
  { id: 'elec_panel',    label: 'Electrical Panel (2′×1′)', short: 'ELEC',    width_mm: 2 * FT,   depth_mm: 1 * FT,   height_mm: 4 * FT,   color: '#ffd54f', hint: '200A main load center' },
  { id: 'mini_split',    label: 'Mini-Split HVAC (3′×1′)',  short: 'HVAC',    width_mm: 3 * FT,   depth_mm: 1 * FT,   height_mm: 1.2 * FT, color: '#90caf9', hint: 'Heat pump wall head / condenser' },
  { id: 'water_heater',  label: 'Water Heater (2.5′×2.5′)', short: 'H2O',     width_mm: 2.5 * FT, depth_mm: 2.5 * FT, height_mm: 5 * FT,   color: '#4fc3f7', hint: 'Heat-pump water heater tank' },
  { id: 'solar_battery', label: 'PV Inverter+Batt (4′×1.5′)',short: 'PV+BAT', width_mm: 4 * FT,   depth_mm: 1.5 * FT, height_mm: 4.5 * FT, color: '#aed581', hint: 'Solar hybrid inverter & battery wall' },
  { id: 'wood_stove',    label: 'Wood Stove (3′×3′)',       short: 'STOVE',   width_mm: 3 * FT,   depth_mm: 3 * FT,   height_mm: 3.5 * FT, color: '#ff8a65', hint: 'Hearth pad + wood stove clearance' },
  // Kitchen & Bath
  { id: 'kitchen_run',   label: 'Kitchen Run (10′×2.5′)',   short: 'KITCHEN', width_mm: 10 * FT,  depth_mm: 2.5 * FT, height_mm: 3 * FT,   color: '#ffcc80', hint: 'Counter, sink & range run' },
  { id: 'kitchen_island',label: 'Kitchen Island (6′×3′)',   short: 'ISLAND',  width_mm: 6 * FT,   depth_mm: 3 * FT,   height_mm: 3 * FT,   color: '#ffe0b2', hint: 'Prep island + seating overhang' },
  { id: 'bath_tub',      label: 'Tub / Shower (5′×2.5′)',   short: 'TUB',     width_mm: 5 * FT,   depth_mm: 2.5 * FT, height_mm: 2 * FT,   color: '#81d4fa', hint: 'Standard 60″ × 30″ tub/shower' },
  { id: 'toilet_vanity', label: 'Toilet+Vanity (5′×3′)',    short: 'BATH',    width_mm: 5 * FT,   depth_mm: 3 * FT,   height_mm: 3 * FT,   color: '#b3e5fc', hint: 'Toilet + sink vanity clearance' },
  { id: 'washer_dryer',  label: 'Laundry (5′×2.5′)',        short: 'W/D',     width_mm: 5 * FT,   depth_mm: 2.5 * FT, height_mm: 3.2 * FT, color: '#90caf9', hint: 'Side-by-side washer & dryer' },
  // Living & Bedrooms
  { id: 'queen_bed',     label: 'Queen Bed (5′×6.7′)',      short: 'QUEEN',   width_mm: 5 * FT,   depth_mm: 6.7 * FT, height_mm: 2 * FT,   color: '#ce93d8', hint: '60″ × 80″ queen mattress' },
  { id: 'twin_bed',      label: 'Twin Bed (3.3′×6.3′)',     short: 'TWIN',    width_mm: 3.3 * FT, depth_mm: 6.3 * FT, height_mm: 2 * FT,   color: '#e1bee7', hint: '39″ × 75″ twin mattress' },
  { id: 'closet',        label: 'Closet (6′×2′)',           short: 'CLOSET',  width_mm: 6 * FT,   depth_mm: 2 * FT,   height_mm: 7.5 * FT, color: '#b0bec5', hint: 'Reach-in wardrobe / storage' },
  { id: 'dining_table',  label: 'Dining Table (6′×3.5′)',   short: 'DINING',  width_mm: 6 * FT,   depth_mm: 3.5 * FT, height_mm: 2.5 * FT, color: '#bcaaa4', hint: '6-person dining table' },
  { id: 'sofa',          label: 'Sofa (7′×3′)',             short: 'SOFA',    width_mm: 7 * FT,   depth_mm: 3 * FT,   height_mm: 2.8 * FT, color: '#a5d6a7', hint: '3-seat living room sofa' },
  { id: 'desk',          label: 'Desk (5′×2.5′)',           short: 'DESK',    width_mm: 5 * FT,   depth_mm: 2.5 * FT, height_mm: 2.5 * FT, color: '#d7ccc8', hint: 'Work / study desk' },
  // Outdoor / Attached
  { id: 'porch_deck',    label: 'Porch / Deck (8′×6′)',     short: 'DECK',    width_mm: 8 * FT,   depth_mm: 6 * FT,   height_mm: 0.6 * FT, color: '#c5e1a5', hint: 'Entry porch or outdoor deck' },
  { id: 'carport',       label: 'Carport Bay (12′×20′)',    short: 'CARPORT', width_mm: 12 * FT,  depth_mm: 20 * FT,  height_mm: 8.5 * FT, color: '#9fa8da', hint: 'Single-vehicle carport / PV trellis' },
];

export function findFixture(id) {
  return FIXTURES.find(f => f.id === id) || null;
}

export function getFixtureBBox(fix, dir = 'north') {
  if (isHorizontal(dir)) return { w: fix.width_mm, h: fix.depth_mm };
  return { w: fix.depth_mm, h: fix.width_mm };
}

export function placedFixtureEntity({ fixture, dir = 'north', x_mm, y_mm, level = 'L1', id }) {
  return {
    id,
    kind: 'fixture',
    fixtureType: fixture.id,
    mod: {
      id: `fixture_${fixture.id}`,
      label: fixture.label,
      short: fixture.short,
      width_mm: fixture.width_mm,
      depth_mm: fixture.depth_mm,
      height_mm: fixture.height_mm,
      color: fixture.color,
      fixture: true,
    },
    dir,
    x_mm: Math.round(x_mm * 100) / 100,
    y_mm: Math.round(y_mm * 100) / 100,
    level,
    layer: 'interiors',
    owner: null,
    connections: [],
    props: {},
  };
}

// Crisp architectural SVG icon for each fixture card in the library tray.
export function fixtureIconSVG(fixture) {
  const c = fixture.color || '#ffb300';
  const id = fixture.id;
  let glyph = '';
  if (id === 'stairs') {
    glyph = `<rect x="8" y="6" width="30" height="34" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<path d="M8 12h30M8 17h30M8 22h30M8 27h30M8 32h30M23 36V10M18 15l5-5 5 5" fill="none" stroke="${c}" stroke-width="1.4"/>`;
  } else if (id === 'queen_bed' || id === 'twin_bed') {
    const w = id === 'twin_bed' ? 22 : 30;
    const x = (46 - w) / 2;
    glyph = `<rect x="${x}" y="7" width="${w}" height="32" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<rect x="${x + 3}" y="10" width="${id === 'twin_bed' ? w - 6 : w / 2 - 4}" height="7" rx="1.5" fill="${c}55" stroke="${c}" stroke-width="1.1"/>` +
      (id === 'queen_bed' ? `<rect x="${x + w / 2 + 1}" y="10" width="${w / 2 - 4}" height="7" rx="1.5" fill="${c}55" stroke="${c}" stroke-width="1.1"/>` : '') +
      `<line x1="${x}" y1="21" x2="${x + w}" y2="21" stroke="${c}" stroke-width="1.2"/>`;
  } else if (id === 'bath_tub') {
    glyph = `<rect x="6" y="12" width="34" height="22" rx="3" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<rect x="9" y="15" width="28" height="16" rx="5" fill="none" stroke="${c}" stroke-width="1.2"/>` +
      `<circle cx="14" cy="23" r="2" fill="${c}"/>`;
  } else if (id === 'toilet_vanity') {
    glyph = `<rect x="7" y="10" width="14" height="26" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.5"/>` +
      `<ellipse cx="14" cy="23" rx="4" ry="6" fill="none" stroke="${c}" stroke-width="1.2"/>` +
      `<rect x="26" y="12" width="12" height="6" rx="1" fill="${c}33" stroke="${c}" stroke-width="1.4"/>` +
      `<ellipse cx="32" cy="27" rx="5.5" ry="7.5" fill="${c}22" stroke="${c}" stroke-width="1.4"/>`;
  } else if (id === 'kitchen_run' || id === 'kitchen_island') {
    glyph = `<rect x="5" y="12" width="36" height="22" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<circle cx="13" cy="19" r="2.6" fill="none" stroke="${c}" stroke-width="1.3"/><circle cx="21" cy="19" r="2.6" fill="none" stroke="${c}" stroke-width="1.3"/>` +
      `<circle cx="13" cy="27" r="2.6" fill="none" stroke="${c}" stroke-width="1.3"/><circle cx="21" cy="27" r="2.6" fill="none" stroke="${c}" stroke-width="1.3"/>` +
      `<rect x="27" y="16" width="10" height="14" rx="1.5" fill="none" stroke="${c}" stroke-width="1.3"/>`;
  } else if (id === 'sofa') {
    glyph = `<rect x="6" y="14" width="34" height="18" rx="3" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<rect x="6" y="14" width="34" height="6" rx="2" fill="${c}44" stroke="${c}" stroke-width="1.2"/>` +
      `<line x1="17" y1="20" x2="17" y2="32" stroke="${c}" stroke-width="1.1"/><line x1="29" y1="20" x2="29" y2="32" stroke="${c}" stroke-width="1.1"/>`;
  } else if (id === 'dining_table') {
    glyph = `<rect x="10" y="13" width="26" height="20" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<path d="M15 9h5M26 9h5M15 37h5M26 37h5M6 20v6M40 20v6" stroke="${c}" stroke-width="2" stroke-linecap="round"/>`;
  } else if (id === 'elec_panel' || id === 'solar_battery') {
    glyph = `<rect x="10" y="7" width="26" height="32" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<polygon points="25,12 17,24 23,24 21,34 29,22 23,22" fill="${c}"/>`;
  } else if (id === 'wood_stove') {
    glyph = `<rect x="9" y="9" width="28" height="28" rx="3" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<circle cx="23" cy="23" r="7" fill="${c}44" stroke="${c}" stroke-width="1.4"/><circle cx="23" cy="23" r="2.5" fill="${c}"/>`;
  } else if (id === 'water_heater') {
    glyph = `<circle cx="23" cy="23" r="14" fill="${c}22" stroke="${c}" stroke-width="1.6"/>` +
      `<path d="M23 14c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z" fill="${c}66" stroke="${c}" stroke-width="1.3"/>`;
  } else if (id === 'porch_deck' || id === 'carport') {
    glyph = `<rect x="6" y="8" width="34" height="30" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.6" stroke-dasharray="4 2"/>` +
      `<path d="M6 16h34M6 24h34M6 32h34" stroke="${c}" stroke-width="1.1" opacity="0.7"/>`;
  } else {
    glyph = `<rect x="7" y="10" width="32" height="26" rx="2" fill="${c}22" stroke="${c}" stroke-width="1.6" stroke-dasharray="3 2"/>` +
      `<text x="23" y="26" text-anchor="middle" font-size="8" font-weight="bold" fill="${c}" font-family="Space Mono, monospace">${fixture.short}</text>`;
  }
  return `<svg width="46" height="46" viewBox="0 0 46 46" style="flex-shrink:0;">${glyph}</svg>`;
}
