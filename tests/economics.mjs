import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimateWork, matches, measureBuild, parseBrief, poolCuts, starters } from '../web/js/economics.js';
import { computeTotalCost, getCatalog, loadPricing } from '../web/js/bom.js';
import { enumerateMembers } from '../web/js/members.js';
import { IN_TO_MM } from '../web/js/constants.js';
import { serializeDoc } from '../web/js/serialize.js';
import { applyLoadedData } from '../web/js/load.js';
import { doc } from '../web/js/state.js';

const fetchBefore = globalThis.fetch;
try {
  globalThis.fetch = async path => ({json: async () => JSON.parse(readFileSync(new URL('../web/' + path, import.meta.url)))});
  await loadPricing();
} finally {
  globalThis.fetch = fetchBefore;
}
const catalog = getCatalog();
const plans = starters(catalog);
assert.equal(plans.length, 35);
const settings = { hours: 2, rate: 10, budget: 10000, days: 5, crew: 4 };
const funded = matches(plans, settings, 'plans');
assert.equal(funded.length, 3);
assert.equal(funded[0].id, 'seh4_2story');
assert.equal(matches(plans, {...settings, days: 1}, 'plans').length, 0);
assert.equal(matches(plans, {...settings, budget: 1}, 'all').length, 0);
const shells = matches(plans, settings, 'shells');
assert.ok(shells.every((c,i) => c.id === 'custom' && (!i || c.metrics.area <= shells[i-1].metrics.area)));
for (const { plan, metrics } of plans) {
  const {entities, stories} = plan;
  const work = estimateWork(metrics, settings);
  assert.equal(work.total, Math.round(computeTotalCost(entities, catalog)*100)/100 + metrics.panels * 20);
  assert.equal(work.duration, Math.ceil(metrics.panels/16));
  assert.ok(metrics.area > 0);
  assert.equal(estimateWork(measureBuild(entities,stories,{},plan), settings).fits, false);
  applyLoadedData(serializeDoc({ version:2, units:'mm', entities, project:{system:'seh',stories,roomNames:plan.roomNames} }));
  assert.deepEqual(measureBuild(doc.entities, doc.project.stories, catalog, doc.project), metrics);
}
const home = plans.find(p => p.id === 'ecohome');
const entities = home.plan.entities;
const expected = [];
for (const e of entities.filter(e => ['wall','iwall'].includes(e.kind))) {
  for (const member of enumerateMembers(e.mod)) {
    if (member.role === 'sheathing') continue;
    for (let i=0; i<(member.plies || 1); ++i) expected.push([member.nominal, member.length_mm / IN_TO_MM]);
  }
}
const { boards } = poolCuts(entities,catalog);
assert.ok(boards.length < home.metrics.boards);
for (const b of boards) {
  const used = b.cuts.reduce((a,c) => a+c,0) + (b.cuts.length - 1) / 8;
  assert.ok(used <= b.length + 1e-6);
  assert.ok(Math.abs(b.used - used) < 1e-6);
}
assert.deepEqual(boards.flatMap(b => b.cuts.map(cut => [b.nominal, cut])).sort(), expected.sort());
assert.ok(poolCuts(entities,{}).error);
console.log('PASS wall budget, starter constraints, BOM parity, editable plans and cutting patterns');
const brief = parseBrief('I have $35,000, four volunteers and three weeks for a two-bedroom home with a greenhouse');
assert.deepEqual(brief, { budget:35000, crew:4, days:15, beds:2, green:1 });
assert.deepEqual(parseBrief('$40k, 8 days, no greenhouse'),{ budget:40000, days:8, green:0 });
const all = {...settings,...brief, whole:1, rate:0, concrete:742, insulation:0.85,
  roof:6, floor:4, opening:250, finish:12, growing:900, site:0, extraHours:0.25};
const grow = matches(plans,all,'plans');
assert.equal(grow.length,3);
for (const option of grow) {
  const w = option.work;
  assert.ok(w.bedrooms === 2 && w.greenhouse && w.duration <= 15 && w.total <= 35000);
  assert.equal(w.costs.growing,900);
  const links = option.plan.entities.flatMap(e => e.connections || []);
  assert.equal(links.length,5);
  for (const c of links) {
    const host = option.plan.entities.find(e => e.id === c.target_id);
    assert.equal(host.kind,'wall');
    assert.equal(host.dir, c.contact_x_mm < 160 ? 'west' : c.contact_y_mm < 160 ? 'north' : 'south');
  }
  assert.ok(w.costs.roof > 0 && w.costs.foundation > 0);
  assert.equal(new Set(option.plan.entities.map(e => e.id)).size, option.plan.entities.length);
}
assert.equal(matches(plans,{...all,beds:3},'plans').length,0);
assert.equal(matches(plans,{...all,extraHours:1},'plans').length,0);
assert.equal(matches(plans,{...all,site:15000},'plans').length,0);
const upper = plans.find(p => p.id === 'seh4_2story');
assert.ok(estimateWork(upper.metrics,all).costs.floor > 0);
const fnd = { kind:'foundation',params:{slab_thickness_mm:250,beam_w_mm:305,beam_d_mm:457,skirt_depth_mm:750} };
const heavier = measureBuild([...entities,fnd],1,catalog,{ roof:{style:'gable',pitch:12} });
assert.ok(heavier.existing && heavier.concrete > home.metrics.concrete && heavier.roofArea > home.metrics.roofArea);
assert.ok(estimateWork(measureBuild(entities.slice(1),1,catalog),all).partial);
console.log('PASS brief, greenhouse alternatives, bedroom constraints, slab, roof, deck and incomplete shells');
