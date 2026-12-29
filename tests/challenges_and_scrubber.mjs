import assert from 'node:assert/strict';
import { ALL_MODULES } from '../web/js/constants.js';
import { FLAW_CHALLENGES, findFlawChallenge, evaluateFreeMission, resolveVillageUrl } from '../web/js/challenges.js';
import { buildAssemblySteps } from '../web/js/assembly_steps.js';
import { generateRectShell } from '../web/js/shells.js';

function hydrate(raw) {
  return raw.entities.map(e => ({ ...e, mod: ALL_MODULES.find(m => m.id === e.mod) }));
}

// 1. All 3 flaw challenges start with uncompleted items
for (const ch of FLAW_CHALLENGES) {
  const data = ch.buildData();
  const ents = hydrate(data);
  const res = ch.evaluate(ents, data.project);
  assert.ok(res.length >= 3, `${ch.id} should have >=3 checklist items`);
  assert.ok(res.some(r => !r.done), `${ch.id} must start flawed (at least one incomplete check)`);
}

// 2. Clean enclosed shell with openings passes open_shell & no_egress challenges
const goodShell = generateRectShell({ widthFt: 20, depthFt: 16, withOpenings: true });
const openRes = findFlawChallenge('open_shell').evaluate(goodShell, { northDeg: 0 });
assert.ok(openRes.every(r => r.done), 'Enclosed shell with door + south window should pass open_shell');
const egressRes = findFlawChallenge('no_egress').evaluate(goodShell, { northDeg: 0 });
assert.ok(egressRes.every(r => r.done), 'Enclosed shell with door + 2+ windows should pass no_egress');

// 3. Free mission evaluation
const freeRes = evaluateFreeMission(goodShell, { northDeg: 0 });
assert.equal(freeRes.find(r => r.id === 'shell').done, true);
assert.equal(freeRes.find(r => r.id === 'door').done, true);
assert.equal(freeRes.find(r => r.id === 'south_win').done, true);
assert.equal(freeRes.find(r => r.id === 'foundation').done, false);

// 4. Assembly scrubber steps for plain wall vs window wall
const plainWall = ALL_MODULES.find(m => m.id === 'wall_4x8_2x6_16oc');
const winWall = ALL_MODULES.find(m => m.id === 'window_4x8_2x6_36x48');
const plainSteps = buildAssemblySteps(plainWall).map(s => s.id);
const winSteps = buildAssemblySteps(winWall).map(s => s.id);
assert.deepEqual(plainSteps, ['bottom_plate', 'studs', 'top_plates', 'sheathing', 'fasteners']);
assert.ok(winSteps.includes('opening_frame') && winSteps.includes('header'), 'Window wall must include opening_frame & header');
assert.equal(winSteps[0], 'bottom_plate');
assert.equal(winSteps[winSteps.length - 1], 'fasteners');

// 5. Village URL resolution
assert.equal(resolveVillageUrl('?villageUrl=https://example.com/v.html', 'http://localhost:8080/'), 'https://example.com/v.html');
assert.equal(resolveVillageUrl('', 'http://127.0.0.1:8080/'), 'http://127.0.0.1:4173/village.html');

console.log('PASS challenges_and_scrubber: all 5 assertions passed');
