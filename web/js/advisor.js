// =====================================================
// ADVISOR — PURE design critique, solar/compass sizing, swarm-build crew
// auto-assignment, and horizontal layout mirroring. DOM-free and unit-testable.
// =====================================================
import { computeRegion } from './region.js';
import { detectRooms } from './spatial.js';
import { getModuleBBox } from './geometry.js';
import { IN_TO_MM } from './constants.js';

const FT_TO_MM = 12 * IN_TO_MM;

// Map a lot compass rotation (northDeg: 0=North up, 90=North right, 180=North down, 270=North left)
// to which plan wall direction faces true South.
export function southWallDir(northDeg = 0) {
  const norm = ((Math.round(Number(northDeg) || 0) % 360) + 360) % 360;
  if (norm === 90)  return 'west';
  if (norm === 180) return 'north';
  if (norm === 270) return 'east';
  return 'south';
}

// Run live architectural & OSE framing checks on the current layout.
// Returns array of { severity: 'error'|'warn'|'ok', code, title, detail }.
export function analyzeDesign(entities, project = {}) {
  const checks = [];
  const stories = project.stories || 1;
  const walls = entities.filter(e => e.kind === 'wall' || e.kind === 'iwall');
  const extL1 = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
  if (extL1.length === 0) return checks;

  const l1Region = computeRegion(extL1);
  if (!l1Region.isEnclosed) {
    checks.push({
      severity: 'error',
      code: 'shell_open_l1',
      title: 'Level 1 shell is open',
      detail: 'Close the amber-highlighted exterior wall ends before generating the foundation.',
    });
  } else {
    checks.push({
      severity: 'ok',
      code: 'shell_closed_l1',
      title: 'Level 1 shell enclosed',
      detail: 'Continuous exterior perimeter ready for foundation.',
    });
  }

  // Entry door on L1
  const hasEntryDoor = extL1.some(e => {
    const t = e.mod?.aperture?.type;
    return t === 'door' || t === 'double_door' || t === 'sliding';
  });
  if (!hasEntryDoor) {
    checks.push({
      severity: 'warn',
      code: 'no_entry_door',
      title: 'No exterior entry door on L1',
      detail: 'Swap a 4′ exterior wall for a Door module to add main entry access.',
    });
  }

  // Daylight / windows (count both windows and sliding glass doors)
  const extWindows = extL1.filter(e => e.mod?.aperture?.type === 'window' || e.mod?.aperture?.type === 'sliding');
  if (extWindows.length === 0) {
    checks.push({
      severity: 'warn',
      code: 'no_windows',
      title: 'No windows placed on L1',
      detail: 'Add Window modules for natural daylight, cross-ventilation, and egress.',
    });
  }

  // Partitioned rooms without interior door
  const l1Rooms = l1Region.isEnclosed ? detectRooms(entities, 'L1') : [];
  const hasIntDoor = entities.some(e => e.kind === 'iwall' && (e.level || 'L1') === 'L1' && e.mod?.aperture?.type === 'door');
  if (l1Rooms.length > 1 && (!hasIntDoor || (hasEntryDoor && l1Rooms.some(r => !r.reachable)))) {
    checks.push({
      severity: 'warn',
      code: 'no_interior_door',
      title: `${l1Rooms.filter(r => !r.reachable).length} rooms without a route to an entry`,
      detail: 'Swap an interior wall panel for an Int Door so every room is accessible.',
    });
  }

  // Mixed exterior stud spacing (16" OC + 24" OC)
  const spacings = new Set(
    extL1.filter(e => !e.mod?.aperture && e.mod?.stud_spacing_mm).map(e => Math.round(e.mod.stud_spacing_mm / IN_TO_MM))
  );
  if (spacings.size > 1) {
    checks.push({
      severity: 'warn',
      code: 'mixed_oc',
      title: `Mixed exterior stud spacing (${[...spacings].sort().join('″ & ')}″ OC)`,
      detail: 'Standardizing on one stud spacing simplifies cut lists and sheathing nailing.',
    });
  }

  // 2-story checks: L2 enclosure + stairs fixture
  if (stories === 2) {
    const extL2 = entities.filter(e => e.kind === 'wall' && e.level === 'L2');
    const l2Region = computeRegion(extL2);
    if (!l2Region.isEnclosed) {
      checks.push({
        severity: 'error',
        code: 'shell_open_l2',
        title: 'Level 2 shell is not enclosed',
        detail: 'Switch to LEVEL 2 and close the second-story exterior perimeter.',
      });
    }
    const hasStairs = entities.some(e => e.kind === 'fixture' && e.fixtureType === 'stairs');
    if (!hasStairs) {
      checks.push({
        severity: 'warn',
        code: 'no_stairs',
        title: '2-story build without a Stairs fixture',
        detail: 'Place a Stairs fixture from the Fixtures tab to reserve stairwell clearance and cut L2 joists.',
      });
    }
  }

  // Claim progress info (only if at least one wall is claimed)
  const claimedCount = walls.filter(w => w.owner).length;
  if (claimedCount > 0 && claimedCount < walls.length) {
    checks.push({
      severity: 'ok',
      code: 'partial_claims',
      title: `${claimedCount}/${walls.length} panels claimed by crew`,
      detail: 'Use Auto-Assign Crew or Claim mode to assign the remaining panels.',
    });
  }

  return checks;
}

