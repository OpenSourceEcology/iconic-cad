// =====================================================
// SPATIAL — PURE spatial analysis for the 2D home designer.
// Computes footprint dimensions, living area (sq ft), open/unconnected wall
// endpoints (to explain why an enclosure gate is still locked), interior rooms,
// and an L1 exterior silhouette signature for smart foundation invalidation.
// =====================================================
import { getModuleBBox, isHorizontal } from './geometry.js';
import { computeRegion, REGION_CELL_MM } from './region.js';
import { IN_TO_MM } from './constants.js';

const FT_TO_MM = 12 * IN_TO_MM;
const MM2_TO_SQFT = 1 / (FT_TO_MM * FT_TO_MM);

// Per-level caches invalidated on model changes so draw2d() on mousemove never
// re-runs flood-fills or endpoint scans.
let _roomsCache = new Map();
let _openCache = new Map();

export function invalidateSpatial() {
  _roomsCache.clear();
  _openCache.clear();
}

export function roomsForLevel(entities, level = 'L1') {
  if (!_roomsCache.has(level)) _roomsCache.set(level, detectRooms(entities, level));
  return _roomsCache.get(level);
}

export function openEndpointsForLevel(entities, level = 'L1') {
  if (!_openCache.has(level)) _openCache.set(level, openEndpoints(entities, level));
  return _openCache.get(level);
}

// Overall exterior wall bounding box for a given level.
export function footprintDimensions(entities, level = 'L1') {
  const walls = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === level);
  if (!walls.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const w of walls) {
    const bb = getModuleBBox(w.mod, w.dir);
    minX = Math.min(minX, w.x_mm);
    minY = Math.min(minY, w.y_mm);
    maxX = Math.max(maxX, w.x_mm + bb.w);
    maxY = Math.max(maxY, w.y_mm + bb.h);
  }
  const width_mm = maxX - minX;
  const depth_mm = maxY - minY;
  return {
    minX, minY, maxX, maxY,
    width_mm, depth_mm,
    width_ft: width_mm / FT_TO_MM,
    depth_ft: depth_mm / FT_TO_MM,
  };
}

// Compute enclosed floor area from a region object (from region.js).
export function enclosedStats(region) {
  if (!region || !region.isEnclosed) {
    return { isEnclosed: false, area_mm2: 0, sqFt: 0, sqM: 0 };
  }
  const area_mm2 = region.rects.reduce((s, r) => s + r.w_mm * r.h_mm, 0);
  return {
    isEnclosed: true,
    area_mm2,
    sqFt: area_mm2 * MM2_TO_SQFT,
    sqM: area_mm2 / 1e6,
  };
}

// Total enclosed net living area across all levels (matches 2D room labels).
export function totalLivingSqFt(entities, stories = 1) {
  const sumRooms = (lvl) => {
    const rms = detectRooms(entities, lvl);
    if (rms.length) return rms.reduce((s, r) => s + r.sqFt, 0);
    return enclosedStats(computeRegion(entities.filter(e => (e.level || 'L1') === lvl))).sqFt;
  };
  let sqFt = sumRooms('L1');
  if (stories === 2) sqFt += sumRooms('L2');
  return sqFt;
}

// Find unconnected exterior wall ends on a level.
// Each exterior wall has two ends (along its run axis); an end is "connected"
// if another exterior wall's expanded bounding box overlaps that end point
// (within tolerance). Returning open endpoints lets the 2D canvas highlight
// exact gaps keeping the shell from closing.
export function openEndpoints(entities, level = 'L1') {
  const walls = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === level);
  if (walls.length === 0) return [];
  const boxes = walls.map(w => {
    const bb = getModuleBBox(w.mod, w.dir);
    return { id: w.id, x0: w.x_mm, y0: w.y_mm, x1: w.x_mm + bb.w, y1: w.y_mm + bb.h, horiz: isHorizontal(w.dir) };
  });
  const tol = 20; // mm tolerance for corner/end contact
  const open = [];
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    // Each wall end has two corners (inner & outer face) and a midpoint.
    // An end is connected if any of its corners touches another exterior wall.
    const ends = b.horiz
      ? [
          { mid: { x: b.x0, y: (b.y0 + b.y1) / 2 }, pts: [{ x: b.x0, y: b.y0 }, { x: b.x0, y: b.y1 }] },
          { mid: { x: b.x1, y: (b.y0 + b.y1) / 2 }, pts: [{ x: b.x1, y: b.y0 }, { x: b.x1, y: b.y1 }] },
        ]
      : [
          { mid: { x: (b.x0 + b.x1) / 2, y: b.y0 }, pts: [{ x: b.x0, y: b.y0 }, { x: b.x1, y: b.y0 }] },
          { mid: { x: (b.x0 + b.x1) / 2, y: b.y1 }, pts: [{ x: b.x0, y: b.y1 }, { x: b.x1, y: b.y1 }] },
        ];
    for (const end of ends) {
      let connected = false;
      for (let j = 0; j < boxes.length && !connected; j++) {
        if (i === j) continue;
        const o = boxes[j];
        for (const pt of end.pts) {
          if (pt.x >= o.x0 - tol && pt.x <= o.x1 + tol && pt.y >= o.y0 - tol && pt.y <= o.y1 + tol) {
            connected = true;
            break;
          }
        }
      }
      if (!connected) open.push(end.mid);
    }
  }
  return open;
}

