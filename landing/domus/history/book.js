const one=selector=>document.querySelector(selector);
const menu=one('.bar details');
const items=[...document.querySelectorAll('.menu a')].map(link=>({
  id:link.hash,section:one(link.hash),title:link.lastChild.textContent
}));
const current=one('#current'),intro=current.textContent,language=one('.lang');
const other=language.getAttribute('href');
function progress(){
  const page=document.documentElement;
  one('#progress').style.width=Math.min(100,100*window.scrollY/Math.max(1,page.scrollHeight-page.clientHeight))+'%';
  const item=items.filter(x=>x.section.getBoundingClientRect().top<=120).pop();
  const title=item?.title||intro;
  if(current.textContent!==title){
    current.textContent=title;
    language.href=other+(item?.id||'');
  }
}
window.addEventListener('scroll',progress,{passive:true});
window.addEventListener('resize',progress);
progress();
document.addEventListener('click',e=>{if(!e.target.closest('summary'))menu.open=false;});
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&menu.open){menu.open=false;one('summary').focus();}
});
const printButton=one('#print');
printButton.hidden=false;
printButton.onclick=()=>window.print();
const stops=[...document.querySelectorAll('.stop')];
for(const stop of stops)stop.onclick=()=>{
  for(const button of stops){
    button.setAttribute('aria-pressed',String(button===stop));
    one('.m'+button.dataset.mark).classList.toggle('active',button===stop);
  }
};
stops[0]?.click();
