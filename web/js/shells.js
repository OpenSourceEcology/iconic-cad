// =====================================================
// SHELLS — PURE starter-shell generator for "Design Eco Home".
// Generates clean, flush, corner-snapped, zero-overlap rectangular exterior
// shells in 4-foot panel increments (optionally pre-populated with a door and
// windows so newcomers can immediately customize a real home).
// =====================================================
import { ALL_MODULES, WALL_DEPTH, IWALL_DEPTH, IN_TO_MM } from './constants.js';
import { placedWallEntity } from './placement.js';
import { findFixture, placedFixtureEntity } from './fixtures.js';
import { detectRooms, roomNameKey } from './spatial.js';

const PANEL_4FT_MM = 4 * 12 * IN_TO_MM; // 1219.2mm

export const SHELL_PRESETS = [
  { id: 'blank',       label: 'Blank Canvas',                   widthFt: 0,  depthFt: 0,  withOpenings: false, furnished: false, stories: 1 },
  { id: 'cabin',       label: '16′ × 24′ Studio ADU (Plan)',    widthFt: 24, depthFt: 16, withOpenings: true,  furnished: true,  stories: 1 },
  { id: 'starter',     label: '24′ × 24′ Starter Shell',        widthFt: 24, depthFt: 24, withOpenings: true,  furnished: false, stories: 1 },
  { id: 'ecohome',     label: '24′ × 32′ 2-Bed Eco Home (Plan)',widthFt: 32, depthFt: 24, withOpenings: true,  furnished: true,  stories: 1 },
  { id: 'seh4_2story', label: '24′ × 28′ SEH4 2-Story (Plan)',  widthFt: 28, depthFt: 24, withOpenings: true,  furnished: true,  stories: 2 },
  { id: 'custom',      label: 'Custom Rectangle…',              widthFt: 24, depthFt: 16, withOpenings: true,  furnished: false, stories: 1 },
];

function lookupMod(id) {
  return ALL_MODULES.find(m => m.id === id) || null;
}

// Generate an enclosed rectangular shell of 4-foot SEH panels.
// North and South runs span `cols` panels (widthFt / 4) along X; West and East
// runs span `rows` panels (depthFt / 4) along Y, tucked cleanly between the
// North and South inner faces so corner ports meet with zero lumber overlap.
export function generateRectShell({
  widthFt = 24,
  depthFt = 16,
  withOpenings = true,
  system = 'seh',
  level = 'L1',
  layer = 'structural',
  startId = 0,
  wallMod = lookupMod('wall_4x8_2x6_16oc'),
  doorMod = lookupMod('door_4x8_2x6_38x83'),
  windowMod = lookupMod('window_4x8_2x6_36x48'),
} = {}) {
  if (!wallMod) return [];
  const cols = Math.max(2, Math.min(16, Math.round(widthFt / 4)));
  const rows = Math.max(2, Math.min(16, Math.round(depthFt / 4)));
  const W = wallMod.width_mm || PANEL_4FT_MM;
  const D = wallMod.depth_mm || WALL_DEPTH;

  const entities = [];
  let nextId = startId;
  const push = (mod, dir, x_mm, y_mm) => {
    entities.push(placedWallEntity({
      mod,
      system,
      dir,
      x_mm: Math.round(x_mm * 100) / 100,
      y_mm: Math.round(y_mm * 100) / 100,
      level,
      layer,
      id: `wall_${nextId++}`,
      connections: [],
      props: {},
    }));
  };

  // Pick pleasing symmetric positions for a front entry door (south wall) and
  // windows (north/south/east/west) when withOpenings is enabled.
  const southDoorIdx = Math.floor(cols / 2);
  const windowCols = cols >= 5 ? new Set([1, cols - 2]) : (cols >= 3 ? new Set([1]) : new Set());
  const windowRows = rows >= 4 ? new Set([Math.floor(rows / 2)]) : new Set();

  // North run (top, y = 0)
  for (let c = 0; c < cols; c++) {
    const mod = (withOpenings && windowMod && windowCols.has(c)) ? windowMod : wallMod;
    push(mod, 'north', c * W, 0);
  }

  // South run (bottom, y = D + rows * W)
  const southY = D + rows * W;
  for (let c = 0; c < cols; c++) {
    let mod = wallMod;
    if (withOpenings) {
      if (doorMod && c === southDoorIdx) mod = doorMod;
      else if (windowMod && windowCols.has(c) && c !== southDoorIdx) mod = windowMod;
    }
    push(mod, 'south', c * W, southY);
  }

  // West run (left, x = 0, y = D + r * W)
  for (let r = 0; r < rows; r++) {
    const mod = (withOpenings && windowMod && windowRows.has(r)) ? windowMod : wallMod;
    push(mod, 'west', 0, D + r * W);
  }

  // East run (right, x = cols * W - D, y = D + r * W)
  const eastX = cols * W - D;
  for (let r = 0; r < rows; r++) {
    const mod = (withOpenings && windowMod && windowRows.has(r)) ? windowMod : wallMod;
    push(mod, 'east', eastX, D + r * W);
  }

  return entities;
}

