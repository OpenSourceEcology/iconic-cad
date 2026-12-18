// Measured model quantities, not a procurement specification. Boxes already
// exclude openings. Equipment reservations have no useful material volume.
const names={
  wall:['Wall masonry','Mampostería'], column:['Piers','Pilares'], deck:['Upper slabs','Losas altas'],
  door:['Doors','Puertas'], garage:['Wide shutters','Portones'], window:['Windows','Ventanas'],
  hatch:['Kitchen opening','Ventanilla'], hvac:['Condenser positions','Posiciones de condensador'],
  water:['Water','Agua'], electrical:['Power','Electricidad'],thermal:['Hot water','Agua caliente']
};
const bulk=['wall','column','deck'];
const qty=(c)=>bulk.includes(c.family)?c.box.slice(3).reduce((v,n)=>v*n,1)/1e9:1;
const round=n=>Math.round(n*100)/100;
export function takeoff(model,level='all'){
  const rows=new Map();
  for(const c of model.components){
    if((level!=='all' && level!==c.level)||c.source==='kit'||c.studyGroup)continue;
    const volume=bulk.includes(c.family);
    const individual=['water','electrical','thermal'].includes(c.family)||(!c.box&&volume);
    const key=individual?'item_'+c.id:c.family;
    if(!rows.has(key))rows.set(key,{key,names:individual?[c.name,c.name]:names[c.family],
      unit:volume&&c.box?'m³':'ea',family:c.family,qty:0,ids:[],unplaced:0});
    const row=rows.get(key);
    row.qty+=c.box?qty(c):1;
    row.ids.push(c.id);
    if(!c.box)row.unplaced++;
  }
  return [...rows.values()].sort((a,b)=>Number(a.key.startsWith('item_'))-Number(b.key.startsWith('item_')));
}
export function partRows(study){
  const p=study.parameters, id=study.id;
  const row=(key,en,es,unit,qty)=>({key,names:[en,es],unit,qty,ids:[],unplaced:0});
  const {width:w,height:h,span:s,pier:b}=p;
  const volume=study.parts.reduce((v,c)=>v+qty({...c,family:'wall'}),0);
  switch(id){
    case 'arch':return [row('wall','Arch masonry','Mampostería del arco','m³',volume-300*(s*p.spring+Math.PI*s*s/8)/1e9)];
    case 'wall':return [row('wall','Masonry','Mampostería','m³',volume)];
    case 'door':return [row('leaf','Door leaf','Hoja','m²',w*h/1e6),row('frame','Door frame','Marco','m',(2*h+w+2*p.frame)/1000)];
    case 'window':return [row('glass','Glazing','Vidrio','m²',(w-40*(p.panes-1))*h/1e6),
      row('sash','Frame and mullions','Marco y montantes','m',((1+p.panes)*h+2*w+120)/1000)];
    case 'roof':return [row('sheet','Roof panel','Panel de cubierta','m²',(p.length+2*p.overhang)*(w+2*p.overhang)/1e6),
      row('joist','Joists','Viguetas','m',(study.parts.length-1)*(w+2*p.overhang)/1000)];
    case 'balcony':return [row('deck','Deck','Losa','m³',p.length*p.depth*150/1e9),row('rail','Front rail','Baranda','m',p.length/1000)];
    case 'court':return [row('pool','Basin surface','Estanque','m²',p.length*w/1e6),row('column','Piers','Pilares','m³',4*b*b*5900/1e9)];
    case 'tank':return [row('shell','Cistern shell','Cisterna','m³',volume)];
    case 'solar':return [row('panel'+p.watts,p.watts+' W module','Módulo de '+p.watts+' W','ea',p.rows*p.cols)];
  }
}
export function estimate(rows,book){
  const {rates,waste,contingency}=book;
  const lines=rows.map(row=>{
    const [price,hours,wage]=rates[row.key]||[null,null,null];
    const time=hours===null?null:hours*row.qty;
    const labor=time===null||wage===null&&time!==0?null:round(time*wage);
    const materials=price===null?null:round(price*row.qty*(row.unit==='ea'?1:1+waste/100));
    const total=materials===null||labor===null?null:round(materials+labor);
    return {...row,price,hours,wage,time,labor,materials,total};
  });
  // Include known costs even when another field in the same row still needs a quote.
  const sum=k=>round(lines.reduce((n,r)=>n+(r[k]??0),0));
  const materials=sum('materials'),labor=sum('labor'),time=sum('time');
  const reserve=round((materials+labor)*contingency/100);
  return {lines,materials,labor,time,reserve,total:round(materials+labor+reserve),missing:lines.filter(r=>r.total===null).length};
}
export const currencies=['USD','DOP','EUR','CAD','MXN','JMD','TTD','BBD','HTG','XCD'];
export const empty=()=>({schema:'domus.rates/1',currency:'USD',waste:0,contingency:0,rates:{},extras:[],demo:false});
export function parseBook(b){
  const valid=(n,cap)=>Number.isFinite(n)&&n>=0&&n<=cap;
  if(b?.schema!=='domus.rates/1'||!currencies.includes(b.currency)||typeof b.demo!=='boolean'||
     !valid(b.waste,100)||!valid(b.contingency,100)||!b.rates||typeof b.rates!=='object'||Array.isArray(b.rates)||
     Object.keys(b.rates).length>3000||!Object.entries(b.rates).every(([k,v])=>/^[a-zA-Z][a-zA-Z0-9_]{0,90}$/.test(k)&&
       Array.isArray(v)&&v.length===3&&v.every(x=>x===null||valid(x,1e9)))||
     !Array.isArray(b.extras)||b.extras.length>100||new Set(b.extras.map(r=>r.key)).size!==b.extras.length||
     !b.extras.every(r=>typeof r.key==='string'&&/^extra_\d{1,20}$/.test(r.key)&&typeof r.name==='string'&&
       r.name.length<=80&&valid(r.qty,1e9)&&['ea','m','m²','m³','kg'].includes(r.unit)))throw Error('Invalid rate file');
  return b;
}
export function csv(result,book,scope){
  const cell=x=>typeof x==='number'?x:'"'+String(x??'').replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
  return [
    ['Domus',scope,book.currency,book.demo?'EXAMPLE RATES':'User inputs','Concept only'],
    ['Measured material waste %',book.waste,'Contingency %',book.contingency],
    ['Item','Unit','Quantity','Parts/unit','Hours/unit','Labor/hour','Hours','Parts incl waste','Labor','Total','Status','Unplaced','IDs'],
    ...result.lines.map(r=>[r.names[0],r.unit,r.qty,r.price,r.hours,r.wage,r.time,r.materials,r.labor,r.total,
      r.total===null?'Incomplete':'Priced',r.unplaced,r.ids.join(' ')]),
    ['Known parts',result.materials],['Known labor',result.labor],['Known hours',result.time],
    ['Contingency',result.reserve],['Known subtotal with contingency',result.total],['Incomplete rows',result.missing],
    ['Excludes all work outside listed scope. Check actual quotes, dimensions, waste and overlapping geometry.']
  ].map(r=>r.map(cell).join(',')).join('\r\n');
}
