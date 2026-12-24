// The wall module for a spacing, and its framing members under the names the
// package uses for them. Shared by geometry.mjs (CAD) and sheet.mjs (drawing).
import {MODULES, IN_TO_MM} from '../web/js/constants.js';
import {enumerateMembers} from '../web/js/members.js';

export const inches = mm => Number((mm / IN_TO_MM).toFixed(6));

export function namedFraming(spacing) {
  const mod = MODULES.find(m => m.id === 'wall_4x8_2x6_' + spacing + 'oc');
  if (!mod) throw new Error('Unsupported wall configuration.');
  const framing = enumerateMembers(mod).filter(m => m.role !== 'sheathing');
  let top = 0;
  const names = framing.map(m => {
    const x = inches(m.x_mm);
    if (m.role === 'bottom_plate') return 'plate.bottom';
    if (m.role === 'top_plate') return 'plate.top' + (++top);
    if (m.role === 'stud') return x === 0 ? 'stud.left' : inches(m.x_mm + m.w_mm) === 48 ? 'stud.right' : 'stud.at' + x;
    throw new Error('Unrecognized framing member: ' + m.role);
  });
  return {mod, framing, names};
}
