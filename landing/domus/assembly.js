// A separate ground-floor study. Its only inputs are library keys, checked dimensions and placement.
import {design,designs} from './kit.js?v=6';
export function assemble(modules){
  if(!Array.isArray(modules)||!modules.length||modules.length>30)throw Error('Choose 1–30 modules');
  let width=0,depth=0;
  const components=[];
  for(const [i,{id,parameters,x,y,z,turn}] of modules.entries()){
    const study=design(id,parameters);
    if(![x,y,z].every(n=>Number.isInteger(n)&&n>=0&&n<=60000)||![0,90,180,270].includes(turn))throw Error('Check the position and rotation');
    const a=Math.max(...study.parts.map(c=>c.box[0]+c.box[3]));
    const b=Math.max(...study.parts.map(c=>c.box[1]+c.box[4]));
    for(const part of study.parts){
      const [u,v,h,w,d,f]=part.box;
      const [dx,dy,dw,dd]=turn===0?[u,v,w,d]:turn===90?[b-v-d,u,d,w]:turn===180?[a-u-w,b-v-d,w,d]:[v,a-u-w,d,w];
      const box=[x+dx,y+dy,z+h,dw,dd,f].map(n=>+n.toFixed(3));
      width=Math.max(width,box[0]+dw);depth=Math.max(depth,box[1]+dd);
      for(const other of components){
        const o=other.box;
        if([0,1,2].every(j=>Math.min(o[j]+o[j+3],box[j]+box[j+3])-Math.max(o[j],box[j])>.1))
          throw Error('Overlap with module '+other.moduleNumber);
      }
      components.push({id:'L1_module_'+(i+1)+'_'+id+'_'+part.name,level:'L1',family:part.family,source:'kit',name:id+' · '+part.name,box,moduleNumber:i+1});
    }
  }
  if(components.length>2000)throw Error('Too many components');
  return {schema:'iconic.building/1',title:'Domus · module assembly',revision:'modules/1',units:'mm',
    levels:[{id:'L1',origin:[0,0,0],extent:[width,depth]},{id:'L2',origin:[0,0,4876.8],extent:[width,depth]}],
    sources:{kit:'Domus library · independent layout, rectangular envelopes'},zones:[],
    basis:{geometry:'Independent module layout. L2 is empty. Arch envelopes are rectangular. Price modules separately.'},
    modules:structuredClone(modules),components};
}
export function mountAssembly($,t,editor,download){
  const rows=[],kind=$('kind'),parameters=$('dimensions'),list=$('placed'),view=$('drawing');
  for(const item of designs)kind.add(new Option(t(...item.name),item.id));
  const read=key=>$(key).valueAsNumber;
  const fields=()=>{
    parameters.replaceChildren();
    for(const [key,en,es,min,max,value,step] of designs.find(d=>d.id===kind.value).params){
      const label=document.createElement('label'),input=document.createElement('input');
      label.textContent=t(en,es);
      Object.assign(input,{type:'number',name:key,min,max,value,step,required:true});
      label.append(input);parameters.append(label);
    }
  };
  kind.onchange=fields;kind.value='court';fields();
  function render(){
    const m=rows.length?assemble(rows):null;
    list.replaceChildren();view.replaceChildren();
    $('no-parts').hidden=!!m;
    $('layout-file').disabled=!m;
    $('layout-open').hidden=!m;
    $('remove').disabled=!m;
    $('module-feedback').textContent='';
    if(!m)return;
    const [w,d]=m.levels[0].extent;
    const margin=Math.max(w,d)*.08;
    view.setAttribute('viewBox',[-margin,-margin,w+2*margin,d+2*margin].join(' '));
    for(const part of m.components){
      const rect=document.createElementNS(view.namespaceURI,'rect');
      const [x,y,,width,height]=part.box;
      for(const [k,v] of Object.entries({x,y,width,height,fill:part.moduleNumber===rows.length?'#b1562a':'#285247',stroke:'#fffdf6','stroke-width':8,opacity:.8}))rect.setAttribute(k,v);
      view.append(rect);
    }
    for(const r of rows){
      const li=document.createElement('li');
      li.textContent=t(...designs.find(d=>d.id===r.id).name)+' · '+[r.x,r.y,r.z].join(', ')+' mm · '+r.turn+'°';
      list.append(li);
    }
    const link=editor+'?'+new URLSearchParams({assembly:JSON.stringify(rows)});
    $('layout-open').hidden=link.length>7500;
    $('layout-open').href=link;
    $('mx').value=Math.ceil(w);$('my').value=0;$('mz').value=0;
  }
  $('assembly').onsubmit=e=>{
    e.preventDefault();
    const params=Object.fromEntries([...parameters.querySelectorAll('input')].map(el=>[el.name,el.valueAsNumber]));
    const row={id:kind.value,parameters:params,x:read('mx'),y:read('my'),z:read('mz'),turn:Number($('turn').value)};
    try{assemble([...rows,row]);}catch(e){
      $('module-feedback').textContent=t(e.message+'. Adjust the dimensions or placement.','Revisa las medidas y la posición. Evita solapamientos.');return;
    }
    rows.push(row);render();
  };
  $('remove').onclick=()=>{rows.pop();render();if(!rows.length)$('mx').value=0;};
  $('layout-file').onclick=()=>download('Domus-modules.json',assemble(rows));
  render();
}
