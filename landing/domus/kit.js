// All dimensions in mm. The native compiler and the elevation use the same primitives.
export const designs=[
  {id:'arch',name:['Arch','Arco'],params:[
    ['span','Clear span','Luz libre',900,3000,1600,50],
    ['spring','Spring height','Altura de arranque',1800,2700,2100,50],
    ['pier','Pier width','Ancho de pilar',200,600,350,25]]},
  {id:'wall',name:['Masonry','Muro'],params:[
    ['length','Wall length','Largo del muro',2400,6500,4200,100],
    ['height','Wall height','Altura del muro',2400,6100,3000,100],
    ['window','Window width','Ancho de ventana',600,2000,1200,100]]},
  {id:'door',name:['Door','Puerta'],params:[
    ['width','Clear width','Ancho libre',700,1300,900,25],
    ['height','Clear height','Altura libre',1900,2600,2100,50],
    ['frame','Jamb width','Ancho de jamba',50,150,75,5]]},
  {id:'window',name:['Window','Ventana'],params:[
    ['width','Clear width','Ancho libre',600,3000,1500,50],
    ['height','Clear height','Altura libre',600,2100,1200,50],
    ['panes','Panes','Paños',1,5,3,1]]},
  {id:'roof',name:['Roof','Cubierta'],params:[
    ['length','Length','Largo',3000,14000,6000,100],
    ['width','Width','Ancho',2000,8000,4000,100],
    ['overhang','Overhang','Alero',0,1000,400,50]]},
  {id:'balcony',name:['Balcony','Balcón'],params:[
    ['length','Frontage','Frente',2000,7000,4500,100],
    ['depth','Projection','Vuelo',800,1500,1200,50],
    ['height','Rail height','Altura de baranda',900,1300,1100,50]]},
  {id:'court',name:['Courtyard','Patio'],params:[
    ['length','Pool length','Largo del estanque',3500,8000,5900,50],
    ['width','Pool width','Ancho del estanque',2000,5500,3700,50],
    ['pier','Column width','Ancho de columna',300,900,600,50]]},
  {id:'tank',name:['Cistern','Cisterna'],params:[
    ['length','Inside length','Largo interior',3500,8500,5900,50],
    ['width','Inside width','Ancho interior',2500,6000,3700,50],
    ['height','Internal depth','Profundidad interior',1400,3200,2200,50]]},
  {id:'solar',name:['Solar','Solar'],params:[
    ['cols','Panels per row','Paneles por fila',3,12,10,1],
    ['rows','Rows','Filas',1,6,4,1],
    ['watts','Watts per panel','Vatios por panel',350,600,500,25]]}
];
export function design(id,values){
  const spec=designs.find(t=>t.id===id);
  if(!spec)throw Error('Unknown study');
  const p={};
  for(const [k,,,min,max,initial,step] of spec.params){
    const v=values?.[k]??initial;
    if(!Number.isInteger(v)||v<min||v>max||(v-min)%step)throw Error('Invalid dimension '+k);
    p[k]=v;
  }
  const parts=[];
  const box=(name,family,x,y,z,w,d,h)=>parts.push({name,family,box:[x,y,z,w,d,h]});
  let metric;
  const {length:L,width:W,height:H,pier:P}=p;
  if(id==='arch'){
    const r=p.span/2;
    box('Portal','wall',0,0,0,p.span+2*P,300,p.spring+r+P);
    parts[0].void={x:P,spring:p.spring,radius:r};
    metric=[(p.spring+r)+' mm to crown',(p.spring+r)+' mm hasta la clave'];
  }else if(id==='wall'){
    const side=(L-p.window)/2;
    box('Left','wall',0,0,0,side,300,H);
    box('Right','wall',side+p.window,0,0,side,300,H);
    box('Below','wall',side,0,0,p.window,300,900);
    box('Above','wall',side,0,2100,p.window,300,H-2100);
    const area=((L*H-p.window*1200)/1e6).toFixed(2);
    metric=[area+' m² net wall face',area+' m² de muro neto'];
  }else if(id==='door'||id==='window'){
    const door=id==='door', f=door?p.frame:60, sill=door?0:f;
    const n=door?1:p.panes, glass=(W-(n-1)*40)/n;
    box('Left','wall',0,0,0,f,120,H+sill);
    box('Right','wall',W+f,0,0,f,120,H+sill);
    box('Head','wall',0,0,H+sill,W+2*f,120,f);
    if(!door)box('Sill','wall',f,0,0,W,120,f);
    for(let j=0;j<n;j++){
      const x=f+j*(glass+40);
      box(door?'Leaf':'Pane'+j,id,x,40,sill,glass,door?40:10,H);
      if(j)box('Mullion'+j,'wall',x-40,0,sill,40,120,H);
    }
    const area=(glass*n*H/1e6).toFixed(2);
    metric=door?[area+' m² door leaf',area+' m² de hoja']:[area+' m² glazing',area+' m² de vidrio'];
  }else if(id==='roof'){
    const a=L+2*p.overhang,b=W+2*p.overhang;
    box('Panel','deck',0,0,160,a,b,60);
    const n=Math.ceil((a-80)/600);
    for(let j=0;j<=n;j++)box('Joist'+j,'wall',j*(a-80)/n,0,0,80,b,160);
    const area=(a*b/1e6).toFixed(2);
    metric=[area+' m² flat roof study · '+(n+1)+' joists',area+' m² de cubierta plana · '+(n+1)+' viguetas'];
  }else if(id==='balcony'){
    box('Deck','deck',0,0,0,L,p.depth,150);
    box('Rail','wall',0,0,H+100,L,60,50);
    const n=Math.ceil((L-40)/135);
    for(let i=0;i<=n;i++)box('Bar'+i,'column',+(i*(L-40)/n).toFixed(2),10,150,40,40,H-50);
    const area=(L*p.depth/1e6).toFixed(2);
    metric=[area+' m² deck · front rail only',area+' m² de losa · solo baranda frontal'];
  }else if(id==='court'){
    box('Basin','water',P,P,0,L,W,150);
    for(let i=0;i<4;i++) box('Pier'+(i+1),'column',(i%2)*(L+P),Math.floor(i/2)*(W+P),0,P,P,5900);
    const area=(L*W/1e6).toFixed(2);
    metric=[area+' m² water surface · 4 piers',area+' m² de agua · 4 pilares'];
  }else if(id==='tank'){
    box('Base','water',0,0,0,L+400,W+400,200);
    box('Left','water',0,0,200,200,W+400,H);
    box('Right','water',L+200,0,200,200,W+400,H);
    box('Front','water',200,0,200,L,200,H);
    box('Back','water',200,W+200,200,L,200,H);
    const vol=(L*W*H/1e9).toFixed(1);
    metric=[vol+' m³ gross volume · before freeboard',vol+' m³ de volumen bruto · sin borde libre'];
  }else{
    for(let j=0;j<p.rows;j++)for(let i=0;i<p.cols;i++)box('PV'+(1+i+j*p.cols),'electrical',i*1150,j*2120,0,1130,2100,40);
    const kw=parts.length*p.watts/1000;
    metric=[kw+' kWp · '+parts.length+' illustrative modules',kw+' kWp · '+parts.length+' módulos ilustrativos'];
  }
  return {schema:'iconic.study-part/1',units:'mm',id,parameters:p,metric,parts,status:'concept'};
}
export function macro(study){
  // Only emit data regenerated from a known preset and range-checked numbers.
  const {id,parts}=design(study.id,study.parameters);
  const lines=['# Domus / geometric study in mm. No construction rating.',
    'import FreeCAD as App, Part','V=App.Vector','doc=App.newDocument("Domus_'+id+'")'];
  for(const p of parts){
    const [x,y,z,w,d,h]=p.box;
    lines.push('shape=Part.makeBox('+[w,d,h].join(',')+',V('+[x,y,z].join(',')+'))');
    if(p.void){
      const {x:left,spring:s,radius:r}=p.void;
      lines.push('opening=Part.makeBox('+[r*2,d+2,s+1].join(',')+',V('+left+',-1,-1))',
        'rounding=Part.makeCylinder('+r+','+(d+2)+',V('+(left+r)+',-1,'+s+'),V(0,1,0))',
        'shape=shape.cut(opening.fuse(rounding)).removeSplitter()');
    }
    lines.push('obj=doc.addObject("Part::Feature","'+p.name+'")','obj.Shape=shape');
  }
  return [...lines,'doc.recompute()','if App.GuiUp:','    Gui.activeDocument().activeView().viewAxonometric()','    Gui.activeDocument().activeView().fitAll()',''].join('\n');
}

