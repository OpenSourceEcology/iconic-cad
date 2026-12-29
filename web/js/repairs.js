import { ALL_MODULES } from './constants.js';
import { getModuleBBox, isHorizontal } from './geometry.js';
import { openEndpoints, detectRooms } from './spatial.js';
import { computeRegion } from './region.js';
import { southWallDir } from './advisor.js';
import { placedWallEntity } from './placement.js';

export function canSwap(entities, target, mod) {
  if (!target?.mod || !mod || mod.fixture || target.mod.id === mod.id) return false;
  if (!!target.mod.interior !== !!mod.interior ||
      Math.abs(target.mod.width_mm - mod.width_mm) > 2 ||
      Math.abs(target.mod.depth_mm - mod.depth_mm) > 1) return false;
  if (!mod.aperture) return true;
  if (mod.interior) return Array.isArray(target.connections) && target.connections.length > 0;
  return !entities.some(e => e.kind === 'iwall' && e.level === target.level &&
    Array.isArray(e.connections) && e.connections.some(c => c.target_id === target.id));
}

// Only extend existing runs along their original axis. Test the shortest
// closures first. A missing corner can require panels from both exposed ends.
function bridge(walls) {
  const ends = openEndpoints(walls);
  if (ends.length !== 2) return;
  const runs = [[],[]];
  const rect = p => ({x:p.x_mm,y:p.y_mm,...getModuleBBox(p.mod,p.dir)});
  const overlap = (a,b) => Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x) > .1 &&
    Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y) > .1;
  const existing = walls.map(rect);
  for (const w of walls) {
    const horizontal = isHorizontal(w.dir);
    const {w:width,h:depth} = rect(w);
    const mod = ALL_MODULES.find(m => !m.interior && !m.aperture &&
      m.width_mm === w.mod.width_mm && m.height_mm === w.mod.height_mm &&
      m.depth_mm === w.mod.depth_mm && (!w.mod.stud_spacing_mm || m.stud_spacing_mm === w.mod.stud_spacing_mm));
    if (!mod) continue;
    for (const sign of [-1,1]) {
      const dx = horizontal ? sign * width : 0, dy = horizontal ? 0 : sign * depth;
      const x = w.x_mm + (width + dx)/2, y = w.y_mm + (depth + dy)/2;
      const index = ends.findIndex(p => Math.hypot(p.x-x,p.y-y) < 1);
      if (index < 0) continue;
      const other = ends[1-index];
      const distance = sign * (horizontal ? other.x-x : other.y-y);
      const count = Math.round(distance/mod.width_mm);
      if (count < 1 || count > 24) continue;
      for (let i=1; i<=count; i++) {
        const p = placedWallEntity({mod,dir:w.dir,x_mm:w.x_mm+i*dx,y_mm:w.y_mm+i*dy});
        const box = rect(p);
        if (existing.some(b => overlap(b,box))) break;
        runs[index].push(p);
      }
    }
  }
  const [a,b] = runs;
  const options = [a,b];
  if (a.length && b.length && isHorizontal(a[0].dir)!==isHorizontal(b[0].dir) &&
      !a.some(p=>b.some(q=>overlap(rect(p),rect(q))))) options.push([...a,...b]);
  for (const panels of options.sort((p,q)=>p.length-q.length)) {
    if (!panels.length) continue;
    const test = [...walls,...panels];
    if (!openEndpoints(test).length && computeRegion(test).isEnclosed) return {panel:panels[0],panels};
  }
}

export function suggestRepair(entities, project, goal) {
  if (project.system && project.system !== 'seh') return;
  const walls = entities.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
  if (['shell','shell_ok','close_shell'].includes(goal)) return bridge(walls);
  const interior = goal === 'fix_idoor';
  const type = { door:'door', add_door:'door', entry_door:'door', fix_idoor:'door',
    south_win:'window', south_solar:'window', two_windows:'window', fix_oc:'spacing' }[goal];
  if (!type) return;
  const south = southWallDir(project.northDeg);
  const before = interior ? detectRooms(entities) : [];
  const candidates = interior ? entities.filter(e => e.kind === 'iwall' && e.level === 'L1') : walls;
  if (type === 'window') candidates.sort((a,b) => Number(b.dir === south)-Number(a.dir === south));
  for (const target of candidates) {
    if (target.mod.aperture || target.props?.assembly) continue;
    if (goal.startsWith('south') && target.dir !== south) continue;
    const mod = ALL_MODULES.find(m => (type === 'spacing' ? m.id === 'wall_4x8_2x6_16oc' :
      m.aperture?.type === type) && m.height_mm === target.mod.height_mm && canSwap(entities,target,m));
    if (!mod) continue;
    const panel = {...target, mod};
    if (interior) {
      const after = detectRooms(entities.map(e => e === target ? panel : e));
      if (after.filter(r => r.reachable).length <= before.filter(r => r.reachable).length) continue;
    }
    return {target, panel};
  }
}
