// =====================================================
// IFC EXPORT (browser) — IFC4 STEP text (ISO 10303-21), no server, no deps.
//
// Writes the same layout the FreeCAD export reads (doc.entities, in mm) as one
// box per module: a building-information hand-off, not a framing model. No
// studs, plates or blocking are written; fcstd.js remains the exact-geometry
// export. Mapping:
//
//   wall  (exterior module)  -> IfcWall               PredefinedType NOTDEFINED
//   iwall (interior module)  -> IfcWall               PredefinedType PARTITIONING
//   aperture module (wall or iwall with mod.aperture) ->
//       the host IfcWall above, plus an IfcOpeningElement (IfcRelVoidsElement)
//       sized to the rough opening (1 mm past each wall face), filled (IfcRelFillsElement) by an IfcWindow
//       (type 'window') or IfcDoor (every other aperture type) whose box is the
//       rough opening through the full wall depth; OverallWidth/OverallHeight
//       are the rough-opening size.
//   optional roof decks -> IfcSlab       PredefinedType ROOF
//   foundation (derived by foundation_geom.js, the same pieces fcstd.js writes)
//       slab  -> IfcSlab                 PredefinedType BASESLAB
//       beam  -> IfcFooting              PredefinedType STRIP_FOOTING
//       skirt -> IfcBuildingElementProxy USERDEFINED, ObjectType 'frost_skirt'
//   any other kind -> IfcBuildingElementProxy USERDEFINED, ObjectType = kind
//
// Coordinates follow fcstd.js exactly: X = x_mm - minx, Y = -(y_mm - miny),
// so the model is right-handed with +Y toward plan north (the top of the 2D
// plan). A plan footprint [x0,x1] x [y0,y1] becomes an IFC box with its corner
// at (x0 - minx, -(y1 - miny), z). Level 2 sits on top of the tallest Level 1
// panel, as in fcstd.js. Length unit is the millimetre; every module dimension
// is inches x 25.4 (constants.js), written to 6 decimals.
//
// Output is deterministic: GlobalIds hash stable keys (project name + entity
// id), the header timestamp is fixed, and no IfcOwnerHistory is written, so
// exporting the same layout twice gives byte-identical files.
// =====================================================
import {roofPieces} from './roof_export.js';
import { doc } from './state.js';
import { IN_TO_MM } from './constants.js';
import { getModuleBBox, isHorizontal } from './geometry.js';
import { enumerateMembers } from './members.js';
import { panelHeightMM, designIdFor } from './designs.js';
import { computeRegion } from './region.js';
import { foundationSolids } from './foundation_geom.js';
import { isManifestSystemActive, manifestSystemNames } from './systems.js';

export const LICENSE = 'AGPL-3.0';
export const LICENSE_URL = 'https://www.gnu.org/licenses/agpl-3.0.html';
export const ATTRIBUTION = 'Iconic CAD: Collin DeSantis, Cameron Colby Thomson and contributors, with Open Source Ecology (see AUTHORS.md)';
export const PSET_NAME = 'IconicCAD_Module';
// Fixed header timestamp: a clock value would make every export differ.
export const DEFAULT_TIMESTAMP = '1970-01-01T00:00:00';

// ---- ISO 10303-21 encoding -------------------------------------------------
// Printable ASCII passes through with ' and \ doubled; everything else is
// hex-encoded (\X2\ for UTF-16 BMP code units, \X4\ beyond the BMP). Other
// control characters are dropped.
export function str(s) {
  if (s === undefined || s === null) return '$';
  let out = '', run = '', wide = '';
  const hex = (n, w) => n.toString(16).toUpperCase().padStart(w, '0');
  const flush = () => {
    if (run) out += '\\X2\\' + run + '\\X0\\';
    if (wide) out += '\\X4\\' + wide + '\\X0\\';
    run = wide = '';
  };
  for (const ch of String(s)) {
    const c = ch.codePointAt(0);
    if (c >= 0x20 && c <= 0x7e) { flush(); out += ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch; }
    else if (c > 0xffff) { if (run) flush(); wide += hex(c, 8); }
    else if (c >= 0xa0 || c === 0x09) { if (wide) flush(); run += hex(c, 4); }
  }
  flush();
  return "'" + out + "'";
}

// STEP REAL: always carries a decimal point, never an exponent or -0.
export function num(n) {
  let s = String(+(+n).toFixed(6));
  if (s === '-0') s = '0';
  if (/e/.test(s)) s = (+n).toFixed(9);
  return s.includes('.') ? s : s + '.';
}

