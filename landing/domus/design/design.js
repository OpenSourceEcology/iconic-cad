import {mountAssembly} from '../assembly.js';
import {editor} from '../brief.js';
import {setup,$,t,es,copy,download} from '../studio.js';
import {previewLink,complete,prompt} from '../brief.js';
import {sheet} from '../redline.js?v=11';
import {defaults,brief,revise} from '../openings.js?v=11';
setup();
const model=JSON.parse($('domus-data').textContent);
const p=defaults();
$('prompt').value=prompt(brief(p),es);
$('copy').onclick=async()=>{
  if(!navigator.clipboard)$('text').open=true;
  await copy($('prompt'),$('feedback'));
  if(document.activeElement===$('prompt')||$('feedback').textContent.includes('Copy')||$('feedback').textContent.includes('Copiar')){
    $('text').open=true;$('prompt').select();
  }
};
$('full').onclick=()=>download('Domus-design-brief.json',complete(model));
$('developer').onclick=()=>download('Domus-developer-brief.json',complete(model,true));
$('patch').onclick=()=>download('Domus-'+p.portal+'.json',p);
$('before').innerHTML=sheet(model,'before',p,t);
const buttons=document.querySelectorAll('[data-width]');
function render(){
  for(const button of buttons)button.setAttribute('aria-pressed',Number(button.dataset.width)===p.portal);
  $('after').innerHTML=sheet(revise(model,p).next,'after',p,t);
  $('preview').href=previewLink(p);
  $('width').textContent=p.portal+' mm';
  const side=((6553.2-p.portal)/2).toLocaleString(es?'es-DO':'en-US');
  $('measurement').textContent=t('Wall on each side · ','Muro a cada lado · ')+side+' mm';
}
for(const button of buttons)button.onclick=()=>{p.portal=Number(button.dataset.width);render();};
render();

mountAssembly($,t,editor,download);
