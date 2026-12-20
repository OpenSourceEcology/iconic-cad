// Frozen compatibility page. The imported layout keeps its original lineage ID.
export const repo='https://github.com/GoodAncestor/domus';
export const site='https://iconic-cad.goodancestor.com/domus/';
export const editor='https://opensourceecology.github.io/iconic-cad/building.html';
export const base={revision:'2026-12-18.2',commit:'144b82f07f26c39e63857a7410b1d0eda9a77f9e',file:'model/domus.json',source:'https://github.com/OpenSourceEcology/iconic-cad/blob/144b82f07f26c39e63857a7410b1d0eda9a77f9e/web/data/domus.json'};
export const credits={
  design:'Andrew Malone · design engineer and author of the 2016 and 2025 essays',
  digital:'Cameron Colby Thomson · builder of Iconic CAD v2, creator of the Domus models, website and AI-assisted illustrations',
  funding:'Good Ancestor Foundation · grant funding for Domus'
};
export function context(model){
  return {
    project:model?.modules?'Independent Domus kit assembly. Work from the supplied components. The reference house is a separate design.':'Domus · an open source Caribbean courtyard house. Preserve the relationship between the kitchen, garden and inner court. The ground floor includes a shop, garage and office. Two apartments share the upper gallery.',
    credits,repository:repo,primaryBranch:'main',publishedBase:base,
    modelSource:repo+'/blob/main/'+base.file,notes:repo+'/blob/main/docs/domus.md',
    history:site+'history/',tutorial:site+'design/',versions:site+'versions/',editor,
    workingRevision:model?.revision??base.revision,workingVersion:model?.lineage?.entries?.at(-1)?.id??null,
    coordinates:'Millimetres. Local box [x,y,z,width,depth,height] from the upper left of each level. X right, Y down, Z up. Add the level origin for world coordinates. Opening boxes reserve space. Do not measure illustrations.',
    review:'Ask about missing dimensions. Preserve unrelated parts. Preview changes in the editor, review conflicts, then Apply reviewed changes and Save variation. Never claim engineering approval or publication.',
    contribution:[
      'Private design: save a named variation or portable JSON. Save another revision to continue that line, or branch from a saved version to start a different one.',
      'Submit an improvement to the parent or publish a separate variant. Confirm the intended destination first. Prepare title, author, reason, parent version, before/after and checks. Only share material cleared for public release.',
      'Handle Git for the designer. Work only in GoodAncestor/domus. Read its README.md. Compare the supplied geometry and revision with model/domus.json on main before making edits. The imported lineage ID belongs to the original archive. Never use it as a new branch head.',
      'Use a separate design branch from the current main, or a fork without write access. Register a new variation in versions/ with scripts/register.mjs. A reference change requires Andrew Malone’s design decision. Confirm the exact public files and attribution with the designer before opening a pull request to GoodAncestor/domus. Do not merge or push to main.',
      'Without repository access provide a portable design and change summary. Never ask for credentials. Offer the team contact link for review.'
    ]
  };
}
export function complete(model,developer=false){
  const result={
    ...context(model),
    task:'Discuss the requested design. If existing parts can express it, return only an iconic.change/1 object on request. Include every dependent edit once, with exact current before boxes (null if unplaced), valid after boxes and reasons. Use a fresh brief after any change. For new parts or changes to the floor plan beyond this format, prepare a source proposal.',
    format:{schema:'iconic.change/1',revision:model.revision,edits:[{id:'existing ID',before:'exact current box or null',after:'six numbers',reason:'design intent'}]},
    limits:'1–100 edits, existing IDs only. Width, depth and height at least 1 mm. No arbitrary code. The separate three-opening study uses iconic.domus-openings/1.',
    model
  };
  if(developer)result.development={
    read:['docs/domus.md','js/building.js','js/building-ui.js','openings.js','section.js','tests/building.mjs'],
    primary:'Edit model/domus.json only after agreement on scope. Preserve stable IDs. Update the model revision, pinned model reference, dependent studies, counts, exports and history. Keep the prior design accessible.',
    checks:['node scripts/sync_domus.mjs','npm test'],
    review:'For a changed primary, regenerate and recompute the FreeCAD download. Compare plans, section, walk, parts and labor. Report any missing verification. Ask before publishing.'
  };
  return result;
}
export function previewLink(p){
  return editor+'?'+new URLSearchParams({case:'openings',office:p.office,portal:p.portal,north:p.north});
}
export function prompt(brief,es=false){
  const p=brief.response;
  return (es?
    'Ayúdame a revisar la propuesta de Andrew Malone para la planta baja de Domus. Responde en español. Muéstrame dos enlaces con los anchos como títulos. Explica cuánto muro queda a cada lado del portal centrado en un tramo de 6553,2 mm. Pregúntame qué cambiaría.':
    'Help me review Andrew Malone’s proposed changes to the Domus ground floor. Show me these two clickable previews labelled by width. Explain how much wall remains on each side of the centered kitchen opening in a 6553.2 mm span. Ask what I would change next.')+
    '\n3.4 m · '+previewLink(p)+'\n3 m · '+previewLink({...p,portal:3000})+
    '\nFor other widths, update only the numeric parameters. Preserve both other openings unless asked. Each URL opens a fresh proposal against the published base. If a request exceeds the supported controls, explain which project files or dimensions are needed. For a pasteable patch return only the five fields of response.\n'+
    JSON.stringify({...brief,task:'Discuss and preview first. Return a JSON patch only on request.'},null,2);
}
