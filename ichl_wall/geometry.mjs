// Share the SEH member enumerator and the browser exporter's FreeCAD primitives.
import {readFileSync} from 'node:fs';
import {MODULES, IN_TO_MM, LUMBER_DEPTH} from '../web/js/constants.js';
import {enumerateMembers} from '../web/js/members.js';
import {boxBrep, documentXml, guiDocumentXml} from '../web/js/fcstd.js';

const mod = MODULES.find(m => m.id === 'wall_4x8_2x6_' + process.argv[2] + 'oc');
if (!mod) throw new Error('Unsupported wall configuration.');
const inches = mm => Number((mm / IN_TO_MM).toFixed(6));
const template = readFileSync(new URL('../web/assets/box_template.brp', import.meta.url), 'utf8');
const framing = enumerateMembers(mod).filter(m => m.role !== 'sheathing');
let top = 0;
const members = framing.map(m => {
  const x = inches(m.x_mm);
  let id;
  if (m.role === 'bottom_plate') id = 'plate.bottom';
  else if (m.role === 'top_plate') id = 'plate.top' + (++top);
  else if (m.role === 'stud') {
    id = x === 0 ? 'stud.left' : inches(m.x_mm + m.w_mm) === 48 ? 'stud.right' : 'stud.at' + x;
  } else throw new Error('Unrecognized framing member: ' + m.role);
  return {id, role:m.role, nominal:m.nominal, x_in:x, y_in:0, z_in:inches(m.z_mm),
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
