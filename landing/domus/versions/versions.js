import {setup,$,t,es} from '../studio.js';
import {repo,base,editor} from '../brief.js';
import {catalog,pathFor} from './catalog.js';
setup();
const legacy='https://github.com/OpenSourceEcology/iconic-cad';
const notes=[
  {
    "sha": "144b82f07f26c39e63857a7410b1d0eda9a77f9e",
    "time": "2026-12-18T23:53:56Z",
    "en": "Sixteen feet between floors. Added the tank slab and revised the courtyard roof.",
    "es": "Dieciséis pies entre plantas. Losa de depósitos y revisión de la cubierta del patio."
  },
  {
    "sha": "9e587db35c2df9e5e705559c17cedd73c08a205d",
    "time": "2026-12-18T22:48:51Z",
    "en": "First two-floor reconstruction with component schedule.",
    "es": "Primera reconstrucción de dos plantas con lista de componentes."
  },
  {
    "sha": "a601a709376d178926a45c9cc66de8b43e2b44fa",
    "time": "2026-12-18T23:42:42Z",
    "en": "West office door aligned with the inside door. Kitchen portal centered between two equal returns.",
    "es": "Puerta oeste alineada con la interior y portal centrado con dos tramos iguales de muro."
  },
  {
    "sha": "722165cbe081d267928d219ce57f36fb3522c380",
    "time": "2026-12-18T23:32:36Z",
    "en": "First comparison of the three proposed openings.",
    "es": "Primera comparación de los tres vanos propuestos."
  }
];
function tag(parent,kind,text='',cls=''){
  const el=document.createElement(kind);el.textContent=text;el.className=cls;parent.append(el);return el;
}
function link(parent,title,url,cls){
  const a=tag(parent,'a',title,cls);a.href=url;return a;
}
function log(parent,path,seed){
  const timeline=tag(parent,'ol','','log');
  const show=rows=>{
    timeline.replaceChildren();
    for(const r of rows){
      const item=tag(timeline,'li',r.title||t(r.en,r.es));
      const date=new Date(r.time).toLocaleString(es?'es-DO':'en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'});
      link(item,date+' UTC · '+r.sha.slice(0,7)+' ↗',(notes.includes(r)?legacy:repo)+'/commit/'+r.sha);
    }
  };
  show(seed);
  const status=tag(parent,'p','','note');
  link(parent,t('Full file history on GitHub ↗','Historial completo en GitHub ↗'),repo+'/commits/main/'+path);
  const url=new URL('https://api.github.com/repos/GoodAncestor/domus/commits');
  url.search=new URLSearchParams({sha:'main',path,per_page:8});
  Promise.resolve().then(()=>fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)})).then(async response=>{
    if(!response.ok)throw Error();
    const rows=(await response.json()).filter(x=>/^[0-9a-f]{40}$/.test(x.sha)).map(x=>
      notes.find(r=>r.sha===x.sha)||{sha:x.sha,time:x.commit.committer.date,title:x.commit.message.split('\n')[0]});
    if(!rows.length)throw Error();
    show([...rows,...seed.filter(entry=>!rows.some(r=>r.sha===entry.sha))]);
  }).catch(()=>{status.textContent=t('Live updates unavailable. Follow the link for the full log.','Actualizaciones en vivo no disponibles. El enlace lleva al historial completo.');});
}
log($('primary-log'),base.file,notes.slice(0,2));
log($('proposal-log'),'openings.js',notes.slice(2));
for(const c of catalog){
  const section=tag($('catalog'),'section');section.id=c.slug;
  const left=tag(section,'div'),right=tag(section,'div');
  tag(left,'small',t('Variation','Variante')+'  /  '+c.author);
  tag(left,'h2',t(...c.name));
  tag(left,'p',t(...c.caption));
  const row=tag(left,'div','','row');
  link(row,t('Open variation ↗','Abrir variante ↗'),editor+'?variant='+c.slug,'btn');
  link(row,t('Permanent link','Enlace permanente'),'#'+c.slug);
  tag(right,'small',t('Version history','Historial de versiones'));
  const history=tag(right,'div');
  const git=tag(right,'div');
  log(git,pathFor(c.slug),[]);
  fetch(c.slug+'.json').then(r=>r.json()).then(data=>{
    const lineage=data.lineage;
    if(/^[0-9a-f]{40}$/.test(lineage.root)){
      link(history,t('Starting model · ','Modelo de origen · ')+lineage.root.slice(0,7)+' ↗',lineage.root===base.commit?base.source:repo+'/blob/'+lineage.root+'/'+base.file);
    }
    for(const entry of [...lineage.entries].reverse()){
      tag(history,'p',entry.author+' · '+entry.time.slice(0,10)+' · '+entry.note,'note');
    }
    const file=link(row,t('Download ↓','Descargar ↓'),c.slug+'.json');file.download=c.slug+'.json';
  }).catch(()=>link(history,t('Source file ↗','Archivo original ↗'),repo+'/blob/main/'+pathFor(c.slug)));
}
