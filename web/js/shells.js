// =====================================================
// SHELLS — PURE starter-shell generator for "Design Eco Home".
// Generates clean, flush, corner-snapped, zero-overlap rectangular exterior
// shells in 4-foot panel increments (optionally pre-populated with a door and
// windows so newcomers can immediately customize a real home).
// =====================================================
import { ALL_MODULES, WALL_DEPTH, IN_TO_MM } from './constants.js';
import { placedWallEntity } from './placement.js';

const PANEL_4FT_MM = 4 * 12 * IN_TO_MM; // 1219.2mm

export const SHELL_PRESETS = [
  { id: 'blank',   label: 'Blank Canvas',        widthFt: 0,  depthFt: 0,  withOpenings: false },
  { id: 'cabin',   label: '16′ × 24′ Cabin',     widthFt: 24, depthFt: 16, withOpenings: true  },
  { id: 'starter', label: '24′ × 24′ Starter',   widthFt: 24, depthFt: 24, withOpenings: true  },
  { id: 'ecohome', label: '24′ × 32′ Eco Home',  widthFt: 32, depthFt: 24, withOpenings: true  },
  { id: 'custom',  label: 'Custom Rectangle…',   widthFt: 24, depthFt: 16, withOpenings: true  },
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
