import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Zip from '../web/vendor/jszip.min.mjs';
import { applyLoadedData } from '../web/js/load.js';
import { doc } from '../web/js/state.js';
import { validate, check, propose, schedule, solids, fcstd } from '../web/js/building.js';

const m=validate(JSON.parse(readFileSync('web/data/domus.json','utf8')));
const baseline=JSON.stringify(m);
assert.equal(m.components.length,290);
assert.equal(solids(m).length,280);
assert.equal(schedule(m).split('\r\n').length,291);
assert.equal(m.components.filter(c=>c.family==='column').length,4);
assert.deepEqual(check(m),[]);
const fresh=JSON.stringify(doc);
assert.throws(()=>applyLoadedData(m),/building stud/i);
assert.throws(()=>applyLoadedData({schema:'iconic.reference\/0.1'}),/reference/i);
assert.equal(JSON.stringify(doc),fresh);
assert.throws(()=>validate({...m,components:[...m.components,m.components[0]]}),/duplicate/);
const target=m.components.find(c=>c.id==='L2_raw');
const patch={schema:'iconic.change/1',revision:m.revision,edits:[
  {id:target.id,before:target.box,after:[4250,...target.box.slice(1)],reason:'Test clearance'}
]};
const {next}=propose(m,patch);
assert.equal(solids(next).find(c=>c.id===target.id).world[0],4250+m.levels[1].origin[0]);
assert.throws(()=>propose(next,patch),/stale/);
assert.throws(()=>propose(m,{...patch,revision:'other'}),/revision/);
assert.throws(()=>propose(m,{...patch,edits:[...patch.edits,...patch.edits]}),/repeated/);
assert.throws(()=>propose(m,{...patch,edits:[{...patch.edits[0],after:[0,0,0,0,0,0]}]}),/six-number/);
const clash=structuredClone(patch);
clash.edits[0].after=m.components.find(c=>c.id==='L2_potable').box;
assert(check(propose(m,clash).next).some(x=>x.includes(target.id)));
assert.equal(JSON.stringify(m),baseline);
const archive=await Zip.loadAsync(await fcstd(m));
const xml=await archive.file('Document.xml').async('string');
assert.equal((xml.match(/Part::Box/g)||[]).length,280);
assert.match(xml,/Touched="1"/);
assert(!xml.includes('L2_pv'));
console.log('PASS Domus geometry, changes, document isolation and export');

const placement=structuredClone(patch);
placement.edits[0]={id:'L2_pv',before:null,after:[500,500,3700,2000,1000,40],reason:'Test only'};
assert.equal(solids(propose(m,placement).next).length,281);
assert.throws(()=>applyLoadedData(patch),/building stud/i);
const alternate=structuredClone(m);
alternate.levels[1].origin[0]=11379.2;
assert.equal(check(alternate).length,6);

const {designs,design,macro}=await import('../landing/domus/kit.js');
const {stageStudy}=await import('../web/js/building.js');
assert.deepEqual(JSON.parse(readFileSync('landing/domus/domus.json','utf8')),m,'Refresh the public model from web/data/domus.json');
for(const path of ['landing/domus/index.html','web/building.html']){
  const data=readFileSync(path,'utf8').split('<script id="domus-data" type="application/json">')[1].split('</script>')[0];
  assert.deepEqual(JSON.parse(data),m,'Run node scripts/sync_domus.mjs for '+path);
}
assert.equal(designs.length,6);
for(const type of designs){
  for(const j of [3,4,5]){
    const study=design(type.id,Object.fromEntries(type.params.map(p=>[p[0],p[j]])));
    const {next,first}=stageStudy(m,study);
    assert.ok(next.components.find(c=>c.id===first));
    assert.equal(next.components.length,m.components.length+study.parts.length);
    assert.deepEqual(check(next),[]);
    assert.notEqual(stageStudy(next,study).first,first);
    assert.match(macro(study),/doc.recompute/);
    assert.throws(()=>applyLoadedData(study),/building stud/i);
  }
}
assert.throws(()=>design('arch',{span:-1}),/dimension/);
assert.match(macro(design('arch')),/makeCylinder/);
assert.equal(JSON.stringify(m),baseline);
