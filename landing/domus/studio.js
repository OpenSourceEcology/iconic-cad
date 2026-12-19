export const es=new URLSearchParams(location.search).get('lang')==='es';
export const t=(a,b)=>es?b:a;
export const $=id=>document.getElementById(id);
export function setup(){
  if(es){
    document.documentElement.lang='es';
    for(const el of document.querySelectorAll('[data-es]'))el.textContent=el.dataset.es;
    for(const link of document.querySelectorAll('a[lang-link]')){
      const url=new URL(link.href);url.searchParams.set('lang','es');link.href=url.href;
    }
  }
  const url=new URL(location.href);url.searchParams.set('lang',es?'en':'es');
  $('lang').href=url.href;
}
export async function copy(area,feedback){
  try{
    await navigator.clipboard.writeText(area.value);
    feedback.textContent=t('Copied.','Copiado.');
  }catch{
    area.hidden=false;area.focus();area.select();
    feedback.textContent=t('Select Copy in your browser.','Selecciona Copiar en el navegador.');
  }
}
export function download(name,data){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
