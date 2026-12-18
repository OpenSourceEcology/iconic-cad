// Feet in the design brief, millimetres in the building model. The 2 ft
// difference is a coordination zone, never a design thickness for a slab.
export const sectionFields=[
  ['rise','Floor to floor','Entre plantas',11,20],
  ['clear','Ground clear height','Altura libre inferior',9,19.5],
  ['high','L2 to outside peak','Planta alta a borde exterior',11,20],
  ['low','L2 to court edge','Planta alta al patio',9,19.5],
  ['pitch','Preferred outer pitch','Pendiente exterior',0,4]
];
export const initialSection={rise:16,clear:14,high:16,low:12,pitch:4};
const mm=feet=>Number((feet*304.8).toFixed(3));
export function checkSection(p){
  for(const [key,,,min,max] of sectionFields){
    if(!Number.isFinite(p?.[key])||p[key]<min||p[key]>max||!Number.isInteger(p[key]*4))throw Error('Invalid section dimension · '+key);
  }
  if(p.clear>p.rise-.5||p.low>p.high-.5)throw Error('Allow at least 0.5 ft between each pair of levels for this study.');
}
export function sectionModel(source,p){
  checkSection(p);
  const m=structuredClone(source);
  const previous=m.basis.section;
  checkSection(previous);
  const top=(part,s)=>mm(part==='ground'?s.clear:part==='outer'?s.high:part==='inner'?s.low:s.rise+s.low);
  if(m.levels[1].origin[2]!==mm(previous.rise))throw Error('The upper level was changed independently.');
  for(const c of m.components){
    if(!c.sectionTop)continue;
    const b=c.box;
    if(!['ground','outer','inner','pier'].includes(c.sectionTop)||!b||Math.abs(b[2]+b[5]-top(c.sectionTop,previous))>.01)
      throw Error('Review the custom top of '+c.id+' before changing heights.');
    const height=top(c.sectionTop,p)-b[2];
    if(height<1)throw Error('Insufficient clearance at '+c.id);
    b[5]=Number(height.toFixed(3));
  }
  m.levels[1].origin[2]=mm(p.rise);
  m.basis.section={...p};
  m.revision=source.revision.split('/section/')[0]+'/section/'+sectionFields.map(([k])=>p[k]).join('-');
  return m;
}

// Runs between the outer wall faces and the court rim, in feet. The west
// section cuts through the service room. North and south have equal runs.
export const runs=[16.5,22+8/12,27+4/12];
export function roofProfile(p){
  checkSection(p);
  const drop=p.high-p.low;
  const direct=runs.map(run=>12*drop/run);
  // An intermediate ring with a common elevation keeps the corners joined.
  // Use one plane where the desired pitch would already be too shallow.
  const split=p.pitch>0&&p.pitch>Math.max(...direct);
  const fall=split?drop*.75:0,run=split?fall*12/p.pitch:0;
  const inside=runs.map(span=>12*(drop-fall)/(span-run));
  return {direct,inside,run,fall,split};
}
function describeRoof(p,t){
  const {direct,inside,run,split}=roofProfile(p);
  const ft=n=>Number(n.toFixed(2))+'′';
  const pitches=list=>list.map(n=>Number(n.toFixed(2))+':12').join(' · ');
  const side=t('West / north & south / east','Oeste / norte y sur / este');
  return (split?t('Outer slope ','Pendiente exterior ')+p.pitch+':12'+t(' for ',' en ')+ft(run)+t(' of run. Inner slopes',' de recorrido. Pendientes interiores'):
    t('Single slopes to hold both heights','Pendientes para mantener ambas alturas'))+
    ' · '+pitches(inside)+'\n'+side+' · '+runs.map(ft).join(' / ')+
    (split?'\n'+t('Single slopes for comparison','Pendientes únicas')+' · '+pitches(direct):'')+
    '\n'+t('Continuous 4:12 would end at ','Con 4:12 continuo, el borde queda a ')+runs.map(r=>ft(p.high-r/3)).join(' / ')+t(' above L2.',' sobre la planta alta.');
}

