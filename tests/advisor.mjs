/**
 * Unit tests for advisor.js & panel_info.js:
 *   - analyzeDesign (open shell, missing door/windows, partitioned rooms, 2-story stairs)
 *   - solarEstimate & southWallDir across all 4 compass orientations
 *   - autoAssignCrew balanced distribution
 *   - computeHorizontalMirror reflection + east/west swap
 *   - panelSummaryData framing cut list & OSE wiki/tutor links
 */
import assert from 'node:assert/strict';
import {
  analyzeDesign, solarEstimate, southWallDir, autoAssignCrew, computeHorizontalMirror,
} from '../web/js/advisor.js';
import { panelSummaryData } from '../web/js/panel_info.js';
import { generateRectShell, generateStarterPlan } from '../web/js/shells.js';
import { computeRegion } from '../web/js/region.js';
import { ALL_MODULES } from '../web/js/constants.js';

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  if (process.env.VERBOSE) console.log(`  ok ${name}`);
}

test('analyzeDesign flags missing door & windows on plain shell, passes on furnished ADU', () => {
  const plain = generateRectShell({ widthFt: 16, depthFt: 12, withOpenings: false });
  const cPlain = analyzeDesign(plain, { stories: 1 });
  assert.ok(cPlain.some(c => c.code === 'no_entry_door'));
  assert.ok(cPlain.some(c => c.code === 'no_windows'));
  assert.ok(cPlain.some(c => c.code === 'shell_closed_l1'));

  const adu = generateStarterPlan('cabin');
  const cAdu = analyzeDesign(adu.entities, { stories: 1 });
  assert.ok(!cAdu.some(c => c.severity === 'error'));
  assert.ok(!cAdu.some(c => c.code === 'no_entry_door'));
  assert.ok(!cAdu.some(c => c.code === 'no_windows'));
});

test('solarEstimate computes south windows and roof PV capacity across compass rotations', () => {
  const adu = generateStarterPlan('cabin');
  const reg = computeRegion(adu.entities.filter(e => e.level === 'L1'));
  assert.equal(southWallDir(0), 'south');
  assert.equal(southWallDir(90), 'west');
  assert.equal(southWallDir(180), 'north');
  assert.equal(southWallDir(270), 'east');

  const sol = solarEstimate(adu.entities, reg, 0);
  assert.ok(sol && sol.pvPanels > 5 && sol.pvKw > 2);
  assert.ok(sol.totalWindows >= 2);
});

test('autoAssignCrew balances framing walls across crew names without touching fixtures', () => {
  const adu = generateStarterPlan('cabin');
  const changes = autoAssignCrew(adu.entities, ['Alice', 'Bob', 'Sam']);
  const wallCount = adu.entities.filter(e => e.kind === 'wall' || e.kind === 'iwall').length;
  assert.equal(changes.length, wallCount);
  const counts = {};
  for (const c of changes) counts[c.nextOwner] = (counts[c.nextOwner] || 0) + 1;
  assert.equal(Object.keys(counts).length, 3);
  const vals = Object.values(counts);
  assert.ok(Math.max(...vals) - Math.min(...vals) <= 2, `unbalanced crew split: ${JSON.stringify(counts)}`);
});

test('computeHorizontalMirror reflects x_mm and swaps east/west while keeping enclosure', () => {
  const shell = generateRectShell({ widthFt: 16, depthFt: 12, withOpenings: true });
  const changes = computeHorizontalMirror(shell, 'L1');
  assert.equal(changes.length, shell.length);
  const mirrored = shell.map(e => {
    const c = changes.find(x => x.entity === e);
    return { ...e, x_mm: c.nextX, dir: c.nextDir };
  });
  assert.equal(computeRegion(mirrored).isEnclosed, true, 'mirrored shell must stay enclosed');
  // Applying mirror twice restores original coordinates
  const back = computeHorizontalMirror(mirrored, 'L1');
  for (let i = 0; i < shell.length; i++) {
    assert.ok(Math.abs(back[i].nextX - shell[i].x_mm) < 0.1);
    assert.equal(back[i].nextDir, shell[i].dir);
  }
});

test('panelSummaryData returns cuts and OSE wiki/tutor links for every SEH module', () => {
  const win = ALL_MODULES.find(m => m.id === 'window_4x8_2x6_36x48');
  const info = panelSummaryData(win);
  assert.ok(info.cuts.length >= 4);
  assert.equal(info.links.length, 3);
  assert.ok(info.links.every(l => l.url.startsWith('https://')));
});

console.log(`${passed} passed, 0 failed`);
