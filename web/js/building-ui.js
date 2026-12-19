import {mountVersions,historyOf} from './variations.js';
import {context,base,repo,complete,site} from '../about/domus/brief.js';
import {sectionModel,sectionFields,sectionControls,elevation,initialSection,checkSection} from '../about/domus/section.js';
import {stageStudy,families,validate,solids,check,propose,schedule,fcstd} from './building.js?v=3';

const $=id=>document.getElementById(id);
let previewVersion=0;
let model, selected, mode='L1', refs=[], pending=null;
const undoStack=[], future=[];
const component=()=>model.components.find(c=>c.id===selected);
const error=e=>$('message').textContent=e.message;
const el=(tag,attrs,text)=>{
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs)) node.setAttribute(k,v);
  if(text!==undefined) node.textContent=text;
  $('view').append(node);
  return node;
};
function save(name,content,type='application/json'){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type})); a.download=name;
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
const json=(name,obj)=>save(name,JSON.stringify(obj,null,2));
function clearPreview(){
  previewVersion++;$('proposal-plans').hidden=true;$('proposal-plans').replaceChildren();
  pending=null; $('confirm').disabled=true; $('review').textContent='';
}
let refreshVersions=()=>{},primary;
function commit(m,external=false){
  if(!external&&!m.lineage&&!m.derivedFrom&&model===primary)m.derivedFrom=base.commit;
  historyOf(m);
  validate(m); undoStack.push(model); if(undoStack.length>40) undoStack.shift();
  future.length=0; model=m; clearPreview(); render(); refreshVersions();
}
function matches(c){
  return (!$('filter').value || c.family===$('filter').value) &&
    [c.id,c.name,c.family].join(' ').toLowerCase().includes($('search').value.toLowerCase());
}
function inspect(){
  const c=component();
  $('fields').replaceChildren();
  $('name').textContent=c?.name||'Select a component';
  $('source').textContent=c ? [c.id,model.sources[c.source],c.box?'Local mm':'Unplaced',c.note,c.review,c.editReason].filter(Boolean).join(' · ') : '';
  $('edit').disabled=$('ask').disabled=!c;
  $('part').disabled=!c;
  if(!c)return;
  $('edit').textContent=c.box?'Review edit':'Review placement';
  (c.box||Array(6).fill('')).forEach((n,i)=>{
    const l=document.createElement('label'), input=document.createElement('input');
    l.textContent=['X','Y','Z','Width','Depth','Height'][i];input.type='number';
    input.step='any';input.value=n;l.append(input);$('fields').append(l);
  });
}

