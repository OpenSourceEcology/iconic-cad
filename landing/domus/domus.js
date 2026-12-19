import {sectionControls,sectionModel,elevation} from './section.js';
import {mountKit} from './kit.js?v=6';
import {album,viewer} from './tour.js?v=11';
import {mountRevision} from './redline.js?v=11';
import {openCosts} from './costs.js?v=5';
const $=id=>document.getElementById(id);
let es=new URLSearchParams(location.search).get('lang')==='es';
const say=(en,spanish)=>es?spanish:en;
const translated=[...document.querySelectorAll('[data-es]')].map(node=>[node,node.cloneNode(true)]);
const steps=[
 [0,'Shop',['The shop','El local'],['The shop and garage flank the entrance to the house. The garage has its own street frontage, a site for a second shop in Malone’s original proposal.','El local y el garaje flanquean la entrada de la casa. En la propuesta original de Malone, el frente independiente del garaje permite convertirlo en un segundo local.']],
 [0,'Court',['The courtyard','El patio central'],['Four columns rise through both floors at the corners of the shallow pool. The covered gallery links the entrance to the kitchen.','Cuatro columnas de doble altura enmarcan el estanque. La galería cubierta comunica la entrada con la cocina.']],
 [0,'Kitchen',['At the kitchen window','La ventana de la cocina'],['The kitchen faces the courtyard and opens to the garden through a serving hatch. Malone’s two movable worktables can form a single long island.','La cocina da al patio y se comunica con el jardín por un pasaplatos. Las dos mesas móviles de Malone pueden formar una sola isla alargada.']],
 [0,'Garden',['A private garden','Un jardín privado'],['The garden occupies the rear of the lot, beside the kitchen. A workshop, laundry and storeroom line its southern edge.','El jardín ocupa el fondo del solar, junto a la cocina. El taller, el lavadero y el almacén se alinean a lo largo del borde sur del plano.']],
 [1,'Granny flat',['Room for relatives','Espacio para la familia'],['An independent apartment for extended family wraps around two sides of the courtyard, with its own entrance off the gallery.','Un apartamento independiente para familiares rodea dos lados del patio y tiene su propia entrada desde la galería.']],
 [1,'Rental 1BR',['The rental apartment','El apartamento de alquiler'],['The second apartment has one bedroom, a kitchen and a bathroom. Its separate entrance gives a tenant direct access from the gallery.','El segundo apartamento dispone de un dormitorio, cocina y baño. El inquilino tiene entrada independiente desde la galería.']],
 [1,'Water plant',['Water and power','Agua y electricidad'],['The water plant groups the tanks, pumps and filters in a dedicated room. The electrical equipment occupies the adjoining room.','El cuarto de agua reúne los tanques, las bombas y los filtros. Los equipos eléctricos están en el cuarto contiguo.']],
 [2,'',['Look through both floors','Mira entre las plantas'],['Rotate the model and separate the floors to see the upper gallery and the four courtyard columns.','Gira el modelo y separa las plantas para ver la galería superior y las cuatro columnas del patio.']]
];
const source=$('domus-data').textContent;
const model=JSON.parse(source);
$('model-download').href=URL.createObjectURL(new Blob([source],{type:'application/json'}));
let current=0;
function label(tag,txt,cls){
  const node=document.createElement(tag);node.textContent=txt;node.className=cls||'';return node;
}
function svg(tag,attrs){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
  return node;
}
const colors={water:'#398282',column:'#af4b26',thermal:'#a95c36',electrical:'#756482',hvac:'#618867',
  door:'#bc8757',window:'#74a8b4',garage:'#b88256',hatch:'#ab875c',deck:'#e7dbc2',wall:'#203e36'};
