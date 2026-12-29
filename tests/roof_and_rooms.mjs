import {buildIfc} from '../web/js/ifc.js';
import {roofPieces} from '../web/js/roof_export.js';
import assert from 'node:assert/strict';
import { generateRectShell } from '../web/js/shells.js';
import { computeRegion } from '../web/js/region.js';
import { floorRoofEstimate, generateRoofFraming, roofOptions } from '../web/js/roof_floor.js';
import { detectRooms } from '../web/js/spatial.js';
import { doc } from '../web/js/state.js';
import { applyLoadedData } from '../web/js/load.js';
import { serializeDoc } from '../web/js/serialize.js';
import { findFlawChallenge } from '../web/js/challenges.js';
import { suggestRepair } from '../web/js/repairs.js';
import { FIXTURES } from '../web/js/fixtures.js';

const region = computeRegion(generateRectShell({widthFt:24, depthFt:20, withOpenings:true}));
const flat = {style:'flat',pitch:8}, shed = {style:'shed',pitch:6}, gable = {style:'gable',pitch:6};
const roof = options => generateRoofFraming(region,2500,options);
assert.equal(roof(flat).rise,0);
assert.equal(roof(gable).decks.length,2);
assert.equal(roof(gable).decks[0].angle,-roof(gable).decks[1].angle);
assert.equal(roof(gable).rise*2,roof(shed).rise);
assert.equal(roof(gable).deck.dy*2,roof(shed).deck.dy);
assert.ok(floorRoofEstimate(region,region,1,flat).roofSheets < floorRoofEstimate(region,region,1,gable).roofSheets);
assert.deepEqual(roofOptions({style:'invalid',pitch:50}),{style:'shed',pitch:12});

const challenge = findFlawChallenge('trapped_room');
applyLoadedData(challenge.buildData());
const rooms = () => detectRooms(doc.entities);
assert.equal(rooms().length,2);
assert.equal(rooms().filter(r=>!r.reachable).length,1);
const repair = suggestRepair(doc.entities,doc.project,'fix_idoor');
repair.target.mod = repair.panel.mod;
assert.ok(rooms().every(r=>r.reachable && r.neighbors.length));
const room = rooms()[0], mod = FIXTURES.find(f=>f.id==='queen_bed');
doc.entities.push({id:'fixture_105',kind:'fixture',fixtureType:mod.id,mod,dir:'north',level:'L1',
  x_mm:room.cx_mm-mod.width_mm/2,y_mm:room.cy_mm-mod.depth_mm/2});
assert.equal(rooms()[0].use,'Bedroom');
doc.project.roof = gable;
const snapshot = serializeDoc(doc);
assert.ok(snapshot.entities.some(e=>e.aperture?.type==='door' && e.height_mm>0));
applyLoadedData({schema:'iconic.builder/1',homeId:'a',village:{customHomes:[{id:'a',source:snapshot}]}});
assert.deepEqual(doc.project.roof,gable);
assert.doesNotMatch(buildIfc(doc),/\.ROOF\./);
assert.equal(buildIfc(doc,{includeRoof:true}).match(/IFCSLAB.*\.ROOF\./g).length,2);
const decks = roofPieces(doc,0,0).filter(p=>!p.role);
assert.equal(decks.length,2);
for (const p of decks) {
  const [x,y,z]=p.corner;
  assert.ok(Math.abs(x+p.dx/2-p.cx)<1e-6);
  assert.ok(Math.abs(y+(p.c*p.dy-p.s*p.dz)/2+p.cy)<1e-6);
  assert.ok(Math.abs(z+(p.s*p.dy+p.c*p.dz)/2-p.cz)<1e-6);
}
assert.throws(()=>roofPieces({entities:[]},0,0),/perimeter/);
assert.equal(doc.project.challenge,'trapped_room');
assert.throws(()=>applyLoadedData({schema:'iconic.builder/1'}),/No selected CAD home/);
assert.equal(rooms().length,2);
console.log('Roof shape, estimates, room circulation, fixtures and project round trip passed.');

const plain = generateRectShell({widthFt:24, depthFt:20, withOpenings:false});
for (const scenario of ['corner','straight']) {
  const missing = plain.filter(e=>e.dir==='north').slice(0,3);
  if (scenario==='corner') missing.push(...plain.filter(e=>e.dir==='west').slice(0,2));
  const remaining = plain.filter(e=>!missing.includes(e));
  const repair = suggestRepair(remaining,{},'shell');
  assert.equal(repair.panels.length,missing.length);
  assert.ok(computeRegion([...remaining,...repair.panels]).isEnclosed);
}