// Deterministic 128-bit id per key (cyrb128-style, synchronous: no
// crypto.subtle, so it works on plain http), marked as an RFC 9562 version-8
// UUID and written in the 22-character IFC base64 alphabet.
const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$';
export function guid(key) {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < key.length; i++) {
    const k = key.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067); h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213); h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1;
  h2 = (h2 & 0xffff0fff | 0x8000) >>> 0; h3 = (h3 & 0x3fffffff | 0x80000000) >>> 0;
  const n = [h1, h2, h3, h4].reduce((a, h) => a << 32n | BigInt(h >>> 0), 0n);
  let out = '';
  for (let i = 21; i >= 0; i--) out += B64[Number(n >> BigInt(6 * i) & 63n)];
  return out;
}

// Download filename for a project name: path-unsafe characters removed.
export function ifcFilename(name) {
  const base = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().replace(/\s+/g, ' ');
  return (base || 'house') + '.ifc';
}

const FRAMING = new Set(['wall', 'iwall']);
const OPENING_OVERSHOOT_MM = 1;
const levelOf = e => e.level || 'L1';
const heightOf = mod => panelHeightMM(enumerateMembers(mod)) || mod.height_mm;

// ---- the writer --------------------------------------------------------------
// state = { project: {name, system}, levels: [{id, name}], entities: [...] } in
// the in-memory shape (entity.mod is the module object, entity.dir the
// direction). Returns the IFC4 file as a string.
export function buildIfc(state, { timestamp = DEFAULT_TIMESTAMP, includeRoof = false } = {}) {
  const entities = state.entities || [];
  const framing = entities.filter(e => FRAMING.has(e.kind) && e.mod);
  if (framing.length === 0) throw new Error('Place some modules first.');
  const projectName = (state.project && state.project.name) || 'Iconic CAD House';
  const id = key => str(guid(projectName + '\u0000' + key));

  const lines = [], memo = new Map();
  const add = (type, args) => { lines.push('#' + (lines.length + 1) + '=' + type + '(' + args + ');'); return '#' + lines.length; };
  const once = (type, args) => { const k = type + args; if (!memo.has(k)) memo.set(k, add(type, args)); return memo.get(k); };
  const point = v => once('IFCCARTESIANPOINT', '(' + v.map(num).join(',') + ')');
  const dir = v => once('IFCDIRECTION', '(' + v.map(num).join(',') + ')');
  const axes = at => once('IFCAXIS2PLACEMENT3D', point(at) + ',$,$');
  const place = (rel, at) => add('IFCLOCALPLACEMENT', (rel || '$') + ',' + axes(at));
  const list = a => '(' + a.join(',') + ')';

  // Same origin and level-2 datum as fcstd.js.
  const minx = Math.min(...framing.map(e => e.x_mm));
  const miny = Math.min(...framing.map(e => e.y_mm));
  const l1 = framing.filter(e => levelOf(e) === 'L1');
  const l2BaseZ = l1.length ? Math.max(...l1.map(e => heightOf(e.mod))) : 0;
  const elevationOf = lv => (lv === 'L2' ? l2BaseZ : 0);

  // Context, units, project, licence.
  const origin = axes([0, 0, 0]);
  const ctx = add('IFCGEOMETRICREPRESENTATIONCONTEXT', "$,'Model',3,1.E-05," + origin + ',$');
  const body = add('IFCGEOMETRICREPRESENTATIONSUBCONTEXT', "'Body','Model',*,*,*,*," + ctx + ',$,.MODEL_VIEW.,$');
  const units = [['LENGTHUNIT', '.MILLI.', 'METRE'], ['AREAUNIT', '$', 'SQUARE_METRE'],
    ['VOLUMEUNIT', '$', 'CUBIC_METRE'], ['PLANEANGLEUNIT', '$', 'RADIAN']]
    .map(([u, p, n]) => add('IFCSIUNIT', '*,.' + u + '.,' + p + ',.' + n + '.'));
  const project = add('IFCPROJECT', id('project') + ',$,' + str(projectName) +
    ",'Module-level volumes exported by Iconic CAD',$,$,$,(" + ctx + '),' + add('IFCUNITASSIGNMENT', list(units)));
  const licence = add('IFCDOCUMENTINFORMATION', str(LICENSE) + ',' + str('GNU Affero General Public License v3.0 - ' + ATTRIBUTION) + ',' +
    str('Licence of the Iconic CAD software that generated this file') + ',' + str(LICENSE_URL) +
    ",'Licence',$,$,$,$,$,$,$,$,$,$,.PUBLIC.,$");
  add('IFCRELASSOCIATESDOCUMENT', id('rel:licence') + ",$,'Licence',$,(" + project + '),' + licence);

  const sitePlace = place(null, [0, 0, 0]), buildingPlace = place(sitePlace, [0, 0, 0]);
  const site = add('IFCSITE', id('site') + ",$,'Site',$,$," + sitePlace + ',$,$,.ELEMENT.,$,$,$,$,$');
  const building = add('IFCBUILDING', id('building') + ',$,' + str(projectName) + ',$,$,' + buildingPlace + ',$,$,.ELEMENT.,$,$,$');
  add('IFCRELAGGREGATES', id('rel:project') + ',$,$,$,' + project + ',(' + site + ')');
  add('IFCRELAGGREGATES', id('rel:site') + ',$,$,$,' + site + ',(' + building + ')');

  // One storey per level that holds anything (L1 always: it carries the foundation).
  const used = new Set(['L1', ...entities.filter(e => e.kind !== 'foundation' && e.kind !== 'fixture').map(levelOf)]);
  const known = (state.levels || []).map(l => l.id);
  const levelIds = [...known.filter(l => used.has(l)), ...[...used].filter(l => !known.includes(l)).sort()];
  const storeys = {};
  for (const lv of levelIds) {
    const meta = (state.levels || []).find(l => l.id === lv) || {};
    const z = elevationOf(lv);
    const placement = place(buildingPlace, [0, 0, z]);
    storeys[lv] = { placement, items: [],
      ref: add('IFCBUILDINGSTOREY', id('storey:' + lv) + ',$,' + str(meta.name || lv) + ',$,$,' + placement + ',$,$,.ELEMENT.,' + num(z)) };
  }
  add('IFCRELAGGREGATES', id('rel:building') + ',$,$,$,' + building + ',' + list(levelIds.map(l => storeys[l].ref)));

  // A box solid [w (X), d (Y), h (Z)] with its corner at the placement origin.
  const boxShape = (w, d, h) => {
    const profile = add('IFCRECTANGLEPROFILEDEF', '.AREA.,$,' + add('IFCAXIS2PLACEMENT2D', point([w / 2, d / 2]) + ',$') + ',' + num(w) + ',' + num(d));
    const solid = add('IFCEXTRUDEDAREASOLID', profile + ',' + origin + ',' + dir([0, 0, 1]) + ',' + num(h));
    return add('IFCPRODUCTDEFINITIONSHAPE', '$,$,(' + add('IFCSHAPEREPRESENTATION', body + ",'Body','SweptSolid',(" + solid + ')') + ')');
  };

  // Property sets: one IconicCAD_Module per element, plus Pset_WallCommon.IsExternal.
  const value = (name, v) => {
    let typed;
    if (typeof v === 'boolean') typed = 'IFCBOOLEAN(' + (v ? '.T.' : '.F.') + ')';
    else if (Array.isArray(v)) typed = v[0] + '(' + (v[0] === 'IFCINTEGER' ? String(Math.round(v[1])) : num(v[1])) + ')';
    else typed = 'IFCLABEL(' + str(v) + ')';
    return once('IFCPROPERTYSINGLEVALUE', str(name) + ',$,' + typed + ',$');
  };
  const pset = (key, name, props, ref) => {
    const set = add('IFCPROPERTYSET', id('pset:' + name + ':' + key) + ',$,' + str(name) + ',$,' +
      list(props.filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => value(k, v))));
    add('IFCRELDEFINESBYPROPERTIES', id('rel:pset:' + name + ':' + key) + ',$,$,$,(' + ref + '),' + set);
  };

  const len = v => ['IFCPOSITIVELENGTHMEASURE', v];
  const counts = {};
  const nextKey = base => { counts[base] = (counts[base] || 0) + 1; return counts[base] === 1 ? base : base + '#' + counts[base]; };

  for (const e of entities) {
    if (e.kind === 'foundation' || e.kind === 'fixture') continue;
    const st = storeys[levelOf(e)];
    const key = nextKey('element:' + (e.id ?? ''));
    const hasBox = e.mod && Number.isFinite(e.x_mm) && Number.isFinite(e.y_mm);
    const isWall = FRAMING.has(e.kind) && e.mod;
    const cls = isWall ? 'IFCWALL' : 'IFCBUILDINGELEMENTPROXY';
    const name = e.mod ? `${e.mod.id} [${e.id}]` : `${e.kind} [${e.id}]`;

    let placement = '$', shape = '$', bb = null, h = 0;
    if (hasBox) {
      bb = getModuleBBox(e.mod, e.dir);
      h = heightOf(e.mod);
      placement = place(st.placement, [e.x_mm - minx, -(e.y_mm + bb.h - miny), 0]);
      shape = boxShape(bb.w, bb.h, h);
    }
    const tail = cls === 'IFCWALL'
      ? (e.kind === 'iwall' ? '.PARTITIONING.' : '.NOTDEFINED.')
      : '.USERDEFINED.';
    const ref = add(cls, id(key) + ',$,' + str(name) + ',$,' + (cls === 'IFCWALL' ? '$' : str(e.kind || 'unknown')) + ',' +
      placement + ',' + shape + ',' + str(e.id) + ',' + tail);
    st.items.push(ref);

    const a = e.mod && e.mod.aperture;
    const conns = (e.connections || []).map(c => `${c.target_id}:${c.blocking || 'C1'}`).join(', ');
    pset(key, PSET_NAME, [
      ['EntityId', e.id == null ? undefined : String(e.id)],
      ['Kind', e.kind],
      ['ModuleId', e.mod && e.mod.id],
      ['DesignId', e.mod ? designIdFor(e.mod) : undefined],
      ['System', e.system || (state.project && state.project.system)],
      ['Direction', e.dir],
      ['Level', levelOf(e)],
      ['Width', e.mod && len(e.mod.width_mm)],
      ['Depth', e.mod && len(e.mod.depth_mm)],
      ['Height', hasBox ? len(h) : undefined],
      ['StudSpacing', e.mod && e.mod.stud_spacing_mm ? len(e.mod.stud_spacing_mm) : undefined],
      ['TopPlateCount', e.mod && e.mod.top_plate_count ? ['IFCINTEGER', e.mod.top_plate_count] : undefined],
      ['ApertureType', a ? a.type : undefined],
      ['RoughOpeningWidth', a ? len(a.ro_w_in * IN_TO_MM) : undefined],
      ['RoughOpeningHeight', a ? len(a.ro_h_in * IN_TO_MM) : undefined],
      ['SillHeight', a ? ['IFCLENGTHMEASURE', a.sill_in * IN_TO_MM] : undefined],
      ['Blocking', conns || undefined],
    ], ref);
    if (cls === 'IFCWALL') pset(key, 'Pset_WallCommon', [['IsExternal', e.kind === 'wall']], ref);

    // Aperture: void the host wall with the rough opening and fill it.
    if (a && isWall && hasBox) {
      const roW = a.ro_w_in * IN_TO_MM, roH = a.ro_h_in * IN_TO_MM, sill = a.sill_in * IN_TO_MM;
      const along = (e.mod.width_mm - roW) / 2; // members.js centres the RO in the panel
      const horiz = isHorizontal(e.dir);
      // Fill = the rough opening through the wall depth. The opening that voids
      // the wall overshoots both faces by OPENING_OVERSHOOT_MM so the boolean
      // never meets a coplanar face.
      const [ox, oy, ow, od] = horiz ? [along, 0, roW, bb.h] : [0, along, bb.w, roW];
      const t = OPENING_OVERSHOOT_MM;
      const [vx, vy, vw, vd] = horiz ? [ox, oy - t, ow, od + 2 * t] : [ox - t, oy, ow + 2 * t, od];
      const opening = add('IFCOPENINGELEMENT', id(key + ':opening') + ',$,' + str('Opening ' + name) + ',$,$,' +
        place(placement, [vx, vy, sill]) + ',' + boxShape(vw, vd, roH) + ',$,.OPENING.');
      add('IFCRELVOIDSELEMENT', id(key + ':voids') + ',$,$,$,' + ref + ',' + opening);
      const isWindow = a.type === 'window';
      const op = { double_door: '.DOUBLE_DOOR_SINGLE_SWING.,$', sliding: ".USERDEFINED.,'SLIDING'", garage: ".USERDEFINED.,'GARAGE'" }[a.type] || '.NOTDEFINED.,$';
      const fill = add(isWindow ? 'IFCWINDOW' : 'IFCDOOR', id(key + ':fill') + ',$,' + str((isWindow ? 'Window ' : 'Door ') + name) + ',$,$,' +
        place(placement, [ox, oy, sill]) + ',' + boxShape(ow, od, roH) + ',' + str(e.id) + ',' + num(roH) + ',' + num(roW) + ',' +
        (isWindow ? '.WINDOW.,.NOTDEFINED.,$' : '.DOOR.,' + op));
      add('IFCRELFILLSELEMENT', id(key + ':fills') + ',$,$,$,' + opening + ',' + fill);
      st.items.push(fill);
      pset(key + ':fill', PSET_NAME, [
        ['EntityId', e.id == null ? undefined : String(e.id)],
        ['ModuleId', e.mod.id],
        ['ApertureType', a.type],
        ['Swing', a.swing],
      ], fill);
    }
  }

  // Foundation: the same derived pieces as fcstd.js (foundation_geom.js over the L1 silhouette).
  const f = entities.find(e => e.kind === 'foundation');
  if (f) {
    const region = computeRegion(entities.filter(e => levelOf(e) === 'L1'));
    const walls = framing.filter(e => e.kind === 'wall' && levelOf(e) === 'L1');
    const silhouette = {
      rects: region.rects,
      walls: walls.map(w => ({ id: w.id, x_mm: w.x_mm, y_mm: w.y_mm, mod: w.mod, dir: w.dir })),
      containsPoint: region.containsPoint,
      cell_mm: region.cells ? region.cells.cell_mm : undefined,
    };
    const st = storeys.L1;
    for (const pc of foundationSolids(f.params || {}, silhouette)) {
      const { dx_mm: dx, dy_mm: dy, dz_mm: dz } = pc.dims;
      const corner = [pc.center.x_mm - minx - dx / 2, -(pc.center.y_mm - miny) - dy / 2, pc.center.z_mm - dz / 2];
      const [cls, objectType, predefined] = pc.kind === 'slab' ? ['IFCSLAB', '$', '.BASESLAB.']
        : pc.kind === 'beam' ? ['IFCFOOTING', '$', '.STRIP_FOOTING.']
        : ['IFCBUILDINGELEMENTPROXY', str('frost_' + pc.kind), '.USERDEFINED.'];
      const key = 'foundation:' + pc.label;
      const ref = add(cls, id(key) + ',$,' + str('foundation_' + pc.label) + ',$,' + objectType + ',' +
        place(st.placement, corner) + ',' + boxShape(dx, dy, dz) + ',' + str(f.id) + ',' + predefined);
      st.items.push(ref);
      pset(key, PSET_NAME, [['EntityId', f.id == null ? undefined : String(f.id)], ['Kind', 'foundation'], ['Piece', pc.kind], ['Label', pc.label]], ref);
    }
  }

  if (includeRoof) {
    for (const p of roofPieces(state,minx,miny).filter(p=>!p.role)) {
      const st = storeys[p.level];
      const rotation = add('IFCAXIS2PLACEMENT3D',[point(p.corner),dir([0,-p.s,p.c]),dir([1,0,0])].join(','));
      const placement = add('IFCLOCALPLACEMENT',st.placement + ',' + rotation);
      const ref = add('IFCSLAB',id(p.name) + ',$,' + str(p.name) + ",'Concept roof deck',$," +
        placement + ',' + boxShape(p.dx,p.dy,p.dz) + ',$,.ROOF.');
      st.items.push(ref);
      pset(p.name,PSET_NAME,[['Kind','Concept roof'],['Style',p.style],['RisePer12',['IFCREAL',p.pitch]]],ref);
    }
  }

  for (const lv of levelIds) {
    if (storeys[lv].items.length) {
      add('IFCRELCONTAINEDINSPATIALSTRUCTURE', id('rel:contains:' + lv) + ',$,$,$,' + list(storeys[lv].items) + ',' + storeys[lv].ref);
    }
  }

  return ['ISO-10303-21;', 'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView_V1.0]'),'2;1');",
    'FILE_NAME(' + str(ifcFilename(projectName)) + ',' + str(timestamp) + ",('Collin DeSantis','Cameron Colby Thomson')," +
      "('Open Source Ecology'),'Iconic CAD web/js/ifc.js','Iconic CAD'," + str(LICENSE + ' - ' + LICENSE_URL) + ');',
    "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', ''].join('\n');
}

// UI entry: build from the live document and download it.
export function exportIfc(filename = ifcFilename(doc.project && doc.project.name), includeRoof = false) {
  if (isManifestSystemActive()) { alert(`IFC export is disabled for ${manifestSystemNames().notice}.`); return; }
  let text;
  try { text = buildIfc(doc, {includeRoof}); }
  catch (err) { alert(err.message); return; }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-step' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
