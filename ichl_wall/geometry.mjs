// Share the SEH member enumerator and the browser exporter's FreeCAD primitives.
import {readFileSync} from 'node:fs';
import {IN_TO_MM, LUMBER_DEPTH} from '../web/js/constants.js';
import {inches, namedFraming} from './framing.mjs';
import {boxBrep, documentXml, guiDocumentXml} from '../web/js/fcstd.js';

const {framing, names} = namedFraming(process.argv[2]);
const template = readFileSync(new URL('../web/assets/box_template.brp', import.meta.url), 'utf8');
const members = framing.map((m, i) => {
  return {id:names[i], role:m.role, nominal:m.nominal, x_in:inches(m.x_mm), y_in:0, z_in:inches(m.z_mm),
    width_in:inches(m.w_mm), depth_in:inches(LUMBER_DEPTH[m.nominal]), height_in:inches(m.h_mm), length_in:inches(m.length_mm)};
});
const parts = members.map(m => {
  const args = [m.width_in, m.depth_in, m.height_in, m.x_in, m.y_in, m.z_in].map(n=>n*IN_TO_MM);
  return {name:m.id.replaceAll('.', '_'), label:m.id, brep:boxBrep(...args, template)};
});
const bounds = {minX:0,minY:0,minZ:0,maxX:48*IN_TO_MM,maxY:5.5*IN_TO_MM,maxZ:96*IN_TO_MM};
const files = Object.fromEntries(parts.map(p=>[p.name + '.brp',p.brep]));
files['Document.xml'] = documentXml(parts, []);
files['GuiDocument.xml'] = guiDocumentXml(parts, [], bounds);
process.stdout.write(JSON.stringify({members, files}));
