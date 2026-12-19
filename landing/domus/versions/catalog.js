import {base} from '../brief.js';
import {revise} from '../openings.js?v=11';

// Only reviewed, repository-owned data files may be opened by a public link.
export const catalog=[
  {slug:'garden-kitchen',name:['A three-metre kitchen portal','Un portal de tres metros'],
   author:'Iconic CAD',image:'night',caption:['Tutorial variation · 200 mm more wall on each side of the opening.','Ejemplo del tutorial · 200 mm más de muro a cada lado del vano.']}
];
export function pathFor(slug){
  if(!catalog.some(c=>c.slug===slug)||!/^[a-z0-9-]+$/.test(slug))throw Error('Unknown published design');
  return 'landing/domus/versions/'+slug+'.json';
}
export function materialize(item,model){
  if(item.schema==='iconic.building/1'&&item.lineage?.entries?.length)return item;
  if(item.schema!=='iconic.domus-variant/1'||item.lineage?.root!==base.commit||model.revision!==base.revision)
    throw Error('This variation requires its original model.');
  return {...revise(model,item.patch).next,lineage:item.lineage};
}
export async function loadVariant(slug,model){
  pathFor(slug);
  const res=await fetch(new URL(slug+'.json',import.meta.url));
  if(!res.ok)throw Error('Could not open variation. Try the downloaded file with Open JSON.');
  return materialize(await res.json(),model);
}
