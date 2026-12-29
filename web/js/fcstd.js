// =====================================================
// FCSTD EXPORT (browser) — exact-spec FreeCAD, no terminal.
//
// Reproduces compile_from_json.py byte-for-byte: it uses the SAME professionally
// modelled cad_library shapes (pre-baked per direction by FreeCAD: rotate +
// normalise), positions each by injecting a global translation into the BREP's
// OCCT Locations, and adds the SAME procedural blocking (C1/C2/T) for interior
// T-junctions. Verified against the compiler: per-object volumes + centres
// identical on every layout + blocking type tested.
//
// Library BREPs live in assets/lib/<module>__<dir>.brp (rotation already baked).
// =====================================================
import {roofPieces} from './roof_export.js';
import { doc } from './state.js';
import { IN_TO_MM } from './constants.js';
import { getModuleBBox } from './geometry.js';
import { enumerateMembers } from './members.js';
import { panelHeightMM } from './designs.js';
import { regionForLevel } from './region.js';
import { foundationSolids } from './foundation_geom.js';
import { isManifestSystemActive, manifestSystemNames } from './systems.js';

// Foundation ViewProvider colors (packed FreeCAD RGBA uint): concrete-gray
// slab/beam, distinct EPS pink for the frost skirt — matches the 3D preview.
const packColor = (r, g, b) => (((r << 24) | (g << 16) | (b << 8) | 0xff) >>> 0);
const COL_CONCRETE = packColor(0x9a, 0x9a, 0x9a);
const COL_EPS      = packColor(0xd9, 0x8c, 0xb3);

const NOMINAL_TO_ACTUAL = {
  '2x2': [1.5, 1.5], '2x3': [1.5, 2.5], '2x4': [1.5, 3.5], '2x6': [1.5, 5.5],
  '2x8': [1.5, 7.25], '2x10': [1.5, 9.25], '2x12': [1.5, 11.25],
};

// Wall specs — generated from wall_instances.yaml by scripts/gen_specs.py.
// Loaded lazily from assets/lib/specs.json on first export; do NOT hand-edit here.
// Parity contract with compile_from_json.py: tests/parity.mjs
let WALL_SPECS = null;

// %.15g-style: up to 15 significant digits, no trailing zeros.
const g15 = (v) => (+v.toPrecision(15)).toString();

// Inject a global translation into a BREP by appending OCCT Locations and
// repointing the top shape (proven equivalent to shape.translate in FreeCAD).
// Roof boxes also rotate about X. The Y-mirror that makes the export match the Y-up world is
// baked into the library solids at build time (scripts/bake_geometry.py), so we
// never inject a det-(-1) mirror Location here. A runtime mirror reverses the
// top-shape orientation flag, which FreeCAD's GUI refuses to render (the solids
// load but draw invisible). Plain translation keeps the geometry forward/clean.
function translateBrep(text, tx, ty, tz, angle = 0) {
  const lines = text.split('\n');
  const li = lines.findIndex(l => l.startsWith('Locations '));
  const n = parseInt(lines[li].split(/\s+/)[1], 10);
  let p = li + 1;
  for (let k = 0; k < n; k++) {
    const f = lines[p].trim();
    if (f === '1') p += 4;
    else if (f.startsWith('2')) p += 1;
    else throw new Error('unknown location flag: ' + f);
  }
  const m = text.replace(/\s+$/, '').match(/\+(\d+)\s+(\d+)$/);
  const shp = +m[1], toploc = +m[2];
  const elem = ['1',
    '              1               0               0 ' + g15(tx) + ' ',
    '              0               1               0 ' + g15(ty) + ' ',
    '              0               0               1 ' + g15(tz) + ' '];
  if (angle) {
    const c = g15(Math.cos(angle)), s = g15(Math.sin(angle));
    elem[2] = `0 ${c} ${-s} ${g15(ty)} `;
    elem[3] = `0 ${s} ${c} ${g15(tz)} `;
  }
  let newcount, newtop, insert;
  if (toploc === 0) { insert = elem; newcount = n + 1; newtop = n + 1; }
  else { insert = elem.concat(['2 ' + toploc + ' 1 ' + (n + 1) + ' 1 0']); newcount = n + 2; newtop = n + 2; }
  lines.splice(p, 0, ...insert);
  lines[li] = 'Locations ' + newcount;
  let t2 = lines.join('\n').replace(/\s+$/, '');
  t2 = t2.replace(new RegExp('\\+' + shp + '\\s+' + toploc + '$'), '+' + shp + ' ' + newtop) + '\n';
  return t2;
}