// Conceptual passive-solar & roof PV sizing estimate.
export function solarEstimate(entities, l1Region, northDeg = 0) {
  if (!l1Region || !l1Region.isEnclosed) return null;
  const southDir = southWallDir(northDeg);
  const extWalls = entities.filter(e => e.kind === 'wall');
  const southWindows = extWalls.filter(e => e.dir === southDir && (e.mod?.aperture?.type === 'window' || e.mod?.aperture?.type === 'sliding')).length;
  const totalWindows = extWalls.filter(e => e.mod?.aperture?.type === 'window' || e.mod?.aperture?.type === 'sliding').length;

  const roofAreaSqFt = l1Region.rects.reduce((s, r) => s + r.w_mm * r.h_mm, 0) / (FT_TO_MM * FT_TO_MM);
  // Assume ~55% usable roof area for 400W panels (~21 sq ft per panel including walkway margins)
  const pvPanels = Math.max(0, Math.floor((roofAreaSqFt * 0.55) / 21));
  const pvKw = Math.round(pvPanels * 0.4 * 10) / 10;
  return { southDir, southWindows, totalWindows, pvPanels, pvKw };
}

// Balanced crew auto-assignment: distributes framing walls evenly across crewNames
// sorted spatially (by level, direction, then position) so each builder owns contiguous runs.
// Returns [{ entity, prevOwner, nextOwner }].
export function autoAssignCrew(entities, crewNames) {
  const names = crewNames.map(s => String(s).trim().slice(0, 60)).filter(Boolean);
  if (!names.length) return [];
  const walls = entities
    .filter(e => e.kind === 'wall' || e.kind === 'iwall')
    .slice()
    .sort((a, b) =>
      String(a.level || 'L1').localeCompare(String(b.level || 'L1')) ||
      String(a.dir || '').localeCompare(String(b.dir || '')) ||
      a.x_mm - b.x_mm || a.y_mm - b.y_mm
    );
  const changes = [];
  const perBuilder = Math.ceil(walls.length / names.length);
  walls.forEach((entity, idx) => {
    const nextOwner = names[Math.min(names.length - 1, Math.floor(idx / perBuilder))];
    const prevOwner = entity.owner || null;
    if (prevOwner !== nextOwner) {
      changes.push({ entity, prevOwner, nextOwner });
    }
  });
  return changes;
}

// Compute horizontal mirror transforms across the exterior wall midpoint.
// When mirroring L1 on a 2-story build, mirrors both L1 and L2 together so L2
// never overhangs L1. Also reflects interior T-junction connection coordinates.
export function computeHorizontalMirror(entities, level = 'L1') {
  const mirrorAllLevels = level === 'L1' && entities.some(e => e.kind !== 'foundation' && e.level === 'L2');
  const targets = entities.filter(e => e.kind !== 'foundation' && (mirrorAllLevels || (e.level || 'L1') === level));
  if (!targets.length) return [];
  // Anchor midX to L1 exterior walls (or active-level walls) so off-center fixtures never shift the shell.
  const anchorWalls = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
  const boundsSrc = anchorWalls.length ? anchorWalls : targets;
  let minX = Infinity, maxX = -Infinity;
  for (const e of boundsSrc) {
    const bb = getModuleBBox(e.mod, e.dir);
    minX = Math.min(minX, e.x_mm);
    maxX = Math.max(maxX, e.x_mm + bb.w);
  }
  const midX = (minX + maxX) / 2;
  const flipDir = d => d === 'east' ? 'west' : (d === 'west' ? 'east' : d);
  return targets.map(entity => {
    const bb = getModuleBBox(entity.mod, entity.dir);
    const nextX = Math.round((2 * midX - (entity.x_mm + bb.w)) * 100) / 100;
    const nextDir = entity.mod?.interior ? entity.dir : flipDir(entity.dir);
    const prevConnections = Array.isArray(entity.connections) ? entity.connections.map(c => ({ ...c })) : [];
    const nextConnections = prevConnections.map(c => ({
      ...c,
      contact_x_mm: typeof c.contact_x_mm === 'number'
        ? Math.round((2 * midX - c.contact_x_mm) * 100) / 100
        : c.contact_x_mm,
    }));
    return { entity, prevX: entity.x_mm, prevDir: entity.dir, nextX, nextDir, prevConnections, nextConnections, midX };
  });
}
