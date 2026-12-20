/**
 * Browser IFC4 export (web/js/ifc.js): STEP framing, class counts per module,
 * GlobalId uniqueness + determinism, string escaping, reference integrity, and
 * the plan -> IFC coordinate convention shared with fcstd.js.
 *
 * Fixture: tests/fixtures/foundation_rect.json (a closed 10-wall rectangle),
 * with two panels swapped for a window and a door module, two interior walls
 * (one an interior door) and a foundation entity added here, so every mapping
 * branch runs. Also tests/fixtures/layout_multi.json (interior walls with
 * blocking connections).
 *
 * Run from repo root: node tests/web_ifc.mjs   (no FreeCAD/ifcopenshell needed;
 * tests/run_js.mjs discovers it). Schema/geometry validation with IfcOpenShell
 * is a manual step, see README "IFC export".
 */
import { readFileSync } from 'node:fs';
import { doc } from '../web/js/state.js';
import { applyLoadedData } from '../web/js/load.js';
import { buildIfc, str, guid, num, ifcFilename } from '../web/js/ifc.js';

let passed = 0, failed = 0;
const check = (cond, msg) => { if (cond) passed++; else { failed++; console.error(`  FAIL ${msg}`); } };
const eq = (got, want, msg) => check(got === want, `${msg}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);

const fixture = name => JSON.parse(readFileSync(`tests/fixtures/${name}.json`, 'utf8'));
const HOSTILE = "O'Brien \\ Caf\u00e9 \u{1F3E0}\nend";

function mixedLayout(projectName = HOSTILE) {
  const d = fixture('foundation_rect');
  for (const e of d.entities) {
    if (e.id === 'rs1') e.module = 'window_4x8_2x6_36x48';
    if (e.id === 'rn1') e.module = 'door_4x8_2x6_38x83';
  }
  d.entities.push(
    { id: 'iw0', kind: 'iwall', module: 'iwall_4x8_2x4_16oc', direction: 'east', x_mm: 1800, y_mm: 150.8125,
      connections: [{ target_id: 'rs1', blocking: 'C1', contact_x_mm: 1844.45, contact_y_mm: 150.8125 }] },
    { id: 'id0', kind: 'iwall', module: 'idoor_4x8_2x4_38x83', direction: 'east', x_mm: 1800, y_mm: 1370.0125 },
    { id: 'foundation_1', kind: 'foundation', level: 'L1',
      params: { slab_thickness_mm: 101.6, beam_w_mm: 304.8, beam_d_mm: 457.2, skirt_depth_mm: 750, skirt_thickness_mm: 50.8 } },
  );
  d.project = { name: projectName, system: 'seh', stories: 1 };
  return d;
}

const exportOf = layout => { applyLoadedData(layout); return buildIfc(doc); };

// Parse DATA into { id -> {type, args} }.
function parse(text) {
  const data = text.slice(text.indexOf('DATA;\n') + 6, text.lastIndexOf('ENDSEC;'));
  const rows = new Map();
  for (const line of data.split('\n').filter(Boolean)) {
    const m = line.match(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/);
    check(!!m, `DATA line is one entity: ${line.slice(0, 80)}`);
    if (m) rows.set(+m[1], { type: m[2], args: m[3], line });
  }
  return rows;
}
const byType = (rows, t) => [...rows.values()].filter(r => r.type === t);
// Strip quoted strings so references and enums inside names are not counted.
const unquote = s => s.replace(/'(?:[^']|'')*'/g, "''");

// ---- 1. framing ------------------------------------------------------------
const text = exportOf(mixedLayout());
const lines = text.split('\n');
eq(lines[0], 'ISO-10303-21;', 'first line');
eq(lines[1], 'HEADER;', 'header opens');
check(lines.includes("FILE_SCHEMA(('IFC4'));"), 'FILE_SCHEMA IFC4');
check(/^FILE_NAME\(.*,'1970-01-01T00:00:00',/m.test(text), 'header timestamp is fixed, not the clock');
check(text.includes('AGPL-3.0'), 'licence in header');
eq(lines.at(-2), 'END-ISO-10303-21;', 'last statement');
eq(lines.at(-1), '', 'ends with newline');
check(/^[\x09\x0a\x20-\x7e]*$/.test(text), 'file is 7-bit ASCII');
check(!text.includes('IFCOWNERHISTORY'), 'no IfcOwnerHistory');

const rows = parse(text);
const ids = [...rows.keys()];
eq(ids.length, Math.max(...ids), 'entity ids are dense');
check(ids.every((v, i) => v === i + 1), 'entity ids are sequential');

// ---- 2. class counts match the layout's modules ---------------------------
const layout = mixedLayout();
const mods = layout.entities.filter(e => e.kind !== 'foundation');
const count = t => byType(rows, t).length;
const isWindow = e => e.module.startsWith('window_');
const isDoor = e => /^(i?door|door_out|double_door|sliding|garage)_/.test(e.module);
eq(count('IFCWALL'), mods.length, 'one IfcWall per wall/iwall module');
eq(byType(rows, 'IFCWALL').filter(r => r.args.endsWith('.PARTITIONING.')).length,
  mods.filter(e => e.kind === 'iwall').length, 'interior walls are PARTITIONING');
eq(count('IFCWINDOW'), mods.filter(isWindow).length, 'one IfcWindow per window module');
eq(count('IFCDOOR'), mods.filter(isDoor).length, 'one IfcDoor per door module (exterior + interior)');
eq(count('IFCOPENINGELEMENT'), mods.filter(e => isWindow(e) || isDoor(e)).length, 'one opening per aperture');
eq(count('IFCRELVOIDSELEMENT'), count('IFCOPENINGELEMENT'), 'every opening voids a wall');
eq(count('IFCRELFILLSELEMENT'), count('IFCOPENINGELEMENT'), 'every opening is filled');
eq(count('IFCSLAB'), 1, 'one slab piece for a rectangle');
check(byType(rows, 'IFCSLAB').every(r => r.args.endsWith('.BASESLAB.')), 'slab is BASESLAB');
check(count('IFCFOOTING') >= 4, 'grade beam ring -> IfcFooting pieces');
check(byType(rows, 'IFCBUILDINGELEMENTPROXY').length >= 4 &&
  byType(rows, 'IFCBUILDINGELEMENTPROXY').every(r => r.args.includes("'frost_skirt'") && r.args.endsWith('.USERDEFINED.')),
  'frost skirt -> USERDEFINED proxies with ObjectType frost_skirt');
eq(count('IFCBUILDINGSTOREY'), 1, 'one storey');
eq(count('IFCRELCONTAINEDINSPATIALSTRUCTURE'), 1, 'one containment relation');
{
  const contained = byType(rows, 'IFCRELCONTAINEDINSPATIALSTRUCTURE')[0].args.match(/\(([^()]*)\),#\d+$/)[1].split(',');
  const products = ['IFCWALL', 'IFCDOOR', 'IFCWINDOW', 'IFCSLAB', 'IFCFOOTING', 'IFCBUILDINGELEMENTPROXY'].reduce((n, t) => n + count(t), 0);
  eq(contained.length, products, 'every product is contained in the storey (openings are not)');
}
// Window and door sizes are the rough opening, in mm from inches.
{
  const w = byType(rows, 'IFCWINDOW')[0].args;
  check(w.endsWith(`,${num(48 * 25.4)},${num(36 * 25.4)},.WINDOW.,.NOTDEFINED.,$`), `window OverallHeight/Width = 48x36 in (${w})`);
  const d = byType(rows, 'IFCDOOR').map(r => r.args);
  check(d.every(a => a.includes(`,${num(83 * 25.4)},${num(38 * 25.4)},.DOOR.`)), 'door OverallHeight/Width = 83x38 in');
}
// Module ids and design ids live in the IconicCAD_Module pset, not a Pset_ one.
check(text.includes("IFCPROPERTYSINGLEVALUE('ModuleId',$,IFCLABEL('window_4x8_2x6_36x48'),$)"), 'ModuleId property');
check(/IFCPROPERTYSINGLEVALUE\('DesignId',\$,IFCLABEL\('W-\d\d'\),\$\)/.test(text), 'DesignId property');
check(text.includes("IFCPROPERTYSINGLEVALUE('Blocking',$,IFCLABEL('rs1:C1'),$)"), 'interior-wall blocking recorded');
eq(byType(rows, 'IFCPROPERTYSET').filter(r => r.args.includes("'IconicCAD_Module'")).length,
  mods.length + count('IFCDOOR') + count('IFCWINDOW') + count('IFCSLAB') + count('IFCFOOTING') + count('IFCBUILDINGELEMENTPROXY'),
  'one IconicCAD_Module pset per product');

// ---- 3. GlobalIds: valid, unique, deterministic ----------------------------
const ROOTED = /^(IFCPROJECT|IFCSITE|IFCBUILDING|IFCBUILDINGSTOREY|IFCWALL|IFCDOOR|IFCWINDOW|IFCOPENINGELEMENT|IFCSLAB|IFCFOOTING|IFCBUILDINGELEMENTPROXY|IFCPROPERTYSET|IFCREL[A-Z]+)$/;
const guids = [...rows.values()].filter(r => ROOTED.test(r.type)).map(r => r.args.match(/^'([^']*)'/)?.[1]);
check(guids.length > 50, `rooted entities found (${guids.length})`);
check(guids.every(g => /^[0-3][0-9A-Za-z_$]{21}$/.test(g || '')), 'every GlobalId is a 22-char IFC base64 128-bit value');
eq(new Set(guids).size, guids.length, 'GlobalIds are unique');
eq(exportOf(mixedLayout()), text, 'two exports of the same layout are byte-identical');
eq(guid('a'), guid('a'), 'guid() is a pure function');
check(guid('a') !== guid('b'), 'guid() separates keys');
{
  // Element GlobalIds are keyed by entity id, so unrelated edits keep them.
  const grown = mixedLayout();
  grown.entities.push({ id: 'iw9', kind: 'iwall', module: 'iwall_4x8_2x4_24oc', direction: 'east', x_mm: 900, y_mm: 150.8125 });
  const wallGuid = t => t.match(/=IFCWALL\('([^']+)',\$,'wall_4x8_2x6_16oc \[rs0\]'/)[1];
  eq(wallGuid(exportOf(grown)), wallGuid(text), 'adding a wall keeps existing wall GlobalIds');
  const renamed = exportOf(mixedLayout('Another project'));
  check(wallGuid(renamed) !== wallGuid(text), 'GlobalIds are scoped to the project name');
}

// ---- 4. escaping ------------------------------------------------------------
eq(str(HOSTILE), "'O''Brien \\\\ Caf\\X2\\00E9\\X0\\ \\X4\\0001F3E0\\X0\\end'", 'str(): quote, backslash, BMP, astral, control');
eq(str(null), '$', 'str(null) is unset');
eq(str('\u00e9\u00e8'), "'\\X2\\00E900E8\\X0\\'", 'consecutive BMP characters share one \\X2\\ run');
check(byType(rows, 'IFCPROJECT')[0].args.includes(str(HOSTILE)), 'project name escaped in IfcProject');
check(text.includes("FILE_NAME('O''Brien Caf\\X2\\00E9\\X0\\ \\X4\\0001F3E0\\X0\\ end.ifc'"), 'header file name derived from project name');
eq(ifcFilename('a/b:c'), 'a b c.ifc', 'download filename strips path characters');
eq(ifcFilename(''), 'house.ifc', 'empty project name falls back');
eq(num(1219.1999999999998), '1219.2', 'REAL rounds float noise');
eq(num(-0.0000001), '0.', 'REAL never writes -0');
eq(num(3), '3.', 'REAL always has a decimal point');

// ---- 5. every #ref resolves --------------------------------------------------
{
  let refs = 0, bad = [];
  for (const [id, r] of rows) for (const m of unquote(r.args).matchAll(/#(\d+)/g)) {
    refs++;
    if (!rows.has(+m[1])) bad.push(`#${id} -> #${m[1]}`);
    if (+m[1] === id) bad.push(`#${id} references itself`);
  }
  check(refs > 300, `references found (${refs})`);
  eq(bad.join(', '), '', 'dangling references');
}