function illustration(study,say){
  const {parts,id}=study;
  const top=['solar','court','roof'].includes(id);
  const w=Math.max(...parts.map(p=>p.box[0]+p.box[3]));
  const i=top?1:2, h=Math.max(...parts.map(p=>p.box[i]+p.box[i+3]));
  const scale=Math.min(490/w,305/h),line=1.6/scale;
  const elements=parts.map(({box,void:hole,family})=>{
    const [x,,,a]=box, y=top?box[1]:h-box[2]-box[5], b=box[i+3];
    if(hole){
      const {x:l,radius:r,spring:s}=hole;
      return `<path fill-rule="evenodd" d="M0 0H${w}V${h}H0Z M${l} ${h}v-${s}a${r} ${r} 0 0 1 ${2*r} 0v${s}Z"/><path d="M${l} ${h-s}h${2*r}" stroke-dasharray="${6/scale} ${6/scale}"/>`;
    }
    return `<rect x="${x}" y="${y}" width="${a}" height="${b}" fill="${family==='water'?'#3d756f':family==='electrical'?'#447384':'#71654b'}"/>`;
  });
  const sw=w*scale, sh=h*scale, dx=(600-sw)/2,dy=(350-sh)/2+16;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 440" role="img" aria-label="${id}">
  <g fill="#71654b" stroke="#f5d5a3" stroke-width="${line}" transform="translate(${dx} ${dy}) scale(${scale})">${elements.join('')}</g>
  <g stroke="#f5d5a3" transform="translate(${dx} ${dy+sh+18})"><path d="M0 -6v12M0 0h${sw}m0 -6v12"/></g>
  <g fill="#f5d5a3" text-anchor="middle" font-family="monospace" font-size="16">
  <text x="300" y="${dy+sh+59}">${w} mm</text>
  <text x="300" y="23">${top?say('PLAN','PLANTA'):say('ELEVATION','ALZADO')} · ${h} mm</text></g></svg>`;
}
export function mountKit(say,onStudy=()=>{}){
  const $=id=>document.getElementById(id);
  const requested=new URLSearchParams(location.search).get('part');
  let spec=designs.find(p=>p.id===requested)||designs[0], study=design(spec.id);
  function update(){
    onStudy(study);
    $('detail').innerHTML=illustration(study,say);
    $('metric').textContent=say(...study.metric);
    $('try').href='https://opensourceecology.github.io/iconic-cad/building.html?'+new URLSearchParams({study:study.id,...study.parameters});
  }
  function render(){
    $('types').replaceChildren();$('kitInputs').replaceChildren();
    for(const s of designs){
      const b=document.createElement('button');
      b.textContent=say(...s.name);b.setAttribute('aria-pressed',s===spec);
      b.onclick=()=>{spec=s;study=design(spec.id);render();$('types').querySelector('[aria-pressed=true]').focus({preventScroll:true});};
      $('types').append(b);
    }
    for(const [k,en,es,min,max,,step] of spec.params){
      const label=document.createElement('label'),output=document.createElement('output'),input=document.createElement('input');
      Object.assign(input,{type:'range',min,max,step,value:study.parameters[k]});
      const suffix=k==='watts'?' W':['cols','rows','panes'].includes(k)?'':' mm';
      output.value=input.value+suffix;
      input.oninput=()=>{study=design(spec.id,{...study.parameters,[k]:Number(input.value)});output.value=input.value+suffix;update();};
      label.append(say(en,es),output,input);$('kitInputs').append(label);
    }
    update();
  }
  function save(ext,content,mime){
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content],{type:mime}));
    a.download='Domus-'+spec.id+'.'+ext;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
  }
  $('params').onclick=()=>save('json',JSON.stringify(study,null,2),'application/json');
  $('macro').onclick=()=>save('FCMacro',macro(study),'text/plain');
  $('svg').onclick=()=>save('svg',illustration(study,say).replaceAll('#f5d5a3','#182e29'),'image/svg+xml');
  return render;
}
