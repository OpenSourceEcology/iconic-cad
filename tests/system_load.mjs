import { doc } from '../web/js/state.js';
import { applyLoadedData } from '../web/js/load.js';
import { serializeDoc } from '../web/js/serialize.js';
import { acceptCustomEntry, clearCustomLibrary, loadedCustomEntries } from '../web/js/custom_library.js';
import { getSystemManifest } from '../web/js/systems.js';

let passed = 0, failed = 0;
const fail = m => { console.error(`  FAIL ${m}`); failed++; };
const ok = m => { passed++; if (process.env.VERBOSE) console.log(`  ok ${m}`); };
const eq = (got, want, label) => got === want ? ok(`${label} = ${want}`) : fail(`${label} = ${got}, want ${want}`);

applyLoadedData({
  project: { name: 'Round trip', system: 'vcs12', stories: 1 },
  entities: [{ module: 'extwall_standard', system: 'vcs12', direction: 'north', x_mm: 0, y_mm: 0 }],
});
eq(doc.project.system, 'vcs12', 'project.system round trip');
eq(doc.entities[0].system, 'vcs12', 'entity system');
eq(doc.entities[0].mod.id, 'extwall_standard', 'vcs module loaded');

let mixedFailed = false;
try {
  applyLoadedData({
    project: { system: 'vcs12', stories: 1 },
    entities: [{ module: 'wall_4x8_2x6_16oc', system: 'seh', direction: 'north', x_mm: 0, y_mm: 0 }],
  });
} catch (e) {
  mixedFailed = /Mixed construction systems/.test(String(e.message));
}
if (mixedFailed) ok('mixed-system doc fails'); else fail('mixed-system doc did not fail');

applyLoadedData({ entities: [{ module: 'wall_4x8_2x6_16oc', direction: 'north', x_mm: 0, y_mm: 0 }] });
eq(doc.project.system, 'seh', 'legacy project.system default');
eq(doc.entities[0].system, 'seh', 'legacy entity system default');

applyLoadedData({
  project: { name: 'Greenhouse', system: 'obi', stories: 1 },
  entities: [
    { module: 'glazed_wall_48', system: 'obi', direction: 'north', x_mm: 0, y_mm: 0 },
    { module: 'insulated_wall_2x8x6_5', system: 'obi', direction: 'north', x_mm: 1219.2, y_mm: 0 },
  ],
});
eq(doc.project.system, 'obi', 'obi project.system round trip');
eq(doc.entities.length, 2, 'obi entities loaded');
eq(doc.entities[0].mod.id, 'glazed_wall_48', 'obi module loaded');
eq(doc.entities[1].mod.id, 'insulated_wall_2x8x6_5', 'obi insulated wall loaded');
eq(doc.entities[1].mod.system, 'obi', 'obi module system');

// Projects saved before the rename name the system obi_greenhouse; they load as obi.
applyLoadedData({
  project: { name: 'Old greenhouse', system: 'obi_greenhouse', stories: 1 },
  entities: [
    { module: 'glazed_wall_48', system: 'obi_greenhouse', direction: 'north', x_mm: 0, y_mm: 0 },
    { module: 'glazed_vent_wall_48', direction: 'north', x_mm: 1219.2, y_mm: 0 },
  ],
});
eq(doc.project.system, 'obi', 'legacy obi_greenhouse project loads as obi');
eq(doc.entities.length, 2, 'legacy obi entities loaded');
eq(doc.entities[0].system, 'obi', 'legacy obi entity system');
eq(doc.entities[0].mod.system, 'obi', 'legacy obi module system');
eq(doc.entities[1].mod.id, 'glazed_vent_wall_48', 'legacy obi entity without a system');
const saved = serializeDoc(doc);
eq(saved.project.system, 'obi', 'legacy obi project saves as obi');
eq(saved.entities.every(e => e.system === 'obi'), true, 'legacy obi entities save as obi');

// A custom entry saved for obi_greenhouse is accepted into the obi library.
clearCustomLibrary();
const legacyEntry = acceptCustomEntry({ id: 'old_obi_assembly', interface: { system: 'obi_greenhouse', role: 'assembly' }, schema: { walls: [] } }, getSystemManifest('obi'));
eq(legacyEntry.interface.system, 'obi', 'legacy obi custom entry system');
eq(loadedCustomEntries('obi').map(e => e.id).join(','), 'old_obi_assembly', 'legacy obi custom entry listed under obi');
clearCustomLibrary();

let obiMixedFailed = false;
try {
  applyLoadedData({
    project: { system: 'obi', stories: 1 },
    entities: [{ module: 'extwall_standard', system: 'vcs12', direction: 'north', x_mm: 0, y_mm: 0 }],
  });
} catch (e) {
  obiMixedFailed = /Mixed construction systems/.test(String(e.message));
}
if (obiMixedFailed) ok('obi/vcs12 mixed-system doc fails'); else fail('obi/vcs12 mixed-system doc did not fail');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