// Diagrammatic transverse section. The two tank symbols are projected from
// different depths. Posts indicate intent only, without setting out a grid.
export function elevation(p,t=en=>en){
  checkSection(p);
  const scale=360/(p.rise+p.high),y=feet=>428-feet*scale;
  const floor=y(p.rise),beam=y(p.clear),peak=y(p.rise+p.high),low=y(p.rise+p.low);
  const {run,fall,split,direct}=roofProfile(p);
  const bend=split?'L'+(118+367*run/runs[0])+' '+(peak+scale*fall):'';
  const roof='M118 '+peak+bend+'L485 '+low;
  const text=(x,y,s,c='#19382f',size=18)=>'<text x="'+x+'" y="'+y+'" text-anchor="middle" font-family="Arial,sans-serif" fill="'+c+'" font-size="'+size+'">'+s+'</text>';
  const rect=(x,y,w,h,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+c+'"/>';
  const dimension=(x,y,v)=>rect(x-30,y-17,60,25,'#fffaf0')+text(x,y+1,v+'′');
  const tank=(x,w,h)=>'<rect x="'+x+'" y="'+(floor-h)+'" width="'+w+'" height="'+h+'" rx="10" fill="#347973"/>'+rect(x+8,floor-h-4,w-16,5,'#19382f')+rect(x+5,floor-h+10,w-10,3,'#8cc6bc');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 620 486" role="img" aria-label="${t('Concept section through the tank room','Corte conceptual de la sala de tanques')}" style="display:block;width:100%">
  ${rect(0,0,620,486,'#fffaf0')}
  <path d="${roof}V${floor}H118Z" fill="#f4ecd9"/>
  ${rect(118,floor,367,beam-floor,'#ad906d')}${rect(91,floor,410,.5*scale,'#354b4e')}
  ${rect(118,peak,10,floor-peak,'#354b4e')}${rect(475,low,10,floor-low,'#354b4e')}
  ${rect(118,beam,15,428-beam,'#627778')}${rect(470,beam,15,428-beam,'#627778')}
  <path d="${roof}" transform="translate(0,-3)" fill="none" stroke="#b45f38" stroke-width="10"/>
  <path d="M57 ${floor}H563M91 428H507" stroke="#304852" stroke-width="3"/>
  <path d="M68 ${peak}H118M485 ${low}H552M68 ${peak}V428H118M485 ${beam}H552V428H485M552 ${low}V${floor}" stroke="#7e9084" stroke-width="1.5" stroke-dasharray="5 4" fill="none"/>
  ${text(310,34,(split?p.pitch:Number(direct[0].toFixed(2)))+':12','#99431e')}
  ${text(155,34,t('Outside edge','Exterior'))}${text(468,34,t('Courtyard','Patio'))}
  ${dimension(61,(peak+floor)/2,p.high)}${dimension(554,(low+floor)/2,p.low)}
  ${dimension(61,(floor+428)/2,p.rise)}${dimension(554,(beam+428)/2,p.clear)}
  ${tank(200,6.33*scale,7*scale)}${tank(335,4.17*scale,5.83*scale)}
  ${text(303,beam+(428-beam)*.46,t('Concrete frame','Pórtico de hormigón'),'#19382f',23)}
  ${text(303,beam+(428-beam)*.46+29,t('Column positions pending','Posición de pilares por definir'),'#816345',16)}
  ${text(310,463,t('Section study · projected tanks','Corte conceptual · tanques proyectados'),'#536b60',17)}
  </svg>`;
}

// Keep paired sliders at least six inches apart. This is a geometry limit.
export function sectionControls(host,p,t,refresh){
  host.replaceChildren();
  const inputs={};
  const notes=document.createElement('p');
  notes.style.cssText='white-space:pre-line;font:14px/1.55 Arial,sans-serif;margin:12px 0';
  function sync(){
    for(const [key] of sectionFields){
      const [el,out]=inputs[key];el.value=p[key];out.value=key==='pitch'?(p.pitch?p.pitch+':12':t('Single','Única')):p[key]+'′';
    }
    notes.textContent=describeRoof(p,t);
    refresh();
  }
  for(const [key,en,es,min,max] of sectionFields){
    const label=document.createElement('label'),el=document.createElement('input'),out=document.createElement('output');
    label.style.cssText='display:block;font-size:16px;margin-bottom:16px';
    out.style.float='right';el.style.width='100%';
    Object.assign(el,{type:'range',min,max,step:.25});
    el.setAttribute('aria-label',t(en,es));inputs[key]=[el,out];
    el.oninput=()=>{
      p[key]=el.valueAsNumber;
      for(const [a,b] of [['rise','clear'],['high','low']]){
        if(p[a]-p[b]<.5){
          if(key===a)p[b]=p[a]-.5;else p[a]=p[b]+.5;
        }
      }
      sync();
    };
    label.append(t(en,es),out,el);host.append(label);
  }
  host.append(notes);sync();
}
