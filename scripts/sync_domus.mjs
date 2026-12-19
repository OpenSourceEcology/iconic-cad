// Keep both entry points usable when a static host blocks separate JSON requests.
import {readFileSync,writeFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const write=(path,data)=>writeFileSync(new URL('../'+path,import.meta.url),data);
const source=read('web/data/domus.json');
const data=JSON.stringify(JSON.parse(source)).replaceAll('<','\\u003c');
const tag='<script id="domus-data" type="application/json">';
for(const path of ['landing/domus/index.html','web/building.html','landing/domus/design/index.html']){
  const html=read(path);
  const start=html.indexOf(tag);
  const end=html.indexOf('</script>',start);
  if(start<0||end<0)throw Error('Missing model tag in '+path);
  write(path,html.slice(0,start+tag.length)+data+html.slice(end));
}
write('landing/domus/domus.json',source);