// Box BREP at corner (tx,ty,tz) with dims (dx,dy,dz) — for blocking pieces.
let BOX_TEMPLATE = null;
export function boxBrep(dx, dy, dz, tx, ty, tz, template = BOX_TEMPLATE, angle = 0) {
  let s = template;
  for (const [tok, val] of [['1111', dx], ['222', dy], ['3333', dz]]) {
    s = s.split(`${tok}.00000000000000000`).join(val.toFixed(17));
    s = s.split(`${tok}.000000000000000`).join(val.toFixed(15));
  }
  return translateBrep(s, tx, ty, tz, angle);
}

// ---- blocking (ported verbatim from compile_from_json.create_blocking) ------
function studPositions(wIn, stIn, oc) {
  const pos = [0]; const right = wIn - stIn; let cur = oc;
  while (cur + stIn <= right) { pos.push(cur); cur += oc; }
  if (pos[pos.length - 1] !== right) pos.push(right);
  return pos;
}
function studCentersAssembled(d, tx, ty, w, studs, st) {
  return studs.map(s => {
    const c = (s + st / 2) * IN_TO_MM;
    return { north: tx + c, south: tx + w - c, east: ty + c, west: ty + w - c }[d];
  });
}
function frameDepthRange(d, tx, ty, sd, osb) {
  return { north: [ty + osb, ty + osb + sd], south: [ty, ty + sd],
           east: [tx, tx + sd], west: [tx + osb, tx + osb + sd] }[d];
}
function canonicalContact(d, w, cx, cy, wx, wy) {
  return { north: cx - wx, south: w - (cx - wx), east: cy - wy, west: w - (cy - wy) }[d];
}
function createBlocking(conn, byId, minx, miny) {
  const target = byId[conn.target_id];
  if (!target) return [];
  const tm = target.mod.id;
  let params = null;
  for (const [k, v] of Object.entries(WALL_SPECS)) {
    if (tm.startsWith(k) || k.startsWith(tm)) { params = v; break; }
  }
  if (!params) return [];
  const wIn = params.w * 12, hIn = params.h * 12;
  const [stIn, sdIn] = NOMINAL_TO_ACTUAL[params.lum];
  const osbIn = params.osb || 0, oc = params.oc;
  const w = wIn * IN_TO_MM, H = hIn * IN_TO_MM, st = stIn * IN_TO_MM, sd = sdIn * IN_TO_MM, osb = osbIn * IN_TO_MM;
  const plate = st, studH = H - 2 * plate, bt = 1.5 * IN_TO_MM, bd = 3.5 * IN_TO_MM;
  const tx = target.x_mm - minx, ty = target.y_mm - miny;
  const cx = conn.contact_x_mm - minx, cy = conn.contact_y_mm - miny;
  const d = target.dir, isH = d === 'north' || d === 'south';
  const [dmin, dmax] = frameDepthRange(d, tx, ty, sd, osb);
  const flush = (d === 'north' || d === 'west') ? dmax - bt : dmin;
  const out = [], typ = conn.blocking || 'C1', iwallHalf = bt / 2, along = isH ? cx : cy;

  if (typ === 'C2') {
    const ctrs = studCentersAssembled(d, tx, ty, w, studPositions(wIn, stIn, oc), stIn);
    const sh = stIn * IN_TO_MM / 2, rs = along + iwallHalf, ls = along - iwallHalf - bd;
    const ov = (a, b) => ctrs.some(c => a < c + sh && b > c - sh);
    if (!ov(rs, rs + bd)) out.push(isH ? [bd, bt, studH, rs, flush, plate] : [bt, bd, studH, flush, rs, plate]);
    if (!ov(ls, ls + bd)) out.push(isH ? [bd, bt, studH, ls, flush, plate] : [bt, bd, studH, flush, ls, plate]);
  } else if (typ === 'C1') {
    const ctrs = studCentersAssembled(d, tx, ty, w, studPositions(wIn, stIn, oc), stIn);
    const sh = stIn * IN_TO_MM / 2;
    const near = ctrs.reduce((a, b) => Math.abs(b - along) < Math.abs(a - along) ? b : a);
    const bs = along >= near ? near + sh : near - sh - bd;
    out.push(isH ? [bd, bt, studH, bs, flush, plate] : [bt, bd, studH, flush, bs, plate]);
  } else if (typ === 'T') {
    const cin = canonicalContact(d, w, cx + minx, cy + miny, target.x_mm, target.y_mm) / IN_TO_MM;
    const studs = studPositions(wIn, stIn, oc);
    let le = 0, rsi = wIn - stIn;
    for (const sp of studs) { if (sp + stIn <= cin) le = sp + stIn; if (sp >= cin) { rsi = sp; break; } }
    const blen = rsi - le;
    if (blen <= 0) return [];
    const blmm = blen * IN_TO_MM, lmm = le * IN_TO_MM, nb = 4, bsp = studH / (nb + 1);
    for (let i = 0; i < nb; i++) {
      const z = plate + bsp * (i + 1) - bd / 2;
      if (isH) {
        const bx = d === 'north' ? tx + lmm : tx + w - (lmm + blmm);
        out.push([blmm, bt, bd, bx, flush, z]);
      } else {
        const by = d === 'east' ? ty + lmm : ty + w - (lmm + blmm);
        out.push([bt, blmm, bd, flush, by, z]);
      }
    }
  }
  return out;
}

