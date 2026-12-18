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
assert.equal(designs.length,9);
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

const {takeoff,estimate,empty,partRows,parseBook,csv}=await import('../landing/domus/estimate.js');
const q=takeoff(m);
assert.equal(q.flatMap(x=>x.ids).length,m.components.length);
assert.equal(q.reduce((n,r)=>n+r.unplaced,0),10);
for(const k of ['door','window','deck','wall','column']){
  const measured=(list)=>list.find(x=>x.key===k)?.qty||0;
  assert.ok(Math.abs(measured(q)-measured(takeoff(m,'L1'))-measured(takeoff(m,'L2')))<1e-6);
}
assert.deepEqual(takeoff(stageStudy(m,design('roof')).next),q);
const edited=structuredClone(m);
edited.components[0].box[3]*=2;
assert.ok(takeoff(edited)[0].qty>q[0].qty);
const rates=empty();
assert.equal(estimate(q,rates).missing,q.length);
const example=[{...q[0],qty:2},{...q.find(r=>r.key==='door'),qty:1}];
Object.assign(rates,{waste:10,contingency:5,rates:{wall:[100,3,20],door:[200,0,null]}});
const result=estimate(example,parseBook(rates));
assert.deepEqual([result.materials,result.labor,result.time,result.reserve,result.total,result.missing],[420,120,6,27,567,0]);
assert.throws(()=>parseBook({...rates,waste:-1}));
assert.throws(()=>parseBook({...rates,rates:{wall:[null,1,'4']}}));
assert.throws(()=>parseBook({...rates,extras:[{name:'X',key:'wall',unit:'m',qty:2}]}));
assert.match(csv(result,rates,'=1+1'),/'=1\+1/);
rates.rates.wall[0]=null;
assert.equal(estimate(example,rates).missing,1);
for(const item of designs)for(let i=3;i<6;i++){
  const s=design(item.id,Object.fromEntries(item.params.map(p=>[p[0],p[i]])));
  assert.ok(partRows(s).every(x=>x.qty>0&&Number.isFinite(x.qty)));
}
assert.equal(partRows(design('wall'))[0].qty,3.348);
assert.ok(partRows(design('arch'))[0].qty<1);
console.log('PASS measured quantities, cost arithmetic and partial quote handling');