// ---- 6. coordinates: mm, right-handed, plan Y reversed as in fcstd.js -------
{
  // rs0 is a south-facing 48in x 8ft panel at plan (0,0); its footprint is plan
  // y in [0, depth], so its IFC corner is (0, -depth, 0).
  const wall = byType(rows, 'IFCWALL').find(r => r.args.includes("'wall_4x8_2x6_16oc [rs0]'"));
  const [placeRef, shapeRef] = unquote(wall.args).match(/#\d+/g).map(s => +s.slice(1));
  const axis = rows.get(+rows.get(placeRef).args.match(/,#(\d+)$/)[1]);
  const pt = rows.get(+axis.args.match(/^#(\d+)/)[1]).args;
  eq(pt, `(0.,${num(-150.8125)},0.)`, 'south wall corner = (0, -depth, 0)');
  const shapeText = (function walk(id, seen = new Set()) {
    if (seen.has(id)) return ''; seen.add(id);
    const r = rows.get(id);
    return r.line + '\n' + [...unquote(r.args).matchAll(/#(\d+)/g)].map(m => walk(+m[1], seen)).join('');
  })(shapeRef);
  check(shapeText.includes(`IFCRECTANGLEPROFILEDEF(.AREA.,$,#`) && shapeText.includes(`,${num(48 * 25.4)},${num(5.9375 * 25.4)});`), 'profile = 48in x 5.9375in in mm');
  check(new RegExp(`IFCEXTRUDEDAREASOLID\\(#\\d+,#\\d+,#\\d+,${num(96 * 25.4).replace('.', '\\.')}\\)`).test(shapeText), 'extruded 96in = 2438.4 mm');
  check(text.includes("IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.)"), 'length unit is mm');
  // An east panel's footprint runs along plan Y: its corner is at -(y + width).
  const east = byType(rows, 'IFCWALL').find(r => r.args.includes("'wall_4x8_2x6_16oc [rw0]'"));
  const ep = rows.get(+rows.get(+rows.get(+unquote(east.args).match(/#(\d+)/)[1]).args.match(/,#(\d+)$/)[1]).args.match(/^#(\d+)/)[1]).args;
  eq(ep, `(0.,${num(-(150.8125 + 1219.2))},0.)`, 'east wall corner = (0, -(y + width), 0)');
}

// ---- 7. a fixture with blocking connections and no foundation --------------
{
  const multi = fixture('layout_multi');
  const t = exportOf(multi);
  const r = parse(t);
  eq(byType(r, 'IFCWALL').length, multi.entities.length, 'layout_multi: one IfcWall per entity');
  eq(byType(r, 'IFCSLAB').length + byType(r, 'IFCFOOTING').length, 0, 'layout_multi: no foundation without a foundation entity');
  check(t.includes("IFCLABEL('Level 1')") || t.includes("'Level 1'"), 'layout_multi: storey named from levels');
}

// ---- 8. empty layout refuses ------------------------------------------------
{
  let threw = null;
  try { applyLoadedData({ entities: [] }); buildIfc(doc); } catch (e) { threw = e.message; }
  eq(threw, 'Place some modules first.', 'empty layout');
}

console.log(`web_ifc: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