function objBlock(name, label, visible = true) {
  // App-side Visibility is required: with a GuiDocument.xml present, FreeCAD
  // blanks objects whose App object has no Visibility property (even though the
  // Gui ViewProvider says visible). The terminal/FreeCAD-written Document.xml
  // includes it; we must too. Folder visibility does NOT cascade to children,
  // so a hidden piece (e.g. skirt) must carry Visibility=false on the part.
  return `        <Object name="${name}"><Properties Count="4" TransientCount="0">
                <Property name="Label" type="App::PropertyString" status="134217728"><String value="${label}"/></Property>
                <Property name="Visibility" type="App::PropertyBool" status="1"><Bool value="${visible ? 'true' : 'false'}"/></Property>
                <Property name="Placement" type="App::PropertyPlacement" status="8388608"><PropertyPlacement Px="0.0" Py="0.0" Pz="0.0" Q0="0.0" Q1="0.0" Q2="0.0" Q3="1.0" A="0.0" Ox="0.0" Oy="0.0" Oz="1.0"/></Property>
                <Property name="Shape" type="Part::PropertyPartShape"><Part file="${name}.brp"/><ElementMap/></Property>
        </Properties></Object>\n`;
}
// A real FreeCAD tree folder (App::DocumentObjectGroup): its Group PropertyLinkList
// references the child object names, so FreeCAD opens it as an expandable folder
// (not flat name-prefixed solids). Format mirrors what FreeCAD itself writes
// (GroupExtension + LinkList), trimmed to the properties FreeCAD needs to restore.
function groupBlock(name, label, children, visible = true) {
  const links = children.map(c => `                    <Link value="${c}"/>`).join('\n');
  const visStr = visible ? 'true' : 'false';
  return `        <Object name="${name}" Extensions="True">
            <Extensions Count="1">
                <Extension type="App::GroupExtension" name="GroupExtension"/>
            </Extensions>
            <Properties Count="3" TransientCount="0">
                <Property name="Group" type="App::PropertyLinkList">
                    <LinkList count="${children.length}">
${links}
                    </LinkList>
                </Property>
                <Property name="Label" type="App::PropertyString" status="134217728"><String value="${label}"/></Property>
                <Property name="Visibility" type="App::PropertyBool" status="1"><Bool value="${visStr}"/></Property>
            </Properties>
        </Object>\n`;
}