// Generate a complete livable starter plan: enclosed shell(s) + interior room
// partitions + scale fixtures + pre-named rooms. Returns { entities, roomNames, stories }.
export function generateStarterPlan(presetId, { widthFt = 24, depthFt = 16, withOpenings = true, startId = 0 } = {}) {
  const preset = SHELL_PRESETS.find(p => p.id === presetId);
  const wFt = presetId === 'custom' ? widthFt : (preset?.widthFt || 24);
  const dFt = presetId === 'custom' ? depthFt : (preset?.depthFt || 16);
  const openings = presetId === 'custom' ? withOpenings : !!preset?.withOpenings;
  const stories = preset?.stories || 1;

  const entities = generateRectShell({ widthFt: wFt, depthFt: dFt, withOpenings: openings, level: 'L1', startId });
  let nextId = startId + entities.length;
  const iWall = lookupMod('iwall_4x8_2x4_16oc');
  const iDoor = lookupMod('idoor_4x8_2x4_38x83');
  const W = PANEL_4FT_MM;
  const D = WALL_DEPTH;

  const findExtAt = (x, y, lvl) => entities.find(e => {
    if (e.kind !== 'wall' || e.level !== lvl) return false;
    const horiz = e.dir === 'north' || e.dir === 'south';
    const bw = horiz ? e.mod.width_mm : e.mod.depth_mm;
    const bh = horiz ? e.mod.depth_mm : e.mod.width_mm;
    return x >= e.x_mm - 50 && x <= e.x_mm + bw + 50 && y >= e.y_mm - 50 && y <= e.y_mm + bh + 50;
  });

  const addInt = (mod, dir, x_mm, y_mm, level = 'L1') => {
    if (!mod) return;
    const horiz = dir === 'north' || dir === 'south';
    const bw = horiz ? mod.width_mm : mod.depth_mm;
    const bh = horiz ? mod.depth_mm : mod.width_mm;
    const conns = [];
    const endA = horiz ? { x: x_mm, y: y_mm + bh / 2 } : { x: x_mm + bw / 2, y: y_mm };
    const endB = horiz ? { x: x_mm + bw, y: y_mm + bh / 2 } : { x: x_mm + bw / 2, y: y_mm + bh };
    for (const pt of [endA, endB]) {
      const host = findExtAt(pt.x, pt.y, level);
      if (host) {
        conns.push({ target_id: host.id, blocking: 'T', contact_x_mm: Math.round(pt.x * 100) / 100, contact_y_mm: Math.round(pt.y * 100) / 100 });
      }
    }
    entities.push(placedWallEntity({
      mod, system: 'seh', dir, x_mm, y_mm, level, layer: 'structural', id: `iwall_${nextId++}`, connections: conns,
    }));
  };
  const addFix = (fixId, x_mm, y_mm, dir = 'north', level = 'L1') => {
    const fixture = findFixture(fixId);
    if (!fixture) return;
    entities.push(placedFixtureEntity({ fixture, dir, x_mm, y_mm, level, id: `fixture_${nextId++}` }));
  };

  if (preset?.furnished && iWall) {
    if (presetId === 'cabin') {
      // 24x16 Studio ADU: 8x8 bathroom corner in NW + kitchen/bed/sofa in main studio
      addInt(iWall, 'east', D + 2 * W, D);
      addInt(iDoor || iWall, 'east', D + 2 * W, D + W);
      addInt(iWall, 'north', D, D + 2 * W);
      addInt(iWall, 'north', D + W, D + 2 * W);
      addFix('bath_tub', D + 120, D + 120, 'north');
      addFix('toilet_vanity', D + 120, D + 1150, 'north');
      addFix('kitchen_run', D + 2 * W + 300, D + 120, 'north');
      addFix('queen_bed', 4 * W + 200, D + 2 * W + 150, 'north');
      addFix('sofa', D + 200, D + 2 * W + 450, 'north');
    } else if (presetId === 'ecohome') {
      // 32x24 2-Bed Eco Home: central divider at x = D + 3*W (12ft West bedrooms + 20ft East living/kitchen)
      const spineX = D + 3 * W;
      for (let r = 0; r < 6; r++) {
        const mod = (r === 1 || r === 4) ? (iDoor || iWall) : iWall;
        addInt(mod, 'east', spineX, D + r * W);
      }
      // West bedroom divider: 3x4' panels span D .. D + 3*W flush into spineX (zero gap!)
      for (let c = 0; c < 3; c++) {
        addInt(iWall, 'north', D + c * W, D + 3 * W);
      }
      addFix('queen_bed', D + 300, D + 300, 'north');
      addFix('queen_bed', D + 300, D + 3 * W + 400, 'north');
      addFix('kitchen_run', spineX + 300, D + 150, 'north');
      addFix('utility_wall', spineX + 300, D + 1400, 'north');
      addFix('dining_table', spineX + 3000, D + 2200, 'north');
      addFix('sofa', spineX + 1200, D + 4 * W + 300, 'north');
    } else if (presetId === 'seh4_2story') {
      // 28x24 2-Story SEH4 Starter: L1 living/kitchen/utility/stairs + L2 full enclosed shell
      const l2Shell = generateRectShell({ widthFt: wFt, depthFt: dFt, withOpenings: true, level: 'L2', startId: nextId });
      entities.push(...l2Shell);
      nextId += l2Shell.length;
      addFix('stairs', D + 300, D + 400, 'north', 'L1');
      addFix('utility_wall', D + 2100, D + 150, 'north', 'L1');
      addFix('kitchen_run', D + 4900, D + 150, 'north', 'L1');
      addFix('dining_table', D + 4600, D + 2600, 'north', 'L1');
      addFix('sofa', D + 1800, D + 4 * W + 300, 'north', 'L1');
      addFix('queen_bed', D + 400, D + 400, 'north', 'L2');
      addFix('bath_tub', 5 * W, D + 200, 'north', 'L2');
    }
  }

  // Auto-name detected rooms for furnished plans
  const roomNames = {};
  if (preset?.furnished) {
    const l1Rooms = detectRooms(entities, 'L1').sort((a, b) => a.cx_mm - b.cx_mm || a.cy_mm - b.cy_mm);
    const labels = presetId === 'cabin'
      ? ['Bath', 'Living / Kitchen']
      : presetId === 'ecohome'
        ? ['Bedroom 1', 'Bedroom 2', 'Living / Kitchen']
        : ['Great Room & Kitchen'];
    l1Rooms.forEach((rm, idx) => {
      if (labels[idx]) roomNames[roomNameKey('L1', rm)] = labels[idx];
    });
    if (stories === 2) {
      const l2Rooms = detectRooms(entities, 'L2');
      if (l2Rooms[0]) roomNames[roomNameKey('L2', l2Rooms[0])] = 'Upper Loft / Bedrooms';
    }
  }

  return { entities, roomNames, stories };
}
