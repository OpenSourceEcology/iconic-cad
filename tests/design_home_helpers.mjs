/**
 * Unit tests for the Design Eco Home helpers:
 *   - shells.js (rectangular starter shell generator)
 *   - spatial.js (footprintDimensions, enclosedStats, openEndpoints, detectRooms, silhouetteKey)
 *   - autosave.js (saveDraft / readDraft / clearDraft)
 *
 * Run from repo root: node tests/design_home_helpers.mjs
 */
import assert from 'node:assert/strict';
import { generateRectShell } from '../web/js/shells.js';
import { computeRegion } from '../web/js/region.js';
import {
  footprintDimensions, enclosedStats, openEndpoints,
  detectRooms, findRoomAt, roomNameKey, silhouetteKey, fmtFtIn,
} from '../web/js/spatial.js';
import { saveDraft, readDraft, clearDraft } from '../web/js/autosave.js';
import { serializeDoc } from '../web/js/serialize.js';
import { applyLoadedData } from '../web/js/load.js';
import { doc } from '../web/js/state.js';
import { ALL_MODULES } from '../web/js/constants.js';
import { placedWallEntity } from '../web/js/placement.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  if (process.env.VERBOSE) console.log(`  ok ${name}`);
}

test('generateRectShell creates an enclosed 16x24 shell with door and windows', () => {
  const shell = generateRectShell({ widthFt: 24, depthFt: 16, withOpenings: true });
  // 6 north + 6 south + 4 west + 4 east = 20 panels
  assert.equal(shell.length, 20);
  const region = computeRegion(shell);
  assert.equal(region.isEnclosed, true, 'starter shell must be enclosed');
  const open = openEndpoints(shell, 'L1');
  assert.equal(open.length, 0, 'enclosed shell must have 0 open endpoints');
  assert.ok(shell.some(e => e.mod.aperture?.type === 'door'), 'should include a front door');
  assert.ok(shell.some(e => e.mod.aperture?.type === 'window'), 'should include windows');

  const fp = footprintDimensions(shell, 'L1');
  assert.ok(Math.abs(fp.width_ft - 24) < 0.05, `expected ~24 ft width, got ${fp.width_ft}`);
  assert.ok(fp.depth_ft > 16 && fp.depth_ft < 17.5, `expected ~17 ft outer depth, got ${fp.depth_ft}`);

  const stats = enclosedStats(region);
  assert.ok(stats.sqFt > 350 && stats.sqFt < 430, `expected ~384 sq ft, got ${stats.sqFt}`);

  const rooms = detectRooms(shell, 'L1');
  assert.equal(rooms.length, 1, 'open rectangular shell has 1 room');
  const hit = findRoomAt(shell, 'L1', rooms[0].cx_mm, rooms[0].cy_mm);
  assert.ok(hit && hit.id === rooms[0].id, 'findRoomAt finds room at its centroid');
  const rkey = roomNameKey('L1', hit);
  assert.ok(rkey.startsWith('L1:'), 'roomNameKey includes level prefix');
});

test('roomNames round-trips through serializeDoc and applyLoadedData', () => {
  const shell = generateRectShell({ widthFt: 12, depthFt: 12, withOpenings: false });
  const src = {
    version: 2,
    units: 'mm',
    levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
    layers: [],
    project: {
      name: 'Room Test',
      system: 'seh',
      stories: 1,
      climate: { iecc_zone: 5, frost_mm: 750, snow_psf: 30, wind_mph: 115, seismic_class: 'B' },
      roomNames: { 'L1:6,6': 'Kitchen' },
    },
    entities: shell,
  };
  const saved = serializeDoc(src, false);
  applyLoadedData(saved);
  assert.equal(doc.project.roomNames['L1:6,6'], 'Kitchen');
});

test('openEndpoints detects gap when a wall is removed', () => {
  const shell = generateRectShell({ widthFt: 16, depthFt: 12, withOpenings: false });
  shell.pop(); // remove one east wall
  const region = computeRegion(shell);
  assert.equal(region.isEnclosed, false);
  const open = openEndpoints(shell, 'L1');
  assert.ok(open.length >= 2, `expected at least 2 open endpoints, got ${open.length}`);
});

test('silhouetteKey stays stable on window swap and interior wall addition, changes on L1 exterior removal', () => {
  const shell = generateRectShell({ widthFt: 16, depthFt: 12, withOpenings: false });
  const k0 = silhouetteKey(shell);

  // Swap first plain wall for a same-width window
  const winMod = ALL_MODULES.find(m => m.id === 'window_4x8_2x6_36x48');
  const swapped = shell.map((e, i) => i === 0 ? { ...e, mod: winMod } : e);
  assert.equal(silhouetteKey(swapped), k0, 'same-width aperture swap must preserve L1 silhouette');

  // Add an interior wall
  const iMod = ALL_MODULES.find(m => m.id === 'iwall_4x8_2x4_16oc');
  const withInt = [...shell, placedWallEntity({
    mod: iMod, system: 'seh', dir: 'east', x_mm: 2400, y_mm: 300,
    level: 'L1', layer: 'structural', id: 'iwall_99',
  })];
  assert.equal(silhouetteKey(withInt), k0, 'interior wall must preserve L1 silhouette');

  // Remove an exterior wall -> silhouette changes
  assert.notEqual(silhouetteKey(shell.slice(1)), k0, 'removing L1 exterior wall must change silhouette');
});

test('fmtFtIn formats feet and inches cleanly', () => {
  assert.equal(fmtFtIn(24), '24′');
  assert.equal(fmtFtIn(12.5), '12′-6″');
});

test('autosave saveDraft / readDraft / clearDraft round-trips with localStorage', () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  };
  try {
    clearDraft();
    assert.equal(readDraft(), null);

    const shell = generateRectShell({ widthFt: 12, depthFt: 12, withOpenings: false });
    const fakeDoc = {
      version: 2,
      units: 'mm',
      levels: [{ id: 'L1', name: 'Level 1', z_mm: 0 }],
      layers: [],
      project: { name: 'Test Cabin', system: 'seh', stories: 1, climate: { iecc_zone: 5, frost_mm: 750 } },
      entities: shell,
    };
    assert.equal(saveDraft(fakeDoc), true);
    const loaded = readDraft();
    assert.ok(loaded);
    assert.equal(loaded.name, 'Test Cabin');
    assert.equal(loaded.count, shell.length);

    clearDraft();
    assert.equal(readDraft(), null);
  } finally {
    delete globalThis.localStorage;
  }
});

console.log(`${passed} passed, 0 failed`);
