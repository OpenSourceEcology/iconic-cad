import {validate,check} from './building.js?v=3';

export function describeChanges(before,after){
  const prior=new Map(before.components.map(c=>[c.id,c]));
  let added=0,changed=0;
  for(const c of after.components){
    if(!prior.has(c.id))added++;
    else if(JSON.stringify(prior.get(c.id))!==JSON.stringify(c))changed++;
    prior.delete(c.id);
  }
  const levels=JSON.stringify(before.levels)!==JSON.stringify(after.levels)?' · level positions changed':'';
  return added+' added · '+changed+' modified · '+prior.size+' removed'+levels;
}
const prefix='iconic.domus.v1.';
const label=(x,n)=>typeof x==='string' && x.trim() && x.length<=n && !/[\x00-\x1F]/.test(x);
const requireValue=(ok,msg)=>{if(!ok)throw Error(msg);};
export function historyOf(model){
  const entries=model.lineage?.entries;
  if(model.lineage===undefined)return [];
  requireValue(model.lineage?.schema==='iconic.lineage/1'&&Array.isArray(entries)&&entries.length>0&&entries.length<=500,'Invalid version history');
  const seen=new Set();
  for(const [i,row] of entries.entries()){
    requireValue(row && /^[a-f0-9-]{36}$/.test(row.id) && !seen.has(row.id) &&
      row.parent===(i?entries[i-1].id:model.lineage.root) &&
      [row.title,row.author].every(s=>label(s,90))&&label(row.note,500)&&(!row.summary||label(row.summary,200))&&label(row.time,32)&&Number.isFinite(Date.parse(row.time))&&
      ['branch','revision'].includes(row.kind),'Invalid version record');
    seen.add(row.id);
  }
  requireValue(label(model.lineage.root,200),'Invalid starting point');
  return entries;
}
export function record(model,details,root,id=crypto.randomUUID(),time=new Date().toISOString()){
  validate(model);
  const entries=historyOf(model),previous=entries.at(-1);
  const kind=previous&&details.kind==='revision'?'revision':'branch';
  const title=kind==='revision'?previous.title:details.title.trim();
  const author=details.author.trim(),note=details.note.trim();
  requireValue(label(title,90)&&label(author,90)&&label(note,500),'Enter a name for your design, a credit and a short description of this change.');
  const next=structuredClone(model);
  next.lineage={schema:'iconic.lineage/1',root:model.lineage?.root??root,entries:[...entries,{
    id,parent:previous?.id??root,title,author,note,kind,time
  }]};
  historyOf(next);
  return next;
}
export function mountVersions({current,restore,save,primary,show,base,repo,complete,site}){
  let latest;
  const $=id=>document.getElementById(id);
  const status=msg=>$('version-status').textContent=msg;
  const safe=fn=>()=>{try{fn();}catch(e){status(e.message);}};
  function read(id){
    const m=validate(JSON.parse(localStorage.getItem(prefix+id)));
    requireValue(historyOf(m).at(-1)?.id===id,'This copy cannot be read. Use Open JSON to restore a download.');
    return m;
  }
  function list(){
    const revisions=[];
    try{
      for(let i=0;i<localStorage.length;i++){
        const key=localStorage.key(i);
        if(key?.startsWith(prefix))try{revisions.push(historyOf(read(key.slice(prefix.length))).at(-1));}catch{}
      }
    }catch{status('Browser storage unavailable. Use a portable download.');}
    const menu=$('versions');
    menu.replaceChildren(new Option('Choose a saved version…',''));
    for(const row of revisions.sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))){
      menu.add(new Option(row.title+' · '+new Date(row.time).toLocaleString()+' · '+row.note,row.id));
    }
  }
  function refresh(){
    const m=current(),entries=historyOf(m),last=entries.at(-1);
    $('fork-mode').disabled=!last;
    $('fork-mode').value=last?'revision':'branch';
    $('v-title').value=last?.title||'';
    $('v-title').readOnly=!!last;
    $('v-author').value=last?.author||'';
    $('v-note').value='';
    $('version-root').textContent='Starting point · '+(m.lineage?.root||origin(m));
    const history=$('version-history');
    history.replaceChildren();
    for(const r of [...entries].reverse()){
      const li=document.createElement('li');
      li.textContent=r.title+' · '+r.author+' · '+new Date(r.time).toLocaleString()+' · '+r.kind+' · '+r.note+(r.summary?' · '+r.summary:'');
      history.append(li);
    }
    $('v-share').hidden=true;
    $('v-draft').value='';
    status('');
    list();
  }
  function origin(m){
    if(m.modules)return "Independent assembly · Domus kit";
    if(m===primary||(!m.lineage&&JSON.stringify(m)===JSON.stringify(primary)))return base.commit;
    return m.derivedFrom===base.commit?base.commit:'Untracked model · '+m.revision.slice(0,170);
  }
  $('fork-mode').onchange=()=>{
    const branch=$('fork-mode').value==='branch';
    $('v-title').readOnly=!branch;
    $('v-title').value=branch?'':historyOf(current()).at(-1).title;
  };
  $('v-open').onclick=safe(()=>{
    requireValue($('versions').value,'Select a saved version first.');
    restore(read($('versions').value));show();status('Opened a saved copy. Undo returns to your previous work.');
  });
  $('v-save').onclick=safe(()=>{
    const m=current();
    const next=record(m,{title:$('v-title').value,author:$('v-author').value,note:$('v-note').value.trim().replace(/\s+/g,' '),kind:$('fork-mode').value},origin(m));
    const last=next.lineage.entries.at(-1);
    let previous;
    if(!m.lineage&&next.lineage.root===base.commit)previous=primary;
    if(m.lineage)try{previous=read(last.parent);}catch{}
    if(previous)last.summary=describeChanges(previous,next);
    const json=JSON.stringify(next);
    requireValue(new Blob([json]).size<=8000000,'File exceeds the editor’s 8 MB import limit.');
    let stored=false;
    try{localStorage.setItem(prefix+last.id,json);stored=true;}catch{}
    latest={id:last.id,json};
    restore(next);
    show();
    save('Domus-'+last.id.slice(0,8)+'.json',json);
    status(stored?'Saved in this browser. Keep the downloaded JSON to reopen elsewhere.':'Browser storage unavailable or full. Keep the downloaded JSON.');
  });
  $('v-full').onclick=safe(()=>save('Domus-design-brief.json',JSON.stringify(complete(current()),null,2)));
  $('v-developer').onclick=safe(()=>save('Domus-developer-brief.json',JSON.stringify(complete(current(),true),null,2)));
  $('v-prepare').onclick=safe(()=>{
    const m=current(),r=historyOf(m).at(-1);
    requireValue(r,'Save your first variation before preparing a contribution.');
    requireValue(JSON.stringify(m)===(latest?.id===r.id?latest.json:JSON.stringify(read(r.id))),'Save a new revision to include your latest changes.');
    const target=$('v-target').selectedOptions[0].textContent;
    const body=[target,r.title+' — '+r.author,r.note,r.summary||'', 'Parent · '+r.parent,'Version · '+r.id,
      'Base · '+m.lineage.root,'Model revision · '+m.revision,'Box overlaps · '+check(m).length,
      'Please review the design before adoption. I can provide the saved model separately.'].join('\n');
    $('v-draft').value=body;
    $('v-share').hidden=false;
    $('v-issue').onclick=()=>{
      const url=repo+'/issues/new?'+new URLSearchParams({title:'Domus · '+target,body:$('v-draft').value});
      window.open(url,'_blank','noopener,noreferrer');
    };
    $('v-contact').href=site+'team/#contact';
    status('Review the text and remove anything private. GitHub opens a public issue draft. You decide whether to submit.');
  });
  return refresh;
}