// Detect distinct interior rooms on an enclosed level by treating BOTH exterior
// walls and interior partition walls as barriers on a 3" occupancy grid, then
// flood-filling connected interior components.
export function detectRooms(entities, level = 'L1', cell_mm = REGION_CELL_MM) {
  const levelEnts = entities.filter(e => (e.level || 'L1') === level && (e.kind === 'wall' || e.kind === 'iwall'));
  const extWalls = levelEnts.filter(e => e.kind === 'wall');
  if (!extWalls.length) return [];

  const region = computeRegion(extWalls, cell_mm);
  if (!region.isEnclosed || !region.cells) return [];

  const { originX, originY, cols, rows } = region.cells;
  const grid = new Uint8Array(cols * rows); // 0=empty, 1=wall, 2=outside
  const at = (cx, cy) => cy * cols + cx;

  // Rasterize walls by cell center so exact-grid clear spans never lose a 3" cell.
  for (const e of levelEnts) {
    const bb = getModuleBBox(e.mod, e.dir);
    const x0 = e.x_mm, x1 = e.x_mm + bb.w;
    const y0 = e.y_mm, y1 = e.y_mm + bb.h;
    const cx0 = Math.max(0, Math.floor((x0 - originX) / cell_mm));
    const cx1 = Math.min(cols - 1, Math.floor((x1 - originX) / cell_mm));
    const cy0 = Math.max(0, Math.floor((y0 - originY) / cell_mm));
    const cy1 = Math.min(rows - 1, Math.floor((y1 - originY) / cell_mm));
    for (let cy = cy0; cy <= cy1; cy++) {
      const wy = originY + (cy + 0.5) * cell_mm;
      if (wy < y0 || wy > y1) continue;
      for (let cx = cx0; cx <= cx1; cx++) {
        const wx = originX + (cx + 0.5) * cell_mm;
        if (wx >= x0 && wx <= x1) grid[at(cx, cy)] = 1;
      }
    }
  }

  // Flood outside from border ring
  const stack = [];
  const push = (cx, cy) => {
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return;
    const i = at(cx, cy);
    if (grid[i] === 0) { grid[i] = 2; stack.push(i); }
  };
  for (let cx = 0; cx < cols; cx++) { push(cx, 0); push(cx, rows - 1); }
  for (let cy = 0; cy < rows; cy++) { push(0, cy); push(cols - 1, cy); }
  while (stack.length) {
    const i = stack.pop();
    const cx = i % cols, cy = (i / cols) | 0;
    push(cx + 1, cy); push(cx - 1, cy); push(cx, cy + 1); push(cx, cy - 1);
  }

  // Connected components of remaining interior cells (grid === 0)
  const rooms = [];
  const labels = new Uint32Array(grid.length);
  let roomIdx = 0;
  for (let sy = 0; sy < rows; sy++) {
    for (let sx = 0; sx < cols; sx++) {
      if (grid[at(sx, sy)] !== 0) continue;
      const members = [];
      const comp = [at(sx, sy)];
      grid[at(sx, sy)] = 3;
      let count = 0, sumX = 0, sumY = 0;
      let minCx = sx, maxCx = sx, minCy = sy, maxCy = sy;
      while (comp.length) {
        const i = comp.pop();
        members.push(i);
        const cx = i % cols, cy = (i / cols) | 0;
        count++;
        sumX += originX + (cx + 0.5) * cell_mm;
        sumY += originY + (cy + 0.5) * cell_mm;
        if (cx < minCx) minCx = cx;
        if (cx > maxCx) maxCx = cx;
        if (cy < minCy) minCy = cy;
        if (cy > maxCy) maxCy = cy;
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          if (nx >= 0 && nx < cols && ny >= 0 && ny < rows && grid[at(nx, ny)] === 0) {
            grid[at(nx, ny)] = 3;
            comp.push(at(nx, ny));
          }
        }
      }
      const area_mm2 = count * cell_mm * cell_mm;
      const sqFt = area_mm2 * MM2_TO_SQFT;
      if (sqFt < 6) continue; // ignore tiny slivers
      const width_ft = ((maxCx - minCx + 1) * cell_mm) / FT_TO_MM;
      const depth_ft = ((maxCy - minCy + 1) * cell_mm) / FT_TO_MM;
      const minX_mm = originX + minCx * cell_mm;
      const maxX_mm = originX + (maxCx + 1) * cell_mm;
      const minY_mm = originY + minCy * cell_mm;
      const maxY_mm = originY + (maxCy + 1) * cell_mm;
      roomIdx++;
      // Label the actual footprint, including irregular rooms.
      for (const i of members) labels[i] = roomIdx;
      rooms.push({
        id: `room_${level}_${roomIdx}`,
        cx_mm: sumX / count,
        cy_mm: sumY / count,
        minX_mm, maxX_mm, minY_mm, maxY_mm,
        width_ft,
        depth_ft,
        sqFt,
      });
    }
  }
  function roomAt(x, y) {
    const col = Math.floor((x - originX) / cell_mm), row = Math.floor((y - originY) / cell_mm);
    if (col >= 0 && col < cols && row >= 0 && row < rows) return rooms[labels[at(col, row)] - 1];
  }
  for (const room of rooms) Object.assign(room, { neighbors: [], entry: false, reachable: false });
  for (const e of levelEnts) {
    if (!['door','double_door','sliding'].includes(e.mod.aperture?.type)) continue;
    const {w, h} = getModuleBBox(e.mod, e.dir);
    const x = e.x_mm + w / 2, y = e.y_mm + h / 2;
    const dx = isHorizontal(e.dir) ? 0 : w / 2 + cell_mm;
    const dy = isHorizontal(e.dir) ? h / 2 + cell_mm : 0;
    const a = roomAt(x - dx, y - dy), b = roomAt(x + dx, y + dy);
    if (e.kind === 'wall' && !!a !== !!b) (a || b).entry = true;
    if (e.kind === 'iwall' && a && b && a !== b) {
      a.neighbors.push(b.id);
      b.neighbors.push(a.id);
    }
  }
  const byId = new Map(rooms.map(r => [r.id, r]));
  const queue = rooms.filter(r => r.entry);
  while (queue.length) {
    const r = queue.pop();
    if (r.reachable) continue;
    r.reachable = true;
    for (const id of r.neighbors) queue.push(byId.get(id));
  }
  const uses = { kitchen_run:'Kitchen', kitchen_island:'Kitchen', bath_tub:'Bathroom',
    toilet_vanity:'Bathroom', queen_bed:'Bedroom', twin_bed:'Bedroom', sofa:'Living room', desk:'Study' };
  for (const e of entities) {
    if (e.kind !== 'fixture' || (e.level || 'L1') !== level || !e.mod) continue;
    const {w, h} = getModuleBBox(e.mod, e.dir);
    const room = roomAt(e.x_mm + w / 2, e.y_mm + h / 2);
    const use = uses[e.fixtureType];
    if (room && use && !room.use) room.use = use;
  }
  return rooms;
}