// parts = [{name,label,brep,color?}]; groups = [{name,label,children:[name…]}].
// Part::Feature objects are declared first, then the group folders that link
// them (children must exist before the group that references them).
export function documentXml(parts, groups) {
  const total = parts.length + groups.length;
  const partDeps = parts.map(o => `        <ObjectDeps Name="${o.name}" Count="0"/>\n`).join('');
  const groupDeps = groups.map(g =>
    `        <ObjectDeps Name="${g.name}" Count="${g.children.length}">\n` +
    g.children.map(c => `            <Dep Name="${c}"/>\n`).join('') +
    `        </ObjectDeps>\n`).join('');
  const partDecl = parts.map((o, i) => `        <Object type="Part::Feature" name="${o.name}" id="${2000 + i}" />\n`).join('');
  const groupDecl = groups.map((g, i) => `        <Object type="App::DocumentObjectGroup" name="${g.name}" id="${2000 + parts.length + i}" />\n`).join('');
  const partData = parts.map(o => objBlock(o.name, o.label, o.visible !== false)).join('');
  const groupData = groups.map(g => groupBlock(g.name, g.label, g.children, g.visible !== false)).join('');
  return `<?xml version='1.0' encoding='utf-8'?>
<Document SchemaVersion="4" FileVersion="1">
    <Properties Count="1" TransientCount="0"><Property name="Label" type="App::PropertyString" status="16777217"><String value="IconicCAD"/></Property></Properties>
    <Objects Count="${total}" Dependencies="${groups.length}">
${partDeps}${groupDeps}${partDecl}${groupDecl}    </Objects>
    <ObjectData Count="${total}">
${partData}${groupData}    </ObjectData>
</Document>
`;
}

// GuiDocument.xml — FreeCAD stores per-object visibility + the saved camera here.
// Without it, FreeCAD opens our objects HIDDEN and with a non-deterministic
// default camera (which reads as "upside down"). We write Visibility=true for
// every object and an isometric, Z-up camera framing the model from the +Y
// (exterior) side, matching the 3D preview. Orientation is the fixed iso quat
// for view direction (-1,-1,-1) with up +Z.
const ISO_ORIENT = '0.1870 0.4516 0.8722  2.4476';
function cameraSettings(b) {
  const minZ = b.minZ || 0; // foundation extends below z=0; frame it too
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2, cz = (minZ + b.maxZ) / 2;
  const m = Math.max(b.maxX - b.minX, b.maxZ - minZ, 1000), k = m * 1.5;
  const focal = k * Math.sqrt(3);
  const L = [
    '#Inventor V2.1 ascii', '', '',
    'OrthographicCamera {',
    '  viewportMapping ADJUST_CAMERA',
    `  position ${g15(cx + k)} ${g15(cy + k)} ${g15(cz + k)}`,
    `  orientation ${ISO_ORIENT}`,
    '  nearDistance 1',
    `  farDistance ${g15(focal * 3)}`,
    '  aspectRatio 1',
    `  focalDistance ${g15(focal)}`,
    `  height ${g15(m * 1.5)}`,
    '}', ''];
  return L.join('&#10;');
}
// One ViewProvider per object. Visibility=true always; foundation pieces also
// carry a ShapeColor (concrete-gray / EPS-pink) so the slab/beam/skirt read
// distinctly. Group folders get a ViewProvider too (visibility only).
function viewProvider(name, color, visible = true) {
  const hasColor = color != null;
  const visStr = visible ? 'true' : 'false';
  const colorProp = hasColor ? `
                <Property name="ShapeColor" type="App::PropertyColor">
                    <PropertyColor value="${color}"/>
                </Property>` : '';
  return `        <ViewProvider name="${name}" expanded="0">
            <Properties Count="${hasColor ? 2 : 1}" TransientCount="0">
                <Property name="Visibility" type="App::PropertyBool"><Bool value="${visStr}"/></Property>${colorProp}
            </Properties>
        </ViewProvider>\n`;
}
export function guiDocumentXml(parts, groups, bounds) {
  const total = parts.length + groups.length;
  const vps = parts.map(o => viewProvider(o.name, o.color, o.visible !== false)).join('')
            + groups.map(g => viewProvider(g.name, undefined, g.visible !== false)).join('');
  return `<?xml version='1.0' encoding='utf-8'?>
<!DOCTYPE GuiDocument>
<Document SchemaVersion="1">
    <ViewProviderData Count="${total}">
${vps}    </ViewProviderData>
    <Camera settings="${cameraSettings(bounds)}"/>
</Document>
`;
}

