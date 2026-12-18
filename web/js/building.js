// Building studies use local XYZ + size in mm. The same boxes drive all exports.
export const families = {
  wall:'#354958', door:'#c67935', window:'#57aeca', garage:'#ce8d55', hatch:'#8b637b',
  column:'#994930', deck:'#c5cabe', water:'#2986bf', thermal:'#c75c3b',
  electrical:'#9273ba', hvac:'#228876'
};
const assert = (ok, why) => { if (!ok) throw Error(why); };
const vector = (v,n) => Array.isArray(v) && v.length === n &&
  v.every(x=>Number.isFinite(x) && Math.abs(x)<=200000);
const boxOK = b => vector(b,6) && b.slice(3).every(n=>n>=1);
const safe = s => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,60}$/.test(s);
const label = s => typeof s==='string' && s.length<=500 && !/[\x00-\x1f]/.test(s);
const same = (a,b) => JSON.stringify(a)===JSON.stringify(b);

export function validate(m) {
  assert(m?.schema==='iconic.building/1' && m.units==='mm' && label(m.title) &&
    label(m.revision) && m.sources && Object.values(m.sources).every(label), 'Invalid building study');
  assert(Array.isArray(m.levels) && m.levels.length===2 &&
    m.levels.every((l,i)=>l.id==='L'+(i+1) && vector(l.origin,3) &&
      vector(l.extent,2) && l.extent.every(x=>x>=1)), 'Invalid level data');
  const level = l => l==='L1'||l==='L2';
  assert(Array.isArray(m.zones) && m.zones.length<500 && m.zones.every(z =>
    level(z.level) && label(z.name) && vector(z.rect,4) && z.rect[2]>0 && z.rect[3]>0),'Invalid zones');
  const ids = new Set();
  assert(Array.isArray(m.components) && m.components.length>0 && m.components.length<=2000,'Invalid component count');
  for(const c of m.components) {
    assert(safe(c.id) && !ids.has(c.id) && level(c.level) && label(c.name) &&
      safe(c.source) && Object.hasOwn(m.sources,c.source) && safe(c.family) &&
      Object.hasOwn(families,c.family) && (c.note===undefined || label(c.note)) &&
      (c.box===undefined || boxOK(c.box)), 'Invalid or duplicate component '+c.id);
    ids.add(c.id);
  }
  return m;
}

export function solids(m) {
  return validate(m).components.filter(c=>c.box).map(c=>{
    const o=m.levels.find(l=>l.id===c.level).origin;
    return {...c, world:c.box.map((v,i)=>+(v+(o[i]||0)).toFixed(3))};
  });
}

// Strict, data-only edits. Compare each expected prior value before changing a copy.
export function propose(m,p) {
  assert(p?.schema==='iconic.change/1' && p.revision===m.revision &&
    Array.isArray(p.edits) && p.edits.length>0 && p.edits.length<=100,'Check revision and change format');
  const next=structuredClone(m), seen=new Set(), changes=[];
  for (const e of p.edits) {
    assert(e && safe(e.id) && !seen.has(e.id) && label(e.reason) && e.reason.trim() &&
      Object.keys(e).every(k=>['id','before','after','reason'].includes(k)),'Invalid or repeated edit');
    seen.add(e.id);
    const entry=next.components.find(c=>c.id===e.id);
    assert(entry && same(entry.box??null,e.before), 'Missing component or stale geometry for '+e.id);
    assert(boxOK(e.after) && !same(e.before,e.after),'Provide a changed six-number box for '+e.id);
    changes.push(e.id+'  '+(e.before?'['+e.before.join(', ')+']':'unplaced')+' → ['+e.after.join(', ')+'] mm · '+e.reason);
    entry.box=[...e.after];
    entry.review='proposed';
    entry.editReason=e.reason;
  }
  return {next:validate(next),changes};
}

export function check(m) {
  const a=solids(m), hits=[];
  for(let i=0;i<a.length;i++) for(let j=0;j<i;j++){
    const x=a[i].world, y=a[j].world;
    if([0,1,2].every(k=>Math.min(x[k]+x[k+3],y[k]+y[k+3])-Math.max(x[k],y[k])>0.1))
      hits.push(a[j].id+' × '+a[i].id);
  }
  return hits;
}

