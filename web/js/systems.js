const IN_TO_MM = 25.4;

const SEH = {
  id: 'seh',
  label: 'SEH Panelized',
  module_grid_in: 12,
  stud_spacing_in: 16,
  wall_depth_in: 5.9375,
  palette: [
    { id: 'wall_4x8_2x6_16oc', label: '4x8 16OC', thumb: 'thumbs/wall_4x8_2x6_16oc.png', brep_base: 'assets/lib/wall_4x8_2x6_16oc', width_in: 48, height_in: 96, depth_in: 5.9375, stud_spacing_in: 16, top_plate_count: 2, exterior_face: '-y' },
    { id: 'wall_4x8_2x6_24oc', label: '4x8 24OC', thumb: 'thumbs/wall_4x8_2x6_24oc.png', brep_base: 'assets/lib/wall_4x8_2x6_24oc', width_in: 48, height_in: 96, depth_in: 5.9375, stud_spacing_in: 24, top_plate_count: 2, exterior_face: '-y' },
    { id: 'wall_3x8.5_2x6_16oc', label: '3x8.5 16OC', thumb: 'thumbs/wall_3x8.5_2x6_16oc.png', brep_base: 'assets/lib/wall_3x8.5_2x6_16oc', width_in: 36, height_in: 102, depth_in: 5.9375, stud_spacing_in: 16, top_plate_count: 2, exterior_face: '-y' },
  ],
};

const VCS12 = {
  id: 'vcs12',
  label: 'VCS 12-ft Demonstrator',
  module_grid_in: 12,
  stud_spacing_in: 24,
  wall_depth_in: 6,
  palette: [
    { id: 'extwall_front_rake', label: 'Exterior wall front rake module', thumb: 'assets/lib/vcs12/extwall_front_rake.svg', brep_base: 'assets/lib/vcs12/extwall_front_rake', width_in: 48, height_in: 60, depth_in: 6, exterior_face: '-y' },
    { id: 'extwall_side_rake', label: 'Exterior wall side rake module', thumb: 'assets/lib/vcs12/extwall_side_rake.svg', brep_base: 'assets/lib/vcs12/extwall_side_rake', width_in: 48, height_in: 60, depth_in: 6, exterior_face: '-y' },
    { id: 'extwall_single_door', type: 'door', label: 'Exterior wall single door module', thumb: 'assets/lib/vcs12/extwall_single_door.svg', brep_base: 'assets/lib/vcs12/extwall_single_door', width_in: 48, height_in: 96, depth_in: 6, exterior_face: '-y' },
    { id: 'extwall_standard', type: 'standard', label: 'Standard exterior wall module', thumb: 'assets/lib/vcs12/extwall_standard.svg', brep_base: 'assets/lib/vcs12/extwall_standard', width_in: 48, height_in: 96, depth_in: 6, exterior_face: '-y' },
    { id: 'extwall_window', type: 'window', label: 'Exterior wall window module', thumb: 'assets/lib/vcs12/extwall_window.svg', brep_base: 'assets/lib/vcs12/extwall_window', width_in: 48, height_in: 96, depth_in: 6, exterior_face: '-y' },
  ],
};

