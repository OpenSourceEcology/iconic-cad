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

const {defaults,revise,fields,fromLink,brief}=await import('../landing/domus/openings.js');
const {sheet}=await import('../landing/domus/redline.js');
const choice=defaults(), study=revise(m,choice);
assert.equal(study.next.components.length,298);
const openingBox=(model,id)=>model.components.find(c=>c.id===id).box;
const insideDoor=openingBox(m,'L1_office_bath_o0');
assert.deepEqual(openingBox(study.next,'L1_rev_office_door'),[12903.2,...insideDoor.slice(1)]);
assert.deepEqual(openingBox(study.next,'L1_rev_portal_head'),[17119.6,8206,2438.4,304.8,3400,1828.8]);
assert.deepEqual(fromLink(new URLSearchParams('office=863.6')),choice);
assert.equal(fromLink(new URLSearchParams('office=864')).office,864);
assert.throws(()=>fromLink(new URLSearchParams('office=863.62')));
assert.throws(()=>revise(m,{...choice,office:863.62}));
const movedInside=structuredClone(m);
openingBox(movedInside,'L1_office_bath_o0')[1]+=100;
assert.throws(()=>revise(movedInside,choice),/reference geometry/);
assert.match(brief(choice).intent,/option 1 from rendering 7/);
assert.equal(takeoff(study.next).find(x=>x.key==='door').qty,29);
assert.ok(Math.abs(takeoff(study.next)[0].qty-q[0].qty-study.built+study.removed)<1e-7);
assert.deepEqual(brief(choice).response,choice);
assert.throws(()=>applyLoadedData(choice),/building stud/i);
assert.throws(()=>revise(study.next,choice),/original Domus/);
assert.throws(()=>revise(m,{...choice,foo:'unknown'}));
assert.throws(()=>revise(m,{...choice,portal:8800}));
assert.throws(()=>revise(m,{...choice,north:2000.5}));
assert.throws(()=>fromLink(new URLSearchParams('office=850&office=890')));
assert.throws(()=>fromLink(new URLSearchParams('office=0&portal=0&north=0')));
const moved=structuredClone(m);
moved.components.find(c=>c.id==='L1_office_0').box[0]+=50;
assert.throws(()=>revise(moved,choice),/reference geometry/);
assert.deepEqual(study.next.components.filter(c=>!c.id.startsWith('L1_rev_')),
  m.components.filter(c=>!['L1_kitchen_top_0','L1_office_0'].includes(c.id)));
for(const mask of [1,2,3,4,5,6,7])for(const size of [3,4,5]){
  const picked={...choice,...Object.fromEntries(fields.map((f,i)=>[f[0],(mask&(1<<i))?f[size]:0]))};
  const {next}=revise(m,picked);
  assert.deepEqual(check(next),[]);
  const at=(x,y,z)=>next.components.find(c=>c.level==='L1'&&c.box&&[x,y,z].every((v,i)=>v>=c.box[i]&&v<c.box[i]+c.box[i+3]))?.family;
  if(picked.office)assert.equal(openingBox(next,'L1_rev_office_door')[1],insideDoor[1]);
  assert.equal(at(13000,15650,1100),picked.office?'door':'wall');
  assert.equal(at(15189,6800,1100),picked.north?undefined:'wall');
  assert.equal(at(15189,6800,2500),'wall');
  assert.equal(at(17200,9906,1100),undefined);
  assert.equal(at(17200,9906,2600),picked.portal?'wall':undefined);
  assert.equal(at(17200,7070,1100),picked.portal?'wall':undefined);
}
assert.match(sheet(study.next,'after',choice),/stroke-dasharray/);
assert.equal(JSON.stringify(m),baseline);
console.log('PASS all opening combinations, dimensions, preservation, stale edits, volumes and schedule');

const {initialSection,sectionModel,elevation,roofProfile,runs}=await import('../landing/domus/section.js');
assert.deepEqual(m.basis.section,initialSection);
assert.equal(m.levels[1].origin[2],4876.8);
assert.equal(openingBox(m,'L1_office_0')[5],4267.2);
assert.equal(openingBox(m,'L2_back_0')[5],4876.8);
assert.equal(openingBox(m,'L2_plant_partition_0')[5],3657.6);
assert.equal(openingBox(m,'L1_pier1')[5],8534.4);
for(const id of ['L2_potable','L2_raw']){
  const box=openingBox(m,id),slab=openingBox(m,'L2_plant_slab');
  assert.equal(box[2],slab[2]+slab[5]);
  for(const i of [0,1])assert.ok(box[i]>=slab[i]&&box[i]+box[i+3]<=slab[i]+slab[i+3]);
}
assert.ok(openingBox(m,'L2_pump')[0]<openingBox(m,'L2_potable')[0]);
assert.ok(openingBox(m,'L2_skid')[0]>openingBox(m,'L2_potable')[0]);
for(const p of [{pitch:4,rise:17,clear:15,high:16,low:13},{pitch:0,rise:11,clear:9,high:11,low:9},{pitch:3,rise:20,clear:19.5,high:20,low:19.5}]){
  const a=sectionModel(study.next,p);
  assert.deepEqual(check(a),[]);
  const b=revise(sectionModel(m,p),choice);
  assert.deepEqual(a.components,b.next.components);
  assert.deepEqual(openingBox(a,'L1_office_bath_o0'),insideDoor);
  assert.deepEqual(openingBox(a,'L2_raw'),openingBox(m,'L2_raw'));
  assert.ok(Math.abs(takeoff(a)[0].qty-takeoff(sectionModel(m,p))[0].qty-b.built+b.removed)<1e-6);
  assert.deepEqual(sectionModel(a,initialSection).components,study.next.components);
  assert.match(elevation(p),/Concrete frame/);
}
assert.throws(()=>sectionModel(m,{...initialSection,clear:16}));
assert.throws(()=>sectionModel(m,{...initialSection,low:17}));
assert.equal(JSON.stringify(m),baseline);
console.log('PASS Domus section, tank slab coordinates, mirrored opening and height changes in both orders');

const roofStudy=roofProfile(initialSection);
assert.equal(roofStudy.run,9);
assert.equal(roofStudy.fall,3);
assert.equal(roofStudy.fall/roofStudy.run,4/12);
for(const [i,r] of runs.entries()){
  assert.equal(roofStudy.fall+roofStudy.inside[i]*(r-roofStudy.run)/12,4);
}
assert.equal(roofProfile({...initialSection,pitch:0}).split,false);
assert.equal(roofProfile({...initialSection,pitch:2}).split,false);
assert.throws(()=>roofProfile({...initialSection,pitch:-1}));
