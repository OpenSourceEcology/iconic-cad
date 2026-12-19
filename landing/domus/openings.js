import {context,previewLink} from './brief.js';
// A constrained change proposal for one specific plan, in local millimetres.
// Language models and links may propose widths, never executable geometry.
import {sectionModel,initialSection} from './section.js';
export const schema='iconic.domus-openings/1';
export const baseRevision='2026-12-18.2';
// Existing L1 inside door, in the east wall. Mirror the entire rough opening.
const inside=[17170.4,14986,0,304.8,863.6,2133.6];
export const mirrorWidth=inside[4];
export const fields=[
  ['office','West office door','Puerta oeste',750,1200,mirrorWidth],
  ['portal','Kitchen portal','Portal de cocina',2000,5200,3400],
  ['north','North kitchen passage','Paso norte de la cocina',900,3000,2032]
];
export const defaults=()=>({schema,revision:baseRevision,...Object.fromEntries(fields.map(([key,,,,,v])=>[key,v]))});
const round=n=>Math.round(n*1000)/1000;
const anchors={
  L1_office_bath_o0:inside,
  L1_office_0:[12903.2,14630.4,0,304.8,4876.8,4267.2],
  L1_office_entry_0:[13208,14630.4,0,4267.2,304.8,4267.2],
  L1_kitchen_top_0:[13208,6629.4,0,3911.6,304.8,4267.2],
  L1_kitchen_base_0:[13208,12877.8,0,3911.6,304.8,4267.2],
  L1_dining_entry_o0:[14173.2,4876.8,0,2032,304.8,2133.6],
  L1_service_o4:[12039.6,16764,0,812.8,304.8,2133.6]
};
const required=(test,msg)=>{if(!test)throw Error(msg);};
export function parseProposal(p){
  required(p?.schema===schema&&p.revision===baseRevision&&Object.keys(p).length===5,'Unknown fields or wrong Domus revision');
  for(const [key,,,min,max] of fields){
    const width=p[key],scale=key==='office'?10:1;
    required(Number.isFinite(width)&&Number.isInteger(width*scale)&&
      (width===0||width>=min&&width<=max),'Check width in mm for '+key);
  }
  required(fields.some(([key])=>p[key]),'Choose at least one opening');
  return p;
}
export function fromLink(q){
  const p=defaults();
  for(const [key] of fields)if(q.has(key)){
    required((key==='office'?/^\d+(?:\.\d)?$/:/^\d+$/).test(q.get(key))&&q.getAll(key).length===1,'Bad width for '+key);
    p[key]=Number(q.get(key));
  }
  return parseProposal(p);
}
export function brief(p){
  return {
    ...context(),preview:previewLink(p),purpose:'Andrew Malone’s proposed primary revision. Alternative widths can be saved as independent designs.',
    task:'Review these proposed changes to Domus. Reply with only the response object. Change just the widths in mm (whole mm, except the office allows tenths) or set a width to 0 to omit that change. Keep at least one change. Do not claim structural approval.',
    intent:'Add a door in the west wall of the L1 office to the outside courtyard mirroring the existing door to the inside. Keep the east door. Use kitchen portal option 1 from rendering 7, a centered rectangular opening with a dark surround facing the inner court. Retain the serving hatch and open the north wall opposite the dining doorway.',
    assumptions:'Local X right, Y down, Z up. The exact mirror is 863.6 mm wide. Preserve it unless asked to vary the width. Alternatives keep the north jamb fixed. Door and north passage 2133.6 high. Portal size estimated at 3400 × 2438.4. Trim illustrative. Wall thickness 304.8. Verify structure, access, services and swings separately.',
    walls_XYZ_and_size_mm:anchors,
    allowed_widths_mm:Object.fromEntries(fields.map(([k,,,lo,hi])=>[k,[lo,hi]])),
    response:parseProposal(p)
  };
}
const wallVolume=items=>items.filter(c=>c.family==='wall'&&c.box).reduce((v,c)=>v+c.box[3]*c.box[4]*c.box[5]/1e9,0);
export function revise(m,p){
  parseProposal(p);
  if(m.revision.startsWith(baseRevision+'/section/')&&!m.sources.openings){
    const original=sectionModel(m,initialSection);
    original.revision=baseRevision;
    const result=revise(original,p);
    result.next=sectionModel(result.next,m.basis.section);
    result.built=wallVolume(result.next.components.filter(c=>c.id.startsWith('L1_rev_portal_')));
    return result;
  }
  required(m.revision===baseRevision&&m.units==='mm'&&!m.sources.openings,'This proposal requires the original Domus revision');
  const affected=new Set(),added=[],changes=[];
  for(const [id,box] of Object.entries(anchors)){
    const c=m.components.find(c=>c.id===id);
    required(c?.level==='L1'&&c.family===(id.endsWith('_o0')||id.endsWith('_o4')?'door':'wall')&&JSON.stringify(c.box)===JSON.stringify(box),'Changed reference geometry at '+id);
  }
  function part(id,name,box,door=false){
    added.push({id:'L1_rev_'+id,name,level:'L1',source:'openings',review:'proposed',
      family:door?'door':'wall',...(!door?{sectionTop:'ground'}:{}),box:box.map(round),...(door?{opening:true,note:'Door envelope. Handing and swing unconfirmed.'}:{})});
  }
  // One wall becomes two jambs and the remaining masonry over a clear void.
  function frame(key,name,box,axis,center,height,door=false){
    const width=p[key],lo=round(center-width/2),hi=round(center+width/2);
    const end=round(box[axis]+box[axis+3]);
    required(lo>box[axis]&&hi<end&&height<box[5],'Opening exceeds wall');
    function section(a,b,z,h){
      const segment=[...box];segment[axis]=a;segment[axis+3]=b-a;segment[2]=z;segment[5]=h;
      return segment;
    }
    part(key+'_a',name+' · side A',section(box[axis],lo,0,box[5]));
    part(key+'_b',name+' · side B',section(hi,end,0,box[5]));
    part(key+'_head',name+' · above',section(lo,hi,height,box[5]-height));
    if(door)part('office_door',name,section(lo,hi,0,height),true);
    changes.push(name+' · '+width+' × '+height+' mm');
  }
  if(p.office){
    affected.add('L1_office_0');
    const label=p.office===mirrorWidth?'L1 office · west courtyard door mirroring inside door':'L1 office · west courtyard door (custom width)';
    frame('office',label,anchors.L1_office_0,1,inside[1]+p.office/2,inside[5],true);
  }
  if(p.portal)frame('portal','East kitchen portal · option 1 (rendering 7)',[17119.6,6629.4,0,304.8,6553.2,4267.2],1,9906,2438.4);
  if(p.north){
    affected.add('L1_kitchen_top_0');
    frame('north','North kitchen opening',anchors.L1_kitchen_top_0,0,15189.2,2133.6);
  }
  const next=structuredClone(m);
  next.components=next.components.filter(c=>!affected.has(c.id));
  for(const c of added){
    for(const existing of next.components){
      required(existing.id!==c.id,'Duplicate revision ID');
      if(existing.level!=='L1'||!existing.box)continue;
      const a=c.box,b=existing.box;
      required(![0,1,2].every(i=>Math.min(a[i]+a[i+3],b[i]+b[i+3])-Math.max(a[i],b[i])>.1),'Conflict with '+existing.id);
    }
    next.components.push(c);
  }
  next.revision=baseRevision+'-study-01b-'+p.office+'-'+p.portal+'-'+p.north;
  next.sources.openings='Domus study 01b · L1 courtyard door and kitchen changes, pending review';
  next.openings={...p};
  const removed=wallVolume(m.components.filter(c=>affected.has(c.id)))-wallVolume(added.filter(c=>!c.id.startsWith('L1_rev_portal_')));
  const built=wallVolume(added.filter(c=>c.id.startsWith('L1_rev_portal_')));
  return {next,changes,removed,built,door:p.office?1:0};
}
