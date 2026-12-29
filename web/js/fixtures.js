// =====================================================
// FIXTURES — PURE non-structural interior fixture & furniture scale ghosts.
// Placed on the 'interiors' layer as kind:'fixture'. Completely ignored by
// structural BOM, foundation, FCStd, and IFC exporters so designers can verify
// room clearances, kitchen/bath layouts, and stair footprints without affecting
// structural framing or takeoff.
// =====================================================
import { IN_TO_MM } from './constants.js';
import { isHorizontal } from './geometry.js';

const FT = 12 * IN_TO_MM;

export const FIXTURES = [
  { id: 'stairs',        label: 'Stairs (4′×10′)',     short: 'STAIRS',  width_mm: 4 * FT,   depth_mm: 10 * FT,  height_mm: 8 * FT,   color: '#ffb300', hint: 'Stairwell footprint (cuts L2 joists)' },
  { id: 'utility_wall',  label: 'Utility Wall (8′×2′)',short: 'UTIL',    width_mm: 8 * FT,   depth_mm: 2 * FT,   height_mm: 7 * FT,   color: '#80cbc4', hint: 'SEH mechanical / plumbing core' },
  { id: 'kitchen_run',   label: 'Kitchen (10′×2.5′)',  short: 'KITCHEN', width_mm: 10 * FT,  depth_mm: 2.5 * FT, height_mm: 3 * FT,   color: '#ffcc80', hint: 'Counter, sink & range run' },
  { id: 'bath_tub',      label: 'Tub / Shower (5′×2.5′)', short: 'TUB',  width_mm: 5 * FT,   depth_mm: 2.5 * FT, height_mm: 2 * FT,   color: '#81d4fa', hint: 'Standard 60″ × 30″ tub/shower' },
  { id: 'toilet_vanity', label: 'Toilet+Vanity (5′×3′)', short: 'BATH',  width_mm: 5 * FT,   depth_mm: 3 * FT,   height_mm: 3 * FT,   color: '#b3e5fc', hint: 'Toilet + sink vanity clearance' },
  { id: 'queen_bed',     label: 'Queen Bed (5′×6.7′)', short: 'BED',     width_mm: 5 * FT,   depth_mm: 6.7 * FT, height_mm: 2 * FT,   color: '#ce93d8', hint: '60″ × 80″ queen mattress' },
  { id: 'dining_table',  label: 'Dining (6′×3.5′)',    short: 'DINING',  width_mm: 6 * FT,   depth_mm: 3.5 * FT, height_mm: 2.5 * FT, color: '#bcaaa4', hint: '6-person dining table' },
  { id: 'sofa',          label: 'Sofa (7′×3′)',        short: 'SOFA',    width_mm: 7 * FT,   depth_mm: 3 * FT,   height_mm: 2.8 * FT, color: '#a5d6a7', hint: '3-seat living room sofa' },
  { id: 'washer_dryer',  label: 'Laundry (5′×2.5′)',   short: 'W/D',     width_mm: 5 * FT,   depth_mm: 2.5 * FT, height_mm: 3.2 * FT, color: '#90caf9', hint: 'Side-by-side washer & dryer' },
  { id: 'desk',          label: 'Desk (5′×2.5′)',      short: 'DESK',    width_mm: 5 * FT,   depth_mm: 2.5 * FT, height_mm: 2.5 * FT, color: '#d7ccc8', hint: 'Work / study desk' },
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