// Stable spatial key for persisting a custom room name (rounded to ~1ft grid).
export function roomNameKey(level, room) {
  return `${level}:${Math.round(room.cx_mm / 300)},${Math.round(room.cy_mm / 300)}`;
}

// Find the enclosed room containing a world (x_mm, y_mm) point.
export function findRoomAt(entities, level, x_mm, y_mm) {
  const rooms = detectRooms(entities, level);
  // Prefer smallest bounding box containing the point (handles L-shaped rooms cleanly).
  const hits = rooms.filter(r => x_mm >= r.minX_mm && x_mm <= r.maxX_mm && y_mm >= r.minY_mm && y_mm <= r.maxY_mm);
  if (!hits.length) return null;
  hits.sort((a, b) => a.sqFt - b.sqFt);
  return hits[0];
}

// Deterministic fingerprint of the L1 exterior wall footprint.
// Used by trades.js so swapping a window, adding an interior wall, or editing
// Level 2 does NOT destroy an already-generated foundation.
export function silhouetteKey(entities) {
  const l1Ext = entities
    .filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1')
    .map(e => {
      const bb = getModuleBBox(e.mod, e.dir);
      return [
        Math.round(e.x_mm),
        Math.round(e.y_mm),
        Math.round(bb.w),
        Math.round(bb.h),
      ].join(',');
    })
    .sort();
  return l1Ext.join('|');
}

// Format feet as e.g. `24′-0″` or `12′-6″`
export function fmtFtIn(ft) {
  const totalIn = Math.round(ft * 12);
  const f = Math.floor(totalIn / 12);
  const i = totalIn - f * 12;
  return i === 0 ? `${f}′` : `${f}′-${i}″`;
}