const brepCache = {};
async function libBrep(modId, dir) {
  const key = `${modId}__${dir}`;
  if (!brepCache[key]) brepCache[key] = await (await fetch(`assets/lib/${key}.brp`, { cache: 'reload' })).text();
  return brepCache[key];
}

// Exposed for the node verification harness (not used by the app).
export const _test = {
  translateBrep, createBlocking, documentXml, objBlock, groupBlock, guiDocumentXml,
  boxBrep: (dx, dy, dz, tx, ty, tz, tmpl) => { BOX_TEMPLATE = tmpl; return boxBrep(dx, dy, dz, tx, ty, tz); },
  setWallSpecs: (s) => { WALL_SPECS = s; },
};

// Capitalize a trade key for the folder label ('framing' -> 'Framing').
const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
// Folder label for a level-aware trade: 'L1' -> 'Level_1', 'L2' -> 'Level_2'.
const levelLabel = lvl => `Level_${String(lvl).replace(/^L/, '')}`;

export async function exportFcstd(filename = 'house.FCStd', includeRoof = false) {
  if (isManifestSystemActive()) { alert(`FreeCAD export is disabled for ${manifestSystemNames().notice}.`); return; }
  // Framing entities; the foundation is the derived entity (params only).
  const ents = doc.entities.filter(e => e.kind === 'wall' || e.kind === 'iwall');
  if (ents.length === 0) { alert('Place some modules first.'); return; }
  const l1Ents = ents.filter(e => (e.level || 'L1') === 'L1');
  const l2BaseZ = l1Ents.length
    ? Math.max(...l1Ents.map(e => panelHeightMM(enumerateMembers(e.mod)))) : 0;
  const ez = (e) => (e.level || 'L1') === 'L2' ? l2BaseZ : 0;
  // cache: 'reload' — always pull the current library assets from the network.
  // The export geometry is baked into these .brp/.json files; a stale HTTP-cached
  // copy (e.g. pre-mirror breps) silently produces a wrong/mirrored export even
  // though the rest of the page is up to date. The files are tiny.
  if (!WALL_SPECS) WALL_SPECS = await (await fetch('assets/lib/specs.json', { cache: 'reload' })).json();
  if (!BOX_TEMPLATE) BOX_TEMPLATE = await (await fetch('assets/box_template.brp', { cache: 'reload' })).text();
  // Preload every wall BREP so the (sync) trade producers below can build solids
  // without awaiting per-piece.
  for (const e of ents) await libBrep(e.mod.id, e.dir);

  const minx = Math.min(...ents.map(e => e.x_mm));
  const miny = Math.min(...ents.map(e => e.y_mm));
  const byId = {}; for (const e of ents) byId[e.id] = e;

  // Model bounds (mm), Y already mirrored to match the exported geometry, for
  // the GuiDocument.xml camera framing. minZ starts at 0 and is pushed negative
  // by the foundation producer so the camera frames everything below grade too.
  const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: 0, maxZ: 0 };
  for (const e of ents) {
    const x0 = e.x_mm - minx, yb = e.y_mm - miny;
    const bb = getModuleBBox(e.mod, e.dir);
    const h = panelHeightMM(enumerateMembers(e.mod)) || e.mod.height_mm;
    bounds.minX = Math.min(bounds.minX, x0); bounds.maxX = Math.max(bounds.maxX, x0 + bb.w);
    bounds.minY = Math.min(bounds.minY, -yb - bb.h); bounds.maxY = Math.max(bounds.maxY, -yb);
    bounds.maxZ = Math.max(bounds.maxZ, ez(e) + h);
  }

  // ---- Trade-agnostic export registry (§2) --------------------------------
  // Each producer yields labeled Part objects {name,label,brep,color?}. A
  // level-aware trade emits one folder per level (Framing_Level_1, …); a
  // level-agnostic trade emits one folder (Foundation). Adding a future trade =
  // add a registry entry; no other exporter edits.
  let wallN = 0, blkN = 0;

  // FRAMING — wraps the EXISTING wall/blocking BREP emission, per level.
  function framingObjs(level) {
    const out = [];
    for (const e of ents) {
      if ((e.level || 'L1') !== level) continue;
      // Library solids are pre-mirrored to Y in [-extent, 0] (bake_geometry), so
      // a plain translation by -(y-miny) lands them in the Y-up world. Blocking
      // boxes are built canonical at Y in [0, dy], so mirror their corner to
      // [-ty-dy, -ty] (a box is symmetric, so position is all that's needed).
      out.push({ name: `Wall${wallN}`, label: `wall_${String(wallN).padStart(2, '0')}_${e.id}`,
                 brep: translateBrep(brepCache[`${e.mod.id}__${e.dir}`], e.x_mm - minx, -(e.y_mm - miny), ez(e)) });
      wallN++;
      for (const conn of (e.connections || [])) {
        for (const [dx, dy, dz, tx, ty, tz] of createBlocking(conn, byId, minx, miny)) {
          out.push({ name: `Blk${blkN}`, label: `blocking_${String(blkN).padStart(2, '0')}_${conn.blocking || 'C'}`,
                     brep: boxBrep(dx, dy, dz, tx, -ty - dy, tz + ez(e)) });
          blkN++;
        }
      }
    }
    return out;
  }

  // FOUNDATION — shared pure derivation (foundation_geom.js), the same source
  // of truth as the 3D preview. Returns {slabParts, beamParts, skirtParts}.
  // Beam sub-folder → visible; Skirt sub-folder → invisible by default.
  function foundationObjs() {
    const f = doc.entities.find(e => e.kind === 'foundation');
    if (!f) return { slabParts: [], beamParts: [], skirtParts: [] };
    const region = regionForLevel('L1');
    const fl1Walls = ents.filter(e => e.kind === 'wall' && (e.level || 'L1') === 'L1');
    const silhouette = {
      rects: region.rects,
      walls: fl1Walls.map(w => ({ id: w.id, x_mm: w.x_mm, y_mm: w.y_mm, mod: w.mod, dir: w.dir })),
      containsPoint: region.containsPoint,
      cell_mm: region.cells ? region.cells.cell_mm : undefined,
    };
    const slabParts = [], beamParts = [], skirtParts = [];
    for (const pc of foundationSolids(f.params, silhouette)) {
      const { dx_mm: dx, dy_mm: dy, dz_mm: dz } = pc.dims;
      const fx = pc.center.x_mm - minx;
      const fy = -(pc.center.y_mm - miny);
      const fz = pc.center.z_mm;
      const obj = { name: `foundation_${pc.label}`, label: `foundation_${pc.label}`,
                    brep: boxBrep(dx, dy, dz, fx - dx / 2, fy - dy / 2, fz - dz / 2),
                    color: pc.kind === 'skirt' ? COL_EPS : COL_CONCRETE,
                    visible: pc.kind !== 'skirt' }; // skirt hidden by default (per-part, not just folder)
      bounds.minX = Math.min(bounds.minX, fx - dx / 2); bounds.maxX = Math.max(bounds.maxX, fx + dx / 2);
      bounds.minY = Math.min(bounds.minY, fy - dy / 2); bounds.maxY = Math.max(bounds.maxY, fy + dy / 2);
      bounds.minZ = Math.min(bounds.minZ, fz - dz / 2);
      if (pc.kind === 'slab')       slabParts.push(obj);
      else if (pc.kind === 'beam')  beamParts.push(obj);
      else                          skirtParts.push(obj);
    }
    return { slabParts, beamParts, skirtParts };
  }

  const levelsPresent = [...new Set(ents.map(e => e.level || 'L1'))];

  const parts = [], groups = [];
  // Framing — one folder per level.
  for (const lvl of levelsPresent) {
    const objs = framingObjs(lvl);
    if (!objs.length) continue;
    const gname = `${cap('framing')}_${levelLabel(lvl)}`;
    parts.push(...objs);
    groups.push({ name: gname, label: gname, children: objs.map(o => o.name) });
  }
  // Foundation — slab / beam / skirt each in their own sub-folder under
  // Foundation. Slab + beam visible; skirt invisible by default.
  {
    const { slabParts, beamParts, skirtParts } = foundationObjs();
    if (slabParts.length || beamParts.length || skirtParts.length) {
      parts.push(...slabParts, ...beamParts, ...skirtParts);
      // Sub-folders first (must exist before the parent group references them).
      if (slabParts.length)  groups.push({ name: 'Foundation_Slab',  label: 'Foundation_Slab',  children: slabParts.map(o => o.name),  visible: true });
      if (beamParts.length)  groups.push({ name: 'Foundation_Beam',  label: 'Foundation_Beam',  children: beamParts.map(o => o.name),  visible: true });
      if (skirtParts.length) groups.push({ name: 'Foundation_Skirt', label: 'Foundation_Skirt', children: skirtParts.map(o => o.name), visible: false });
      const fndChildren = [
        ...(slabParts.length  ? ['Foundation_Slab']  : []),
        ...(beamParts.length  ? ['Foundation_Beam']  : []),
        ...(skirtParts.length ? ['Foundation_Skirt'] : []),
      ];
      groups.push({ name: 'Foundation', label: 'Foundation', children: fndChildren });
    }
  }

  if (includeRoof) {
    const pieces = roofPieces(doc,minx,miny);
    for (const p of pieces) {
      const z = ez(p);
      const [x,y,base] = p.corner;
      const brep = boxBrep(p.dx,p.dy,p.dz,x,y,z+base,BOX_TEMPLATE,p.angle);
      bounds.maxZ = Math.max(bounds.maxZ,z+p.cz+(Math.abs(p.s)*p.dy+p.c*p.dz)/2);
      parts.push({name:p.name,label:p.name,brep});
    }
    groups.push({name:'ConceptRoof',label:'Concept roof',children:pieces.map(p=>p.name)});
  }

  // Vendored locally (web/vendor/) so offline shop/site deployments can export
  // FCStd with no CDN/network dependency. See CAD-AUD-012.
  const { default: JSZip } = await import('../vendor/jszip.min.mjs');
  const zip = new JSZip();
  zip.file('Document.xml', documentXml(parts, groups));
  // FreeCAD is sensitive to member order here: if GuiDocument.xml is restored
  // before the Part sidecar BREPs, GUI view providers can come up visible but
  // with no drawable shape in the viewport. FreeCAD-written FCStd files place
  // the shape payloads before GuiDocument.xml; keep that order.
  for (const o of parts) zip.file(`${o.name}.brp`, o.brep);
  zip.file('GuiDocument.xml', guiDocumentXml(parts, groups, bounds));
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}