function draw(){
  const svg=$('view');svg.replaceChildren();
  const iso=mode==='iso', both=iso||mode==='stack';
  const levels=model.levels.filter(l=>both||l.id===mode);
  const project=([x,y,z])=>iso?[x-y*.62,.28*x+.48*y-z*1.25]:[x,y];
  const coords=[];
  for(const l of levels){
    const [x,y,z]=l.origin,[w,d]=l.extent;
    for(const i of [0,w]) for(const j of [0,d]) for(const k of [-2600,3400])
      coords.push(project([x+i,y+j,z+k+(iso&&l.id==='L2'?9000:0)]));
    if(!iso){
      const ref=refs.find(r=>r.id===l.id);
      if(ref && $('trace').checked) el('image',{href:ref.png,x,y,width:w,height:d,opacity:0.54,preserveAspectRatio:'none'});
      el('rect',{x,y,width:w,height:d,fill:'none',stroke:'#9faeab','stroke-width':22,'stroke-dasharray':'120 70'});
    }
  }
  let parts=solids(model).filter(c=>both||c.level===mode);
  function points(c){
    const [x,y,z,w,d,h]=c.world;
    return Array.from({length:8},(_,i)=>project([x+((i&1)?w:0),y+((i&2)?d:0),z+((i&4)?h:0)+(iso&&c.level==='L2'?9000:0)]));
  }
  const order=c=>(c.family==='deck'?-1e6:0)+(c.opening?1e5:0)+c.world[0]*.6+c.world[1]+c.world[2];
  parts.sort((a,b)=>iso? a.level.localeCompare(b.level)||order(a)-order(b) :
    (a.id===selected)-(b.id===selected)||order(a)-order(b));
  for(const c of parts){
    // Leave the passage clear on the floor plan. Its head remains selectable
    // in the schedule and in the exploded view.
    if(!iso&&c.source==='openings'&&c.box[2]>1200&&c.id!==selected)continue;
    const pts=points(c);
    coords.push(...pts);
    const active=c.id===selected;
    const fill=active?'#f44f36':mode==='stack'?(c.level==='L1'?'#c5792e':'#106e8a'):families[c.family];
    const alpha=active?1:!matches(c) ? .09 : !iso && c.family==="deck" ? .12 : mode==="stack" ? .64 : .92;
    const shape=(indices,shade)=>{
      const p=el('polygon',{points:indices.map(i=>pts[i].join(',')).join(' '),fill,
        opacity:alpha*shade,stroke:active?'#941a0b':'#203a40','stroke-width':active?55:12,'data-id':c.id});
      const title=document.createElementNS(svg.namespaceURI,'title');title.textContent=c.name+' · '+c.id;p.append(title);
    };
    if(iso){shape([1,3,7,5],.65);shape([2,3,7,6],.8);}
    shape([4,5,7,6],1);
  }
  if(!both&&!$('trace').checked){
    const [ox,oy]=levels[0].origin;
    for(const z of model.zones.filter(z=>z.level===mode)){
      const [x,y,w,h]=z.rect;
      el('text',{x:ox+x+w/2,y:oy+y+h/2,'font-size':Math.min(505,w*1.55/z.name.length),
        'font-family':'sans-serif','text-anchor':'middle',fill:z.name==='Court'?'#fff':'#182f36','font-weight':600,'pointer-events':'none'},z.name);
    }
  }
  const xs=coords.map(p=>p[0]), ys=coords.map(p=>p[1]), x=Math.min(...xs), y=Math.min(...ys);
  const w=Math.max(...xs)-x+2000,h=Math.max(...ys)-y+2000;
  svg.setAttribute('viewBox',[x-1000,y-1000,w,h].join(' '));svg.style.aspectRatio=w+'/'+h;
  $('summary').textContent=iso?'Exploded axonometric · floor separation exaggerated':mode==='stack'?'Amber · ground / Blue · upper':levels[0].extent.map(x=>(x/304.8).toFixed(2)).join(' × ')+' ft · plan';
  $('legend').replaceChildren();
  if(mode!=='stack')for(const [f,color] of Object.entries(families)){
    if(!parts.some(c=>c.family===f))continue;
    const item=document.createElement('span'),dot=document.createElement('i');
    dot.className='dot';dot.style.background=color;item.append(dot,f);$('legend').append(item);
  }
}
function renderSection(query){
  const p={...model.basis?.section};
  $('heights').replaceChildren();$('profile').replaceChildren();
  $('apply-height').disabled=$('reset-height').disabled=true;
  const status=$('height-status');
  try{checkSection(p);}catch{status.textContent='Use the latest Domus model to edit linked heights.';return;}
  if(query){
    const requested=Object.fromEntries(sectionFields.map(([k])=>[k,Number(query.get(k))]));
    checkSection(requested);Object.assign(p,requested);
  }
  function previewHeights(){
    $('profile').innerHTML=elevation(p);
    $('apply-height').disabled=sectionFields.every(([k])=>model.basis.section[k]===p[k]);
    status.textContent=(p.rise+p.high)+' ft to peak · '+(p.rise-p.clear)+' ft floor zone · '+
      ($('apply-height').disabled?'Current model':'Preview only');
  }
  sectionControls($('heights'),p,en=>en,previewHeights);
  $('reset-height').disabled=false;
  $('reset-height').onclick=()=>{Object.assign(p,initialSection);sectionControls($('heights'),p,en=>en,previewHeights);};
  $('apply-height').onclick=()=>{
    try{
      const next=sectionModel(model,p);
      if(check(next).length)throw Error('Resolve overlapping volumes before applying heights.');
      commit(next);status.textContent='Applied locally. Save model or undo.';
    }catch(e){status.textContent=e.message;}
  };
}
function render(){
  $('title').textContent=model.title;
  $('budget').disabled=!!model.modules;
  $('module-caption').hidden=!model.modules;
  for(const id of ['section','note','registration','sources','open-example'])$(id).hidden=!!model.modules;
  $('meta').textContent=model.revision+' · '+solids(model).length+' volumes / '+model.components.length+' components';
  $('offset').value=model.levels[1].origin[0];
  $('undo').disabled=!undoStack.length;$('redo').disabled=!future.length;
  document.querySelectorAll('[data-mode]').forEach(b=>b.classList.toggle('active',b.dataset.mode===mode));
  const rows=model.components.filter(matches);
  $('list').replaceChildren(...rows.map(c=>new Option(c.level+' · '+c.name+(c.box?'':' (unplaced)'),c.id)));
  if(!rows.some(c=>c.id===selected)) selected=null;
  $('list').value=selected||'';
  $('message').textContent='';
  const hits=check(model);
  $('checks').textContent=hits.length+' overlapping box pairs · '+(model.components.length-solids(model).length)+' unplaced components. Review all source assumptions separately.';
  $('conflicts').textContent=hits.slice(0,18).join(' | ')+(hits.length>18?' …':'');
  inspect();draw();renderSection();
}
function choose(id){
  selected=id;
  if(mode==='L1'||mode==='L2') mode=component().level;
  render();
}
async function loadExample(query){
  clearPreview();
  const version=previewVersion;
  $('changes').open=true;
  try{
    const {fromLink}=await import('../about/domus/openings.js?v=11');
    if(version!==previewVersion)return;
    $('proposal').value=JSON.stringify(fromLink(query),null,2);
    await preview();
  }catch(e){if(version===previewVersion)$('review').textContent=e.message;}
  $('changes').scrollIntoView({block:'start'});
}
async function preview(){
  clearPreview();
  const version=previewVersion;
  try {
    const data=JSON.parse($('proposal').value);
    if(data?.schema==='iconic.domus-openings/1'){
      const [{revise},{sheet}]=await Promise.all([import('../about/domus/openings.js?v=11'),import('../about/domus/redline.js?v=11')]);
      if(version!==previewVersion)return;
      const {next,changes,built,removed}=revise(model,data);
      const hits=check(validate(next));
      const area=$('proposal-plans');
      for(const [m,state,name] of [[model,'before','Before'],[next,'after','Proposed']]){
        const fig=document.createElement('figure'),cap=document.createElement('figcaption');
        cap.textContent=name;fig.innerHTML=sheet(m,state,data);fig.append(cap);area.append(fig);
      }
      area.hidden=false;
      $('review').textContent=[...changes,
        'Wall volume omitted '+removed.toFixed(2)+' m³ · added '+built.toFixed(2)+' m³',
        'Concept only. Check structure, services, clearances and door swing. Overlapping volumes: '+hits.length,
        hits.slice(0,5).join(', '),hits.length?'Resolve conflicts before applying.':'Apply locally, then save a separate model or undo.'].filter(Boolean).join('\n');
      if(!hits.length){pending=next;$('confirm').disabled=false;}
      return;
    }
    const p=propose(model,data);
    const hits=check(p.next);
    $('review').textContent=p.changes.join('\n')+'\nOverlaps after edit: '+hits.length+' '+hits.slice(0,8).join(', ');
    pending=p.next; $('confirm').disabled=false;
  } catch(e){$('review').textContent=e.message;}
}
function align(x){
  const m=structuredClone(model);m.levels[1].origin[0]=x;
  try{validate(m);mode='stack';commit(m);}catch(e){error(e);}
}
function addPart(data){
  const level=mode==='L2'?'L2':'L1';
  const {next,first}=stageStudy(model,data,level);
  selected=first;mode=level;
  $('filter').value=$('search').value='';
  commit(next);
  $('message').textContent='Study staged on the right. Undo removes the group. Arch openings are shown as envelopes.';
}
function init(m){
  primary=model=validate(m);
  const show=()=>{$('version-panel').open=true;$('version-panel').scrollIntoView({block:'start'});};
  $('version-jump').onclick=show;
  const restore=data=>{
    validate(data);historyOf(data);
    selected=null;mode='L1';$('trace').checked=false;
    $('filter').value=$('search').value='';commit(data,true);
  };
  refreshVersions=mountVersions({current:()=>model,restore,save,primary,show,base,repo,complete,site});
  refreshVersions();
  for(const f of Object.keys(families)) $('filter').add(new Option(f,f));
  document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{mode=b.dataset.mode;selected=null;render();});
  $('align').onclick=()=>align($('offset').valueAsNumber);
  $('facade').onclick=()=>align(14401.8);$('kitchen').onclick=()=>align(11379.2);
  $('filter').onchange=$('search').oninput=render;
  $('list').onchange=()=>choose($('list').value);
  $('view').onclick=e=>{if(e.target.dataset.id){$('search').value='';$('filter').value='';choose(e.target.dataset.id);}};
  $('undo').onclick=()=>{if(undoStack.length){future.push(model);model=undoStack.pop();clearPreview();render();refreshVersions();}};
  $('redo').onclick=()=>{if(future.length){undoStack.push(model);model=future.pop();clearPreview();render();refreshVersions();}};
  $('edit').onclick=()=>{
    const c=component();
    const after=Array.from($('fields').querySelectorAll('input'),i=>i.valueAsNumber);
    $('proposal').value=JSON.stringify({schema:'iconic.change/1',revision:model.revision,
      edits:[{id:c.id,before:c.box??null,after,reason:'Manual geometry edit'}]});
    $('changes').open=true;preview();$('changes').scrollIntoView({block:'nearest'});
  };
  $('part').onclick=()=>{
    const c=component();
    json(c.id+'.json',{schema:'iconic.component/1',units:model.units,revision:model.revision,
      source:model.sources[c.source],level:model.levels.find(l=>l.id===c.level),component:c});
  };
  $('ask').onclick=()=>{
    const c=component();
    json(c.id+'-brief.json',{...context(model),task:'Suggest a geometry change only if justified. Return JSON matching response with a new after and evidence in reason. Keep local XYZ and sizes in mm. Do not infer engineering approval.',
      source:model.sources[c.source],basis:model.basis,level:model.levels.find(l=>l.id===c.level),component:c,
      context:model.components.filter(n=>n.box&&n.level===c.level&&n.id!==c.id&&(!c.box||[0,1].every(i=>
        Math.max(c.box[i],n.box[i])-Math.min(c.box[i]+c.box[i+3],n.box[i]+n.box[i+3])<1800))),
      response:{schema:'iconic.change/1',revision:model.revision,edits:[{id:c.id,before:c.box??null,after:c.box??[],reason:''}]}});
    $('changes').open=true;
  };
  $('example').onclick=()=>loadExample(new URLSearchParams());
  $('proposal').oninput=clearPreview;$('preview').onclick=preview;
  $('confirm').onclick=()=>{if(pending){commit(pending);$('proposal').value='';$('review').textContent='Applied locally. Save model to retain changes.';}};
  $('cancel').onclick=()=>{clearPreview();$('proposal').value='';};
  $('open').onclick=()=>$('file').click();
  $('ref').onclick=()=>$('refFile').click();
  $('trace').onchange=draw;
  for(const id of ['file','refFile'])$(id).onchange=async e=>{
    const f=e.target.files[0];e.target.value='';if(!f)return;
    try{
      if(f.size>8000000)throw Error('Maximum file size is 8 MB');
      const data=JSON.parse(await f.text());
      if(id==='file'){
        if(['iconic.domus-openings/1','iconic.change/1'].includes(data.schema)){
          $('proposal').value=JSON.stringify(data,null,2);$('changes').open=true;
          await preview();$('changes').scrollIntoView({block:'start'});return;
        }
        if(data.schema==='iconic.domus-variant/1'){
          const {materialize}=await import('../about/domus/versions/catalog.js');
          restore(materialize(data,primary));show();return;
        }
        if(data.schema==='iconic.study-part/1'){addPart(data);return;}
        restore(data);
        if(data.lineage)show();
      }else{
        if(data.schema!=='iconic.reference/0.1'||data.units!=='mm'||data.planes?.length!==2||
           !model.levels.every(l=>data.planes.some(r=>r.id===l.id&&r.w_mm===l.extent[0]&&r.h_mm===l.extent[1]&&
           typeof r.png==='string'&&r.png.startsWith('data:image/png;base64,iVBORw0KGgo'))))throw Error('Reference does not match this study');
        refs=data.planes;$('toggle').hidden=false;$('trace').checked=true;
        if(mode==='iso')mode='stack';render();
      }
    }catch(e){error(e);}
  };
  $('save').onclick=()=>json('building.json',model);
  $('cad').onclick=async()=>{try{save('building.FCStd',await fcstd(model),'application/zip');
    $('message').textContent='Open and recompute in FreeCAD to generate the parametric solids.';}catch(e){error(e);}};
  $('budget').onclick=async()=>{
    try{
      const {openCosts}=await import('../about/domus/costs.js');
      openCosts(model);
    }catch{error(new Error('Cost worksheet unavailable. Serve the landing directory at /about/.'));}
  };
  $('csv').onclick=()=>save('schedule.csv',schedule(model),'text/csv');
  $('drawing').onclick=()=>{
    const clone=$('view').cloneNode(true);clone.querySelectorAll('image').forEach(n=>n.remove());
    save('building-'+mode+'.svg',new XMLSerializer().serializeToString(clone),'image/svg+xml');
  };
  render();
  const q=new URLSearchParams(location.search);
  if(q.has('assembly')){
    const start=model;
    import('../about/domus/assembly.js').then(({assemble})=>{
      if(model!==start)return;
      const rows=JSON.parse(q.get('assembly'));
      restore(assemble(rows));
      $('message').textContent='Independent module layout. Use Save variation to keep your design.';
    }).catch(error);
  }
  else if(q.has('variant')){
    const start=model;
    import('../about/domus/versions/catalog.js').then(async({loadVariant})=>{
      const data=await loadVariant(q.get('variant'),start);
      if(model!==start)return;
      restore(data);show();$('version-status').textContent='Opened a published design. Choose New variation to make your own branch.';
    }).catch(error);
  }
  else if(q.get('case')==='openings')loadExample(q);
  else if(q.has('versions'))show();
  else if(q.get('case')==='section'){
    $('section').open=true;renderSection(q.size===1?null:q);
    $('section').scrollIntoView({block:'start'});
  }
  else if(q.has('study')){
    import('../about/domus/kit.js?v=6').then(({design})=>{
      const values=Object.fromEntries([...q.entries()].map(([k,v])=>[k,Number(v)]));
      addPart(design(q.get('study'),values));
    }).catch(error);
  }
}
try { init(JSON.parse($('domus-data').textContent)); } catch(e) { error(e); }
