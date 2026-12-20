import { existsSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { IN_TO_MM, MODULES, WALL_DEPTH } from '../web/js/constants.js';
import {
  getSystemManifest, isManifestSystem, loadSystemManifests, manifestPaletteModules,
  manifestSystemNames, systemIds,
} from '../web/js/systems.js';

let passed = 0, failed = 0;
const fail = m => { console.error(`  FAIL ${m}`); failed++; };
const ok = m => { passed++; if (process.env.VERBOSE) console.log(`  ok ${m}`); };
const eq = (got, want, label) => got === want ? ok(`${label} = ${want}`) : fail(`${label} = ${got}, want ${want}`);

const seh = getSystemManifest('seh');
eq(seh.id, 'seh', 'seh id');
eq(seh.module_grid_in, 12, 'seh grid');
eq(seh.wall_depth_in, 5.9375, 'seh wall depth in');
eq(WALL_DEPTH, 5.9375 * IN_TO_MM, 'WALL_DEPTH regression');

const modules = manifestPaletteModules('seh');
eq(JSON.stringify(MODULES), JSON.stringify(modules), 'SEH MODULES from manifest');
eq(MODULES.find(m => m.id === 'wall_4x8_2x6_16oc').width_mm, 48 * IN_TO_MM, '4ft width');
eq(MODULES.find(m => m.id === 'wall_3x8.5_2x6_16oc').width_mm, 36 * IN_TO_MM, '3ft width');

// Manifest systems: the inline copies in systems.js match the baked JSON files.
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
for (const id of ['vcs12', 'obi_greenhouse']) {
  const inline = getSystemManifest(id);
  const baked = readJson(`web/data/systems/${id}.json`);
  if (isDeepStrictEqual(inline, baked)) ok(`${id} inline manifest matches JSON`);
  else fail(`${id} inline manifest differs from web/data/systems/${id}.json`);
}

eq(JSON.stringify(systemIds()), JSON.stringify(['seh', 'vcs12', 'obi_greenhouse']), 'system ids');
eq(isManifestSystem('seh'), false, 'seh is not a manifest system');
eq(isManifestSystem('vcs12'), true, 'vcs12 is a manifest system');
eq(isManifestSystem('obi_greenhouse'), true, 'obi_greenhouse is a manifest system');
eq(manifestSystemNames('vcs12').notice, 'the VCS-12 demonstrator', 'vcs12 notice name');
eq(manifestSystemNames('vcs12').short, 'VCS-12', 'vcs12 short name');
eq(manifestSystemNames('obi_greenhouse').short, 'OBI greenhouse', 'obi short name');
eq(manifestSystemNames('seh'), null, 'seh has no manifest-system names');

// VCS-12 palette is unchanged.
const vcs = manifestPaletteModules('vcs12');
eq(vcs.map(m => m.id).join(','), 'extwall_front_rake,extwall_side_rake,extwall_single_door,extwall_standard,extwall_window', 'vcs12 palette ids');
eq(vcs.find(m => m.id === 'extwall_standard').depth_mm, 6 * IN_TO_MM, 'vcs12 standard depth');
eq(vcs.find(m => m.id === 'extwall_window').type, 'window', 'vcs12 window type');

// OBI greenhouse palette: the six wall entries; the roof entry is baked but not placeable.
const obi = manifestPaletteModules('obi_greenhouse');
eq(obi.length, 6, 'obi palette module count');
eq(obi.map(m => m.id).join(','), 'chicken_door_wall_48,glazed_door_frame_48,glazed_vent_wall_48,glazed_wall_39,glazed_wall_48,plywood_wall_48', 'obi palette ids');
eq(obi.some(m => m.id.includes('roof')), false, 'roof entry not in palette');
const g48 = obi.find(m => m.id === 'glazed_wall_48');
eq(g48.width_mm, 48 * IN_TO_MM, 'glazed 48 width');
eq(g48.height_mm, 96 * IN_TO_MM, 'glazed 48 height');
eq(g48.depth_mm, 6.5 * IN_TO_MM, 'glazed 48 depth');
eq(g48.system, 'obi_greenhouse', 'glazed 48 system');
eq(obi.find(m => m.id === 'glazed_wall_39').width_mm, 39 * IN_TO_MM, 'glazed 39 width');
for (const m of obi) {
  for (const dir of ['north', 'south', 'east', 'west']) {
    const path = `web/${m.brep_base}__${dir}.brp`;
    if (existsSync(path)) ok(`${path} exists`); else fail(`${path} missing`);
  }
  if (existsSync(`web/${m.thumb}`)) ok(`${m.thumb} exists`); else fail(`web/${m.thumb} missing`);
}
for (const dir of ['north', 'south', 'east', 'west']) {
  const path = `web/assets/lib/obi_greenhouse/glazed_roof_vent_4x16__${dir}.brp`;
  if (existsSync(path)) ok(`${path} exists`); else fail(`${path} missing`);
}

// Every baked manifest passes the loader's validation, as the browser loads them.
globalThis.fetch = async url => {
  const path = `web/${url}`;
  if (!existsSync(path)) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => readJson(path) };
};
try {
  await loadSystemManifests('data/systems');
  ok('loadSystemManifests validates seh, vcs12 and obi_greenhouse');
} catch (e) {
  fail(`loadSystemManifests: ${e.message}`);
}
eq(manifestPaletteModules('obi_greenhouse').length, 6, 'obi palette module count after load');
eq(manifestPaletteModules('vcs12').length, 5, 'vcs12 palette module count after load');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
