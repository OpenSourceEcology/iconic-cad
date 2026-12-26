/** The SEH4 double door and garage walls must match the house model piece by piece. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HOUSE_DOOR_MODULES, IN_TO_MM } from '../web/js/constants.js';
import { enumerateMembers } from '../web/js/members.js';
import { openingOf } from '../web/js/designs.js';

const model = JSON.parse(readFileSync(new URL('./fixtures/seh4_door_walls.json', import.meta.url), 'utf8'));
const inch = mm => Math.round(mm / IN_TO_MM * 1000) / 1000;
const HEADER_FACES = [0, 1.5, 4]; // the three boards: two together outside, one flush inside
const text = boxes => boxes.map(b => b.map(v => Math.round(v * 1000) / 1000).join(' ')).sort();

for (const mod of HOUSE_DOOR_MODULES) {
  const members = enumerateMembers(mod);
  const boxes = members.filter(m => m.role !== 'sheathing').flatMap(m => {
    const [x, z, w, h] = [m.x_mm, m.z_mm, m.w_mm, m.h_mm].map(inch);
    if (m.role === 'header') return HEADER_FACES.slice(0, m.plies).map(y => [x, y, z, w, 1.5, h]);
    return [[x, m.d_mm === undefined ? 0 : inch(m.y_mm), z, w, m.d_mm === undefined ? 5.5 : inch(m.d_mm), h]];
  });
  assert.deepEqual(text(boxes), text(model[mod.id]), `${mod.id}: pieces match the house model`);
  const ro = openingOf(members);
  assert.deepEqual([inch(ro.x1 - ro.x0), inch(ro.z1)], [mod.aperture.ro_w_in, mod.aperture.ro_h_in], `${mod.id}: opening`);
}
console.log('2 house walls match the Seed Eco-Home 4 model');