export function schedule(m) {
  const cell=x=>'"'+String(x).replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  const rows=[['id','level','family','name','source','status','local_x_mm','local_y_mm','local_z_mm','dx_mm','dy_mm','dz_mm','note']];
  for(const c of validate(m).components) rows.push([c.id,c.level,c.family,c.name,m.sources[c.source],
    c.box?(c.review==='proposed'?'proposed':'concept'):'unplaced',...(c.box||['','','','','','']),c.note||'']);
  return rows.map(r=>r.map(v=>typeof v==='number'?v:cell(v)).join(',')).join('\r\n');
}

const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export async function fcstd(m) {
  const {default:Zip}=await import('../vendor/jszip.min.mjs');
  const zip=new Zip(), parts=solids(m);
  assert(parts.length,'No placed components');
  const data=parts.map(({id,name,world})=>{
    const [x,y,z,w,d,h]=world;
    const lengths=['Length','Width','Height'].map((k,i)=>
      '<Property name="'+k+'" type="App::PropertyLength"><Float value="'+[w,d,h][i]+'"/></Property>').join('');
    return `<Object name="${id}"><Properties Count="5" TransientCount="0">
<Property name="Label" type="App::PropertyString"><String value="${id} · ${esc(name)}"/></Property>
<Property name="Placement" type="App::PropertyPlacement"><PropertyPlacement Px="${x}" Py="${-y-d}" Pz="${z}" Q0="0" Q1="0" Q2="0" Q3="1" A="0" Ox="0" Oy="0" Oz="1"/></Property>
${lengths}</Properties></Object>`;
  });
  zip.file('Document.xml',`<?xml version="1.0" encoding="UTF-8"?>
<Document SchemaVersion="4" FileVersion="1">
<Properties Count="1" TransientCount="0"><Property name="Label" type="App::PropertyString"><String value="${esc(m.title)} · conceptual volumes"/></Property></Properties>
<Objects Count="${parts.length}" Dependencies="0">
${parts.map((c,i)=>'<Object type="Part::Box" Touched="1" name="'+c.id+'" id="'+(i+1)+'" />').join('\n')}
</Objects><ObjectData Count="${parts.length}">${data.join('\n')}</ObjectData></Document>`);
  return zip.generateAsync({type:'uint8array',compression:'DEFLATE'});
}

// Add concept parts beside the existing plan. The original building is untouched.
// Round openings keep a volume reservation here. FreeCAD macros make the actual cut.
export function stageStudy(m,study,level='L1') {
  validate(m);
  assert(study?.schema==='iconic.study-part/1' && study.units==='mm' &&
    ['arch','wall','balcony','court','tank','solar','door','window','roof'].includes(study.id) &&
    Array.isArray(study.parts) && study.parts.length>0 && study.parts.length<=100 &&
    study.parts.every(p=>safe(p.name)&&boxOK(p.box)&&Object.hasOwn(families,p.family)) &&
    ['L1','L2'].includes(level),'Invalid part study');
  const out=structuredClone(m);
  const l=out.levels.find(v=>v.id===level);
  const right=Math.max(...out.levels.map(v=>v.origin[0]+v.extent[0]),
    ...solids(out).map(c=>c.world[0]+c.world[3]));
  const start=right+2000-l.origin[0]-Math.min(...study.parts.map(p=>p.box[0]));
  const stem=level+'_study_'+study.id+'_';
  let i=1;
  while(out.components.some(c=>c.id.startsWith(stem+i+'_')))i++;
  const group=stem+i+'_';
  out.sources.kit='Domus component library · concept';
  for(const p of study.parts){
    const box=[...p.box];
    box[0]=+(box[0]+start).toFixed(3);
    out.components.push({id:group+p.name,name:study.id+' · '+p.name,level,family:p.family,
      source:'kit',box,review:'proposed',studyGroup:group,
      note:study.id==='arch'?'Envelope only. Use the part macro for the curved opening.':'Staged concept. Verify location and dimensions.'});
  }
  return {next:validate(out),first:group+study.parts[0].name};
}