// Mirrors web/data/systems/obi.json, which replaces it when loaded. That file
// is written by `scripts/bake_external_library.py --system obi` from
// https://github.com/OpenSourceEcology/obi-library.
const OBI = {
  id: 'obi',
  label: 'OBI modules',
  module_grid_in: 3,
  stud_spacing_in: 24,
  wall_depth_in: 6.5,
  palette: [
    { id: 'chicken_door_wall_48', label: 'Plywood wall module with chicken door, 48 in', thumb: 'assets/lib/obi/chicken_door_wall_48.svg', brep_base: 'assets/lib/obi/chicken_door_wall_48', width_in: 48, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'glazed_door_4x8x6_5', label: 'Glazed door module, 4 x 8 ft, 6.5 in', thumb: 'assets/lib/obi/glazed_door_4x8x6_5.svg', brep_base: 'assets/lib/obi/glazed_door_4x8x6_5', width_in: 48, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'glazed_door_frame_48', label: 'Door frame wall module with glazed door, 48 in', thumb: 'assets/lib/obi/glazed_door_frame_48.svg', brep_base: 'assets/lib/obi/glazed_door_frame_48', width_in: 48, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'glazed_edge_wall_a_48', label: 'Glazed edge wall module A, 48 in (2015)', thumb: 'assets/lib/obi/glazed_edge_wall_a_48.svg', brep_base: 'assets/lib/obi/glazed_edge_wall_a_48', width_in: 48, height_in: 96, depth_in: 6.25, exterior_face: '-y' },
    { id: 'glazed_edge_wall_b_48', label: 'Glazed edge wall module B, 48 in (2015)', thumb: 'assets/lib/obi/glazed_edge_wall_b_48.svg', brep_base: 'assets/lib/obi/glazed_edge_wall_b_48', width_in: 48, height_in: 96, depth_in: 6.25, exterior_face: '-y' },
    { id: 'glazed_vent_wall_48', label: 'Glazed wall module with vent, 48 in', thumb: 'assets/lib/obi/glazed_vent_wall_48.svg', brep_base: 'assets/lib/obi/glazed_vent_wall_48', width_in: 48, height_in: 96, depth_in: 7.5, exterior_face: '-y' },
    { id: 'glazed_vent_wall_4x8x7_5', label: 'Glazed wall module with vent, 4 x 8 ft, 7.5 in', thumb: 'assets/lib/obi/glazed_vent_wall_4x8x7_5.svg', brep_base: 'assets/lib/obi/glazed_vent_wall_4x8x7_5', width_in: 48, height_in: 96, depth_in: 7.25, exterior_face: '-y' },
    { id: 'glazed_wall_39', label: 'Glazed wall module, 39 in', thumb: 'assets/lib/obi/glazed_wall_39.svg', brep_base: 'assets/lib/obi/glazed_wall_39', width_in: 39, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'glazed_wall_48', label: 'Glazed wall module, 48 in', thumb: 'assets/lib/obi/glazed_wall_48.svg', brep_base: 'assets/lib/obi/glazed_wall_48', width_in: 48, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'insulated_wall_1x8x6_5', label: 'Insulated wall module, 1 x 8 ft, 6.5 in', thumb: 'assets/lib/obi/insulated_wall_1x8x6_5.svg', brep_base: 'assets/lib/obi/insulated_wall_1x8x6_5', width_in: 12, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'insulated_wall_2x8x6_5', label: 'Insulated wall module, 2 x 8 ft, 6.5 in', thumb: 'assets/lib/obi/insulated_wall_2x8x6_5.svg', brep_base: 'assets/lib/obi/insulated_wall_2x8x6_5', width_in: 24, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'insulated_wall_3x8x6_5', label: 'Insulated wall module, 3 x 8 ft, 6.5 in', thumb: 'assets/lib/obi/insulated_wall_3x8x6_5.svg', brep_base: 'assets/lib/obi/insulated_wall_3x8x6_5', width_in: 36, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'insulated_wall_4x8x6_5', label: 'Insulated wall module, 4 x 8 ft, 6.5 in', thumb: 'assets/lib/obi/insulated_wall_4x8x6_5.svg', brep_base: 'assets/lib/obi/insulated_wall_4x8x6_5', width_in: 48, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
    { id: 'plywood_wall_48', label: 'Plywood wall module, 48 in', thumb: 'assets/lib/obi/plywood_wall_48.svg', brep_base: 'assets/lib/obi/plywood_wall_48', width_in: 48, height_in: 96, depth_in: 6, exterior_face: '-y' },
    { id: 'window_wall_4x8x6_5', label: 'Window wall module, 4 x 8 ft, 6.5 in', thumb: 'assets/lib/obi/window_wall_4x8x6_5.svg', brep_base: 'assets/lib/obi/window_wall_4x8x6_5', width_in: 48, height_in: 96, depth_in: 6.5, exterior_face: '-y' },
  ],
};

// Manifest systems take their palette from a baked library manifest. They
// place exterior wall modules only; interior walls, apertures, BOM pricing,
// the foundation trade, fab drawings and CAD export stay disabled.
const MANIFEST_SYSTEMS = new Map([
  ['vcs12', { short: 'VCS-12', notice: 'the VCS-12 demonstrator' }],
  ['obi', { short: 'OBI modules', notice: 'the OBI modules system' }],
]);

// System ids older saved projects may name, mapped to the current id.
const LEGACY_SYSTEM_IDS = new Map([['obi_greenhouse', 'obi']]);

const manifests = new Map([['seh', SEH], ['vcs12', VCS12], ['obi', OBI]]);
let activeSystemId = 'seh';

// The current id for a system id read from a saved file.
export function canonicalSystemId(id) {
  return LEGACY_SYSTEM_IDS.get(id) || id;
}

export function systemIds() {
  return [...manifests.keys()];
}

export function getSystemManifest(id = activeSystemId) {
  return manifests.get(id) || null;
}

export function activeSystem() {
  return getSystemManifest(activeSystemId);
}

export function setActiveSystem(id) {
  if (!manifests.has(id)) throw new Error(`Unknown construction system: ${id}`);
  activeSystemId = id;
  return activeSystem();
}

export function isManifestSystem(id) {
  return MANIFEST_SYSTEMS.has(id);
}

export function isManifestSystemActive() {
  return isManifestSystem(activeSystemId);
}

// Names used in notices: { short: 'VCS-12', notice: 'the VCS-12 demonstrator' }.
export function manifestSystemNames(id = activeSystemId) {
  return MANIFEST_SYSTEMS.get(id) || null;
}

export function exteriorWallDepthMM() {
  return activeSystem().wall_depth_in * IN_TO_MM;
}

export function moduleGridMM() {
  return activeSystem().module_grid_in * IN_TO_MM;
}

export function manifestPaletteModules(id = activeSystemId) {
  const manifest = getSystemManifest(id);
  if (!manifest) return [];
  return manifest.palette.map(p => ({
    id: p.id,
    label: p.label,
    thumb: p.thumb,
    brep_base: p.brep_base,
    width_mm: p.width_in * IN_TO_MM,
    height_mm: p.height_in * IN_TO_MM,
    depth_mm: p.depth_in * IN_TO_MM,
    stud_spacing_mm: (p.stud_spacing_in ?? manifest.stud_spacing_in) * IN_TO_MM,
    top_plate_count: p.top_plate_count ?? 1,
    exterior_face: p.exterior_face,
    system: manifest.id,
    ...(p.type ? { type: p.type } : {}),
  }));
}

export function findSystemModule(moduleId, systemId = activeSystemId) {
  return manifestPaletteModules(systemId).find(m => m.id === moduleId) || null;
}

export async function loadSystemManifests(base = 'data/systems') {
  if (typeof fetch !== 'function') return manifests;
  for (const id of ['seh', ...MANIFEST_SYSTEMS.keys()]) {
    const resp = await fetch(`${base}/${id}.json`, { cache: 'reload' });
    if (!resp.ok) throw new Error(`Unable to load construction system ${id}: HTTP ${resp.status}`);
    const manifest = await resp.json();
    validateManifest(manifest);
    manifests.set(manifest.id, manifest);
  }
  return manifests;
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw new Error('Invalid construction system manifest');
  if (!manifest.id || !manifest.label) throw new Error('Construction system manifest missing id or label');
  for (const key of ['module_grid_in', 'stud_spacing_in', 'wall_depth_in']) {
    if (!(Number(manifest[key]) > 0)) throw new Error(`${manifest.id} manifest has invalid ${key}`);
  }
  if (!Array.isArray(manifest.palette)) throw new Error(`${manifest.id} manifest missing palette`);
}
