import {takeoff,partRows,estimate,empty,parseBook,csv,currencies} from './estimate.js';

let book=empty();

function download(name,text,type){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([text],{type}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
export function openCosts(model,say=(en)=>en,study=null,original=null){
  const t=say;
  const dialog=document.createElement('dialog');
  dialog.className='budget';
  dialog.setAttribute('aria-label',t('Cost worksheet','Hoja de costos'));
  const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('costs.css?v=5',import.meta.url);
  if(!document.querySelector('link[href="'+link.href+'"]'))document.head.append(link);
  document.body.append(dialog);
  const el=(tag,text='',cls='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;};
  const button=(text,fn,cls)=>{const b=el('button',text,cls);b.onclick=fn;return b;};
  const select=(choices,value,label,change)=>{
    const e=el('select');e.setAttribute('aria-label',label);
    for(const [v,name] of choices)e.add(new Option(name,v));
    e.value=value;e.onchange=()=>change(e.value);return e;
  };
  const number=(value,label,fn,max=1e9,required=false)=>{
    const input=el('input');input.type='number';input.min=0;input.max=max;input.step='any';
    input.placeholder='—';input.required=required;input.value=value??'';input.setAttribute('aria-label',label);
    input.oninput=()=>{
      if(input.validity.valid)fn(input.value===''?null:input.valueAsNumber);
      update();
    };
    return input;
  };
  let scope=study?'part':'all', result, rows, outputs;
  const isFull=()=>scope==='all';
  const head=el('div','','budgetTop'),title=el('h2',t('Parts & labor','Materiales y mano de obra'));
  const body=el('div','','budgetBody'),totals=el('div','','sums'),notice=el('p','','status');
  notice.setAttribute('role','status');
  const tools=el('div','','budgetTools'),grid=el('div','','lines'),actions=el('div','','budgetTools');
  const choices=[['all',t('Whole model','Modelo completo')],['L1',t('Ground floor','Planta baja')],['L2',t('Upper floor','Planta alta')]];
  if(study)choices.push(['part',t('Selected part','Pieza seleccionada')+' · '+study.id]);
  head.append(title,button(t('Close ×','Cerrar ×'),()=>dialog.close()));
  const notes=el('details'),summary=el('summary',t('How quantities and costs work','Cómo se calculan los costos'));
  const exclusions=t('Concept estimate. Wall, pier and slab volumes come from the drawn solids. Openings are already deducted. Equipment and opening assemblies count by unit, including unplaced items. Staged studies are excluded. Price one kit separately from the part library.','Estimación conceptual. Los volúmenes de muros, pilares y losas ya descuentan vanos. Los equipos y cerramientos se cuentan por unidad, incluidos los pendientes de ubicar. Los estudios agregados se excluyen. Cada pieza se estima por separado en la biblioteca.');
  notes.append(summary,el('p',exclusions),el('p',t('Enter a parts price and person-hours per unit, plus the hourly wage. Use 0 for work included elsewhere. Waste applies to measured materials only. Contingency applies to all known costs. Currency changes the label only. Custom lines apply to the whole model.','Indica el costo unitario, las horas por unidad y la tarifa por hora. Usa 0 para costos ya incluidos. La merma solo afecta materiales medidos. Los imprevistos aplican a costos conocidos. La moneda no convierte valores. Los extras solo se aplican al modelo completo.')));
  const warning=el('p','','warning');
  const saveButton=button(t('Save rates ↓','Guardar tarifas ↓'),()=>download('Domus-rates.json',JSON.stringify(book,null,2),'application/json'));
  const exportButton=button(t('Export CSV ↓','Exportar CSV ↓'),()=>download('Domus-costs.csv',csv(result,book,scope==='part'?study.id+' '+JSON.stringify(study.parameters):model.revision+' '+scope),'text/csv'),'strong');
  const input=el('input');input.type='file';input.accept='.json';input.hidden=true;
  input.onchange=async()=>{
    const f=input.files[0];input.value='';if(!f)return;
    try{
      if(f.size>1000000)throw Error();
      const next=parseBook(JSON.parse(await f.text()));
      if(replaceOK()){book=next;render();}
    }catch{alert(t('Invalid Domus rates file. Current rates retained.','Archivo de tarifas no válido. Se conservan las tarifas actuales.'));}
  };
  function replaceOK(){
    return !(book.extras.length||Object.keys(book.rates).length||book.waste||book.contingency)||confirm(t('Replace all rates and custom lines in this tab?','¿Reemplazar tarifas y extras en esta pestaña?'));
  }
  function sample(){
    if(!replaceOK())return;
    book=empty();book.demo=true;book.waste=5;book.contingency=10;
    // Deliberately round scenario inputs for learning the worksheet, never quotes.
    for(const r of [...takeoff(model),...(study?partRows(study):[])]){
      book.rates[r.key]=r.unit==='m³'?[200,8,20]:r.unit==='ea'?[500,4,20]:[50,1,20];
    }
    render();
  }
  actions.append(exportButton,saveButton,button(t('Load rates','Cargar tarifas'),()=>input.click()),input,
    button(t('Try sample rates','Probar ejemplo'),sample),
    button(t('Clear all','Borrar todo'),()=>{if(replaceOK()){book=empty();render();}}));
  const info=el('p',t('Rates stay in this tab until reload. Save a file to reuse them.','Las tarifas duran hasta recargar la página. Guarda un archivo para reutilizarlas.'));
  const comparison=el('p','','comparison');
  comparison.hidden=!original;
  if(original)title.textContent=t('Proposal · parts & labor','Propuesta · materiales y mano de obra');
  body.append(tools,totals,comparison,notice,warning,notes,actions,grid,info);
  dialog.append(head,body);
  dialog.onclose=()=>dialog.remove();
  const labels=[t('Item','Partida'),t('Quantity','Cantidad'),t('Parts / unit','Precio / ud.'),t('Hours / unit','Horas / ud.'),t('Wage / h','Tarifa / h'),t('Line total','Subtotal')];
  function update(){
    const invalid=dialog.querySelector('input:invalid');
    saveButton.disabled=exportButton.disabled=!!invalid;
    const format=new Intl.NumberFormat(t('en-US','es-DO'),{maximumFractionDigits:2});
    const fmt=n=>format.format(n);
    const cash=n=>n.toLocaleString(t('en-US','es-DO'),{minimumFractionDigits:2,maximumFractionDigits:2});
    result=estimate(rows,book);
    const {labor,materials,time,total,reserve,missing}=result;
    totals.replaceChildren();
    for(const [name,n] of [[t('Parts','Materiales'),cash(materials)],[t('Hours','Horas'),fmt(time)],[t('Labor','Mano de obra'),cash(labor)],[t('Contingency','Imprevistos'),cash(reserve)],[t('Known subtotal','Subtotal conocido')+' · '+book.currency,cash(total)]]){
      const d=el('div',name);d.append(el('b',invalid?'—':n));totals.append(d);
    }
    if(original){
      const prior=takeoff(original,scope);
      const before=estimate([...prior,...rows.filter(r=>r.extra)],book);
      const changed=rows.filter(r=>!r.extra&&r.qty!==prior.find(o=>o.key===r.key)?.qty);
      const ready=!invalid&&!estimate(changed,book).missing;
      const delta=total-before.total;
      comparison.textContent=t('Original known subtotal ','Subtotal original conocido ')+book.currency+' '+cash(before.total)
        +' · '+(ready?t('Change ','Cambio ')+(delta<0?'−':'+')+cash(Math.abs(delta)):
        t('Price the changed lines to compare','Completa las partidas modificadas para comparar'))
        +t('. New-build comparison only. Excludes demolition, structural changes and other unpriced work.','. Solo obra nueva. Se excluyen demoliciones, cambios estructurales y partidas sin precio.');
    }
    const demo=book.demo?t('SAMPLE RATES · fictitious figures · ','EJEMPLO · cifras ficticias · '):'';
    notice.textContent=demo+(invalid?t('Correct invalid values before exporting.','Corrige los campos no válidos.'):
      missing+' / '+rows.length+t(' lines incomplete. Blank costs are excluded.',' partidas incompletas. Se excluyen los costos en blanco.'));
    result.lines.forEach((r,i)=>outputs[i].textContent=invalid||r.total===null?'—':cash(r.total));
  }
  function render(){
    tools.replaceChildren();
    const field=(label,control)=>{const node=el('label',label);node.append(control);tools.append(node);};
    const sc=t('Scope','Alcance'),cur=t('Currency · no conversion','Moneda · sin conversión');
    field(sc,select(choices,scope,sc,v=>{scope=v;render();}));
    field(cur,select(currencies.map(v=>[v,v]),book.currency,cur,v=>{book.currency=v;update();}));
    for(const [key,name] of [['waste',t('Waste %','Merma %')],['contingency',t('Contingency %','Imprevistos %')]])
      field(name,number(book[key],name,v=>book[key]=v,100,true));
    warning.textContent=scope==='part'?t('One standalone study. Check dimensions and add missing work separately.','Una pieza independiente. Verifica sus medidas y añade el trabajo faltante por separado.'):
      t('Partial scope. Allow separately for foundations, ground slab, roof, finishes, installation runs, permits and taxes. Review provisional dimensions and quantities.','Alcance parcial. Añade cimientos, losa en planta baja, cubierta, acabados, redes, permisos e impuestos. Verifica dimensiones y cantidades provisionales.');
    rows=scope==='part'?partRows(study):takeoff(model,scope);
    if(isFull())for(const e of book.extras)rows.push({names:[e.name,e.name],key:e.key,unit:e.unit,qty:e.qty,extra:e,ids:[],unplaced:0});
    outputs=[];
    const th=el('div','','line colheads');for(const n of labels)th.append(el('span',n));grid.replaceChildren(th);
    for(const row of rows){
      const line=el('div','','line'),name=t(...row.names);
      const first=el('div',name),qty=el('div',+row.qty.toFixed(4)+' '+(row.unit==='ea'?t('each','ud.'):row.unit));
      if(row.ids.length){
        const ids=el('details');ids.append(el('summary',row.ids.length+' IDs'+(row.unplaced?t(' · unplaced',' · sin ubicar'):'')),el('small',row.ids.join(', ')));
        first.append(ids);
      }
      if(row.extra){
        const e=row.extra,custom=el('input');custom.maxLength=80;custom.required=true;custom.value=e.name;custom.setAttribute('aria-label',labels[0]);
        custom.oninput=()=>{e.name=custom.value;row.names=[e.name,e.name];update();};
        first.replaceChildren(custom,button(t('Remove','Quitar'),()=>{book.extras=book.extras.filter(x=>x!==e);delete book.rates[e.key];render();}));
        qty.replaceChildren(number(e.qty,labels[1],v=>row.qty=e.qty=v,1e9,true),select(['ea','m','m²','m³','kg'].map(u=>[u,u]),e.unit,t('Unit','Unidad'),v=>{row.unit=e.unit=v;update();}));
      }
      line.append(first,qty);
      for(let i=0;i<3;i++){
        const label=el('label');label.append(el('span',labels[i+2]),number(book.rates[row.key]?.[i],name+' · '+labels[i+2],v=>{
          book.rates[row.key]??=[null,null,null];book.rates[row.key][i]=v;
        }));line.append(label);
      }
      const cost=el('b');outputs.push(cost);line.append(cost);grid.append(line);
    }
    if(isFull()&&book.extras.length<100)grid.append(button(t('+ Add work or materials','+ Añadir trabajo o materiales'),()=>{
      let i=1;while(book.extras.some(x=>x.key==='extra_'+i))i++;
      book.extras.push({name:t('Additional work','Trabajo adicional'),qty:1,unit:'ea',key:'extra_'+i});
      render();grid.querySelector('.line:last-of-type input')?.select();
    }));
    update();
  }
  render();dialog.showModal();
}
