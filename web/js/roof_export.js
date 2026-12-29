// The preview uses centered boxes in Y-up plan coordinates. Both exporters
// need the rotated lower corner, with a separate base elevation per storey.
import {generateRoofFraming, roofOptions} from './roof_floor.js';
import {computeRegion} from './region.js';
import {enumerateMembers} from './members.js';
import {panelHeightMM} from './designs.js';

export function roofPieces(state, minX, minY) {
  const walls = state.entities.filter(e => e.kind === 'wall' || e.kind === 'iwall');
  const level = walls.some(e => e.level === 'L2') ? 'L2' : 'L1';
  const top = walls.filter(e => (e.level || 'L1') === level);
  const region = computeRegion(top);
  if (!region.isEnclosed) throw Error('Close the uppermost exterior perimeter before including the roof.');
  const height = Math.max(...top.map(e => panelHeightMM(enumerateMembers(e.mod)) || e.mod.height_mm));
  const options = roofOptions(state.project?.roof);
  const roof = generateRoofFraming(region,height,options);
  return [...roof.decks, ...roof.rafters].map((p,i) => {
    const s = Math.sin(p.angle), c = Math.cos(p.angle);
    const corner = [p.cx-minX-p.dx/2, minY-p.cy-(c*p.dy-s*p.dz)/2, p.cz-(s*p.dy+c*p.dz)/2];
    return {...p, ...options, level, corner, s, c, name:'Roof_' + (p.role || 'deck') + '_' + (i+1)};
  });
}
