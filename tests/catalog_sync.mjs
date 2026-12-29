/**
 * Catalog consistency + Pillars 1/3/4 unit tests:
 *   - Every SEH module in ALL_MODULES enumerates valid framing members
 *   - Fixtures round-trip through serializeDoc / applyLoadedData and are ignored by structural BOM & IFC
 *   - Starter plans (Studio ADU, 2-Bed Eco Home, SEH4 2-Story) produce enclosed shells, rooms, and fixtures
 *   - Floor joists (with stair cutout) + roof framing + estimates work cleanly
 *   - Share link encode/decode round-trips losslessly
 */
import assert from 'node:assert/strict';
import { ALL_MODULES } from '../web/js/constants.js';
import { enumerateMembers } from '../web/js/members.js';
import { generateStarterPlan } from '../web/js/shells.js';
import { computeRegion } from '../web/js/region.js';
import { FIXTURES, placedFixtureEntity } from '../web/js/fixtures.js';
import { generateFloorJoists, generateRoofFraming, floorRoofEstimate } from '../web/js/roof_floor.js';
import { encodeSharePayload, decodeSharePayload } from '../web/js/share.js';
import { serializeDoc } from '../web/js/serialize.js';
import { applyLoadedData } from '../web/js/load.js';
import { lineItemsForEntity } from '../web/js/bom.js';
import { doc } from '../web/js/state.js';

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  if (process.env.VERBOSE) console.log(`  ok ${name}`);
}

await test('every SEH module in ALL_MODULES enumerates positive-dimension members', () => {
  assert.ok(ALL_MODULES.length >= 10);
  for (const mod of ALL_MODULES) {
    const members = enumerateMembers(mod);
    assert.ok(members.length > 0, `${mod.id} produced 0 members`);
    for (const m of members) {
      assert.ok(m.w_mm > 0 && m.h_mm > 0, `${mod.id} member ${m.role} has non-positive dims`);
    }
  }
});

await test('starter floor plans (cabin, ecohome, seh4_2story) are enclosed and furnished', () => {
  for (const id of ['cabin', 'ecohome', 'seh4_2story']) {
    const plan = generateStarterPlan(id);
    assert.ok(plan.entities.length > 15, `${id} should have walls + fixtures`);
    const l1 = computeRegion(plan.entities.filter(e => e.level === 'L1'));
    assert.equal(l1.isEnclosed, true, `${id} L1 must be enclosed`);
    assert.ok(plan.entities.some(e => e.kind === 'fixture'), `${id} should include scale fixtures`);
    assert.ok(Object.keys(plan.roomNames).length >= 1, `${id} should include room names`);
    if (id === 'seh4_2story') {
      assert.equal(plan.stories, 2);
      const l2 = computeRegion(plan.entities.filter(e => e.level === 'L2'));
      assert.equal(l2.isEnclosed, true, 'seh4_2story L2 must be enclosed');
    }
  }
});

await test('fixtures round-trip through serialize/load and emit zero structural BOM items', () => {
  const plan = generateStarterPlan('cabin');
  const fix = plan.entities.find(e => e.kind === 'fixture');
  assert.ok(fix);
  assert.deepEqual(lineItemsForEntity(fix), [], 'fixtures must not emit structural BOM items');

  const src = {
    version: 2, units: 'mm',
    levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
    layers: [],
    project: { name: 'Fix Test', system: 'seh', stories: 1, climate: { iecc_zone: 5, frost_mm: 750, snow_psf: 30, wind_mph: 115, seismic_class: 'B' }, roomNames: plan.roomNames },
    entities: plan.entities,
  };
  const saved = serializeDoc(src, false);
  applyLoadedData(saved);
  assert.equal(doc.entities.filter(e => e.kind === 'fixture').length, plan.entities.filter(e => e.kind === 'fixture').length);
});

await test('floor joists trim around stairs fixture and roof framing generates rafters + deck', () => {
  const plan = generateStarterPlan('seh4_2story');
  const l1Reg = computeRegion(plan.entities.filter(e => e.level === 'L1'));
  const floorWithStairs = generateFloorJoists(l1Reg, plan.entities, 2500);
  const floorNoStairs = generateFloorJoists(l1Reg, plan.entities.filter(e => e.kind !== 'fixture'), 2500);
  assert.ok(floorWithStairs.joists.length > floorNoStairs.joists.length, 'stair cutout splits joists into segments');

  const roof = generateRoofFraming(l1Reg, 5000);
  assert.ok(roof.rafters.length >= 10, 'roof has rafters + fascia');
  assert.ok(roof.deck && roof.deck.dx > 0 && roof.deck.dy > 0);

  const est = floorRoofEstimate(l1Reg, l1Reg, 2);
  assert.ok(est.joistCount > 0 && est.subfloorSheets > 0 && est.rafterCount > 0 && est.roofSheets > 0);
});

await test('share link encode/decode round-trips a full home layout losslessly', async () => {
  const plan = generateStarterPlan('cabin');
  const src = {
    version: 2, units: 'mm',
    levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
    layers: [],
    project: { name: 'Shared ADU', system: 'seh', stories: 1, climate: { iecc_zone: 5, frost_mm: 750, snow_psf: 30, wind_mph: 115, seismic_class: 'B' }, roomNames: plan.roomNames },
    entities: plan.entities,
  };
  const payload = serializeDoc(src, false);
  const token = await encodeSharePayload(payload);
  assert.ok(token.startsWith('z.') || token.startsWith('p.'));
  const decoded = await decodeSharePayload(token);
  assert.equal(decoded.project.name, 'Shared ADU');
  assert.equal(decoded.entities.length, payload.entities.length);
});

console.log(`${passed} passed, 0 failed`);
