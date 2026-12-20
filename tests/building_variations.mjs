import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {base,complete,context,previewLink,prompt} from '../landing/domus/brief.js';
import {catalog,pathFor,materialize} from '../landing/domus/versions/catalog.js';
import {brief,defaults,fromLink,revise} from '../landing/domus/openings.js';
import {validate,check} from '../web/js/building.js';
import {historyOf,record,describeChanges} from '../web/js/variations.js';
const read=p=>readFileSync(p,'utf8');
const model=JSON.parse(read('landing/domus/domus.json'));
const original=JSON.stringify(model);
assert.equal(base.revision,model.revision);
assert.deepEqual(JSON.parse(read('landing/domus/design/index.html').split('<script id="domus-data" type="application/json">')[1].split('</script>')[0]),model);
const proposal=brief(defaults());
assert.equal(proposal.repository,context().repository);
assert.equal(context().repository,'https://github.com/GoodAncestor/domus');
assert.equal(context().modelSource,context().repository+'/blob/main/model/domus.json');
assert.ok(base.source.includes('/'+base.commit+'/'));
assert.equal(pathFor('garden-kitchen'),'versions/garden-kitchen.json');
assert.doesNotMatch(JSON.stringify(context().contribution),/OpenSourceEcology|landing\/domus/);
assert.doesNotMatch(read('landing/domus/design/index.html'),/grok|OpenSourceEcology\/iconic-cad\/fork/i);
const editorMarkup=read('web/building.html');
assert.equal((editorMarkup.match(/id="module-caption"/g)||[]).length,1);
assert.ok(editorMarkup.indexOf('id="module-caption"')<editorMarkup.indexOf('<div class="workspace">'));
for(const lang of [false,true]){
  const links=prompt(proposal,lang).split('\n').filter(l=>l.includes(' m · https:'));
  assert.equal(links.length,2);
  for(const [i,l] of links.entries()){
    const p=fromLink(new URL(l.split(' · ')[1]).searchParams);
    assert.deepEqual(p,{...defaults(),portal:i?3000:3400});
    assert.equal(previewLink(p),l.split(' · ')[1]);
    assert.deepEqual(check(revise(model,p).next),[]);
  }
}
const change=revise(model,proposal.response).next;
const info={title:'Kitchen',note:'Test branch',author:'Designer',kind:'branch'};
const first=record(change,info,base.commit);
const second=record(first,{...info,kind:'revision',title:'ignored'},'unused');
const other=record(first,{...info,title:'Sibling'},'unused');
assert.equal(historyOf(first).length,1);
assert.equal(historyOf(other).length,2);
assert.equal(historyOf(second)[1].title,'Kitchen');
assert.equal(historyOf(other)[1].title,'Sibling');
assert.equal(historyOf(second)[1].parent,historyOf(other)[1].parent);
assert.notEqual(historyOf(second)[1].id,historyOf(other)[1].id);
assert.match(describeChanges(model,change),/10 added · 0 modified · 2 removed/);
assert.throws(()=>record(first,{...info,author:''},'unused'));
const broken=structuredClone(second);
broken.lineage.entries[1].parent='unknown';
assert.throws(()=>historyOf(broken));
assert.equal(complete(other).workingVersion,historyOf(other).at(-1).id);
assert.deepEqual(complete(other,true).model,other);
assert.equal(complete(model).development,undefined);
assert.throws(()=>pathFor('../unlisted'));
assert.equal(new Set(catalog.map(c=>c.slug)).size,catalog.length);
for(const row of catalog){
  const json=JSON.parse(read('landing/domus/'+pathFor(row.slug)));
  const result=validate(materialize(json,model));
  assert.ok(historyOf(result).length);
  assert.deepEqual(check(result),[]);
  assert.deepEqual(materialize(result,model),result);
  if(json.patch)assert.throws(()=>materialize(json,{...model,revision:'stale'}));
}
assert.equal(JSON.stringify(model),original);
console.log('PASS Domus briefs, published variants, sibling branches, portable history and stale base rejection');

const {assemble}=await import('../landing/domus/assembly.js');
const {designs}=await import('../landing/domus/kit.js');
const courtyard={id:'court',x:0,y:0,z:0,turn:0};
const wall={id:'wall',x:7100,y:0,z:0,turn:90};
const standalone=assemble([courtyard,wall]);
assert.equal(validate(standalone).components.length,9);
assert.deepEqual(check(standalone),[]);
assert.deepEqual(standalone.levels[0].extent,[7400,4900]);
for(const {id} of designs)for(const turn of [0,90,180,270]){
  assert.deepEqual(check(validate(assemble([{...courtyard,id,turn}]))),[]);
}
assert.throws(()=>assemble([courtyard,courtyard]),/Overlap/);
assert.throws(()=>assemble([{...wall,turn:12}]));
assert.throws(()=>assemble([{...wall,id:'unknown'}]));
assert.throws(()=>assemble([]));