function plan(f){
  const l=model.levels[f], [w,h]=l.extent, host=$('drawing');
  const sheet=svg('svg',{viewBox:'-900 -900 '+(w+1800)+' '+(h+1800),'aria-hidden':true});
  host.replaceChildren(sheet);
  const rect=(x,y,width,height,fill)=>sheet.append(svg('rect',{x,y,width,height,fill}));
  rect(0,0,w,h,'#efe8d7');
  for(const z of model.zones.filter(z=>z.level===l.id)){
    const [x,y,a,b]=z.rect;
    rect(x,y,a,b,z.name==='Garden'?'#c1d1ac':z.name==='Open to below'?'#cce1da':z.name===steps[current][1]?'#f3c48b':'#fffaf0');
    if(z.name==='Garden')for(const [u,v,r] of [[.16,.17,1200],[.26,.25,1600],[.79,.8,1280],[.85,.66,780],[.17,.75,1100],[.76,.15,900]]){
      sheet.append(svg('circle',{cx:x+u*a,cy:y+v*b,r,fill:'#8ba678',opacity:.5,stroke:'#577151','stroke-width':25}));
    }
  }
  const parts=model.components.filter(c=>c.box&&c.level===l.id&&c.family!=='deck');
  for(const c of parts.sort((a,b)=>Number(!!a.opening)-Number(!!b.opening))){
    const [x,y,,width,height]=c.box;
    rect(x,y,width,height,colors[c.family]);
  }
  for(const [i,[floor,name,t]] of steps.entries()){
    if(f!==floor)continue;
    const [x,y,a,b]=model.zones.find(z=>z.level===l.id&&z.name===name).rect;
    const mark=label('button',i+1,'spot');
    mark.style.left=100*(900+x+a/2)/(w+1800)+'%';mark.style.top=100*(900+y+b/2)/(h+1800)+'%';
    mark.setAttribute('aria-label',say(...t));mark.setAttribute('aria-pressed',i===current);
    mark.onclick=()=>{show(i);host.querySelector('[aria-pressed=true]').focus({preventScroll:true});};
    host.append(mark);
  }
  $('scale').textContent=es?(w/1000).toFixed(2)+' × '+(h/1000).toFixed(2)+' m   ·   calle →':(f?'82′ 6″':'124′ 9″')+' × 65′   ·   street →';
}
function axon(){
  const angle=Number($('angle').value)*Math.PI/180,s=Math.sin(angle),c=Math.cos(angle);
  const lift=Number($('lift').value);
  const shapes=[],bounds=[];
  for(const obj of model.components){
    if(!obj.box)continue;
    const l=model.levels[obj.level==='L1'?0:1];
    const [x,y,z,w,d,h]=obj.box;
    const points=Array.from({length:8},(_,i)=>{
      const X=x+l.origin[0]+(i&1?w:0),Y=y+l.origin[1]+(i&2?d:0),Z=z+l.origin[2]+(i&4?h:0)+(l.id==='L2'?lift:0);
      const point=[X*c+Y*s,(Y*c-X*s)*.52-Z*.85,(Y*c-X*s)*.85+Z*.52];
      bounds.push(point);return point;
    });
    const faces=[s<=0?[1,3,7,5]:[0,2,6,4],c>=0?[2,3,7,6]:[0,1,5,4],[4,5,7,6]];
    const depth=points.reduce((sum,p)=>sum+p[2],0)/8;
    shapes.push({depth,points,faces,color:obj.family==='wall'?'#b8a488':colors[obj.family]});
  }
  const X=bounds.map(p=>p[0]),Y=bounds.map(p=>p[1]),x=Math.min(...X),y=Math.min(...Y);
  const sheet=svg('svg',{viewBox:[x-1000,y-1000,Math.max(...X)-x+2000,Math.max(...Y)-y+2000].join(' ')});
  for(const part of shapes.sort((a,b)=>a.depth-b.depth)){
    part.faces.forEach((ids,j)=>sheet.append(svg('polygon',{
      points:ids.map(i=>part.points[i].slice(0,2).join(',')).join(' '),fill:part.color,
      stroke:'#544b37','stroke-width':15,opacity:[.74,.88,1][j]})));
  }
  $('drawing').replaceChildren(sheet);
  $('scale').textContent=say('Concept volumes · roof omitted','Volúmenes conceptuales · sin cubierta');
}
function show(n){
  current=(n+steps.length)%steps.length;
  const [f,,title,description]=steps[current];
  document.querySelectorAll('[data-floor]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.floor===f));
  $('place').replaceChildren(label('div','0'+(current+1)+' / 08','index'),label('h3',say(...title)),label('p',say(...description)));
  $('rotate').hidden=f!==2;
  if(f===2)axon();else plan(f);
}
function water(){
  const [a,r,d]=['area','rainfall','demand'].map((id,i)=>{
    const v=Number($(id).value);$(id+'Out').textContent=v.toLocaleString(es?'es-DO':'en-US')+[' m²',' mm',' L'][i];return v;
  });
  const got=a*r*.75/365, ratio=Math.round(100*got/d);
  $('ratio').textContent=ratio+'%';
  $('fill').style.height=Math.min(100,ratio)+'%';
  $('litres').textContent=Math.round(got).toLocaleString(es?'es-DO':'en-US');
  $('gap').textContent=Math.round(Math.abs(got-d)).toLocaleString(es?'es-DO':'en-US');
  $('gaplabel').textContent=got<d?say('litres short per day','litros diarios de déficit'):say('litres above demand per day','litros diarios de excedente');
}
let selectedStudy;
const kit=mountKit(say,s=>selectedStudy=s);
const openView=viewer(model,say);
const scenes=album(say,openView);
const study=mountRevision(model,say,openView,openCosts);
document.querySelectorAll('[data-walk]').forEach(b=>b.onclick=()=>openView());
$('estimate').onclick=()=>openCosts(model,say);
$('price-part').onclick=()=>openCosts(model,say,selectedStudy);
const heights={...model.basis.section};
let variant;
function profile(){
  sectionControls($('heights'),heights,say,()=>{
    variant=sectionModel(model,heights);
    $('profile').innerHTML=elevation(heights,say);
    $('section-summary').textContent=(heights.rise+heights.high)+'′ '+say('to peak','hasta el techo')+' · '+
      (heights.rise-heights.clear)+'′ '+say('floor zone','entre pisos');
    $('section-edit').href='https://opensourceecology.github.io/iconic-cad/building.html?'+new URLSearchParams({case:'section',...heights});
  });
}
$('section-reset').onclick=()=>{Object.assign(heights,model.basis.section);profile();};
$('section-cost').onclick=()=>openCosts(variant,say,null,model);
$('section-walk').onclick=()=>openView('roofline',13,variant);
function language(){
  for(const a of document.querySelectorAll('[data-local]')){
    const u=new URL(a.href);u.searchParams.set('lang',es?'es':'en');a.href=u.href;
  }
  document.documentElement.lang=es?'es':'en';
  for(const a of document.querySelectorAll('[data-history]'))a.href=es?'history/es.html?v=11':'history/?v=11';
  $('atlas').href=es?'history/atlas-es.html?v=11':'history/atlas.html?v=11';
  for(const [el,original] of translated){
    if(es)el.textContent=el.dataset.es;else el.replaceChildren(...original.cloneNode(true).childNodes);
  }
  $('lang').textContent=es?'EN':'ES';$('lang').setAttribute('aria-label',es?'English':'Español');
  $('prev').setAttribute('aria-label',say('Previous','Anterior'));$('next').setAttribute('aria-label',say('Next','Siguiente'));
  kit();scenes();water();show(current);study();profile();
}
$('lang').onclick=()=>{es=!es;language();const u=new URL(location.href);u.searchParams.set('lang',es?'es':'en');history.replaceState(null,'',u);};
$('prev').onclick=()=>show(current-1);$('next').onclick=()=>show(current+1);
$('angle').oninput=$('lift').oninput=axon;
document.querySelectorAll('[data-floor]').forEach(b=>b.onclick=()=>show([0,4,7][b.dataset.floor]));
document.querySelectorAll('.sliders input').forEach(el=>el.oninput=water);
document.querySelectorAll('[data-area]').forEach(b=>b.onclick=()=>{$('area').value=b.dataset.area;water();});
$('reset').onclick=()=>{document.querySelectorAll('.sliders input').forEach(el=>el.value=el.defaultValue);water();};
language();
