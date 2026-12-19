import {mirrorWidth,defaults,fields,revise,brief,parseProposal} from './openings.js?v=11';

const $=id=>document.getElementById(id);
const num=n=>Number(n.toFixed(2));
const label=(x,y,txt,size=450,fill='#203c37')=>`<text x="${x}" y="${y}" fill="${fill}" font-family="Arial,sans-serif" text-anchor="middle" font-size="${size}">${txt}</text>`;
const rect=(x,y,w,h,fill)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
// A plan section at 1.2 m, omitting overhead masonry so a passage stays visible.
// Labels come from fixed strings only. No uploaded file supplies SVG markup.
export function sheet(m,state,p,t=(en)=>en){
  const ink='#304852', red='#c23829', teal='#08796b', paper='#fffdf6';
  const after=state==='after';
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="9750 3740 10700 16800" role="img" aria-label="${t('Kitchen and office plan','Plano de cocina y despacho')}">
  ${rect(9750,3740,10700,16800,paper)}
  ${rect(9750,5182,3153,9450,'#e8eddb')}
  ${rect(13208,6934,3912,5944,'#f8f0e2')}
  ${rect(13208,14935,3962,4572,'#f8f0e2')}`;
  for(const c of m.components){
    if(c.level!=='L1'||!c.box)continue;
    const [x,y,z,w,d,h]=c.box;
    if(z>1200||z+h<=1200||x>20450||y>20540||x+w<9750||y+d<3740)continue;
    const paint=c.id==='L1_rev_office_door'?'#e69734':c.id.startsWith('L1_rev_portal')?teal:
      ({door:'#bf7332',window:'#45aabd',hatch:'#87647c'})[c.family]||ink;
    svg+=rect(x,y,w,d,paint);
  }
  for(const [x,y,a,b,s] of [
    [15190,4500,'Dining','Comedor',410],[15170,10050,'Kitchen','Cocina',590],
    [15200,17450,'Office','Despacho',575],[11960,18420,'Pantry','Despensa',355],
    [11290,9720,'Outside','Patio',405],[11290,10250,'courtyard','exterior',405],
    [18840,9720,'Inside','Patio',405],[18840,10250,'courtyard','interior',405],
    [18850,18150,'Bath','Baño',380]]){
    svg+=label(x,y,t(a,b),s);
  }
  svg+='<path d="M19450 6280v-990m-220 300 220-300 220 300" stroke="#304852" stroke-width="45" fill="none"/>'+label(19450,5090,'N',340);
  if(state==='mark'){
    svg+=`<g stroke="${red}" stroke-width="110" fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="M14160 6420l70 520m-240-210 240 210 110-275M16170 6430l40 470m-240-180 240 180 130-250M14760 6650l810 710m40-1060-890 1090"/>
      <path d="M17080 7030l110 50-80 1350M17070 11600l140-70-55 1280M13015 15230l115 790"/>
      <path d="M12790 14400c-1000 390-1200 2030-100 2280 970 220 2090-2000 990-2290-850-260-1430 520-1690 940"/>
    </g>`;
  }
  // Derive both swings from the plan so they match the solids and exports.
  for(const id of ['L1_office_bath_o0','L1_rev_office_door']){
    const door=m.components.find(c=>c.id===id);
    if(!door)continue;
    const [x,y,,depth,w]=door.box,west=id==='L1_rev_office_door';
    svg+='<path fill="none" stroke="'+(west?teal:ink)+'" stroke-width="38" stroke-dasharray="95 62" d="M'+(west?x+depth:x)+' '+y+'h'+(west?w:-w)+'a'+w+' '+w+' 0 0 '+(west?1:0)+' '+(west?-w:w)+' '+w+'"/>';
  }
  if(after){
    svg+='<g fill="none" stroke="#08796b" stroke-width="44" stroke-dasharray="100 70">';
    if(p.north)svg+=`<path d="M${15189.2-p.north/2} 6782h${p.north}"/>`;
    if(p.portal)svg+=`<path d="M17272 ${9906-p.portal/2}v${p.portal}"/>`;
    svg+='</g>';
  }
  if(state!=='before')for(const [i,[key]] of fields.entries()){
    if(after&&!p[key])continue;
    const [x,y]=[[11900,15430],[18580,11260],[13600,5800]][i];
    svg+='<circle cx="'+x+'" cy="'+y+'" r="373" fill="'+(after?teal:red)+'"/>'+label(x,y+145,i+1,430,'#fffdf6');
  }
  svg+='<path d="M10200 20000h2000m-2000-100v200m1000-200v200m1000-200v200" stroke="#304852" stroke-width="38"/>'+label(12800,20105,'2 m',325);
  return svg+'</svg>';
}
export function mountRevision(model,t,openView,openCosts){
  let p=defaults(),result,state='mark';
  const saved={...p};
  function save(name,text,type){
    const a=document.createElement('a');a.download='Domus-'+name;
    a.href=URL.createObjectURL(new Blob([text],{type}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  function show(view){
    state=view;
    for(const b of document.querySelectorAll('[data-revision]'))b.setAttribute('aria-pressed',b.dataset.revision===state);
    $('study-plan').innerHTML=sheet(state==='after'?result.next:model,state,p,t);
    $('study-key').textContent=state==='mark'?t('Redrawn markup · red marks show intent','Croquis reproducido · intenciones en rojo'):
      state==='after'?t('Teal · new edges and passages. Door swings are illustrative.','Verde · nuevos bordes y pasos. Giros de puertas ilustrativos.'):
      t('Original plan · existing doors in ochre','Plano original · puertas existentes en ocre');
    $('study-walk').textContent=state==='after'?t('Walk the proposal ↗','Visitar la propuesta ↗'):t('Walk the original ↗','Visitar el original ↗');
  }
  function refresh(){
    result=revise(model,p);
    $('study-review').href='https://opensourceecology.github.io/iconic-cad/building.html?'+new URLSearchParams({case:'openings',office:p.office,portal:p.portal,north:p.north});
    const fmt=n=>num(n).toLocaleString(t('en-US','es-DO'),{minimumFractionDigits:2});
    const net=result.built-result.removed;
    $('study-diff').textContent=(net>=0?'+':'−')+fmt(Math.abs(net))+' m³ '+t('net wall volume','de muro neto')+' · +'+result.door+' '+t('door','puerta');
    $('study-vol').textContent=fmt(result.removed)+' m³ '+t('omitted','omitidos')+' / '+fmt(result.built)+' m³ '+t('added','añadidos');
    show(state);
  }
  function render(){
    const controls=$('study-inputs');controls.replaceChildren();
    fields.forEach(([k,en,es,min,max],i)=>{
      const row=document.createElement('div'),title=document.createElement('label'),out=document.createElement('output');
      const toggle=document.createElement('input'),range=document.createElement('input');
      const name=t(en,es);
      Object.assign(toggle,{type:'checkbox',checked:!!p[k]});
      Object.assign(range,{type:'range',min,max,step:k==='office'?0.1:1,value:saved[k],disabled:!p[k]});
      range.setAttribute('aria-label',name+' (mm)');out.value=p[k]?p[k]+' mm':'—';
      const match=k==='office'?document.createElement('button'):null;
      const updateMatch=()=>{
        if(!match)return;
        match.hidden=!p.office;
        match.disabled=p.office===mirrorWidth;
        match.className=match.hidden||match.disabled?'':'textlink';
        match.textContent=match.disabled?t('Matches inside door','Igual a la puerta interior'):t('Match inside door ↺','Igualar a la puerta interior ↺');
      };
      if(match)match.onclick=()=>{range.value=mirrorWidth;range.oninput();};
      toggle.onchange=()=>{
        if(!toggle.checked&&fields.filter(([key])=>p[key]).length===1){toggle.checked=true;return;}
        p[k]=toggle.checked?saved[k]:0;range.disabled=!p[k];out.value=p[k]?p[k]+' mm':'—';
        state='after';updateMatch();refresh();
      };
      range.oninput=()=>{p[k]=saved[k]=Number(range.value);out.value=p[k]+' mm';state='after';updateMatch();refresh();};
      title.append(toggle,(i+1)+' · '+name);row.append(title,out,range);
      if(k==='office'){updateMatch();row.append(match);}
      controls.append(row);
    });
    refresh();
  }
  for(const b of document.querySelectorAll('[data-revision]'))b.onclick=()=>show(b.dataset.revision);
  $('study-reset').onclick=()=>{p=defaults();Object.assign(saved,p);state='mark';render();};
  $('study-plan-save').onclick=()=>save(state+'.svg',sheet(state==='after'?result.next:model,state,p,t),'image/svg+xml');
  $('study-brief').onclick=()=>save('openings-brief.json',JSON.stringify(brief(p),null,2),'application/json');
  $('study-patch').onclick=()=>save('openings.json',JSON.stringify(parseProposal(p),null,2),'application/json');
  $('study-cost').onclick=()=>openCosts(result.next,t,null,model);
  $('study-walk').onclick=()=>openView('passage',13,state==='after'?result.next:model);
  return render;
}
