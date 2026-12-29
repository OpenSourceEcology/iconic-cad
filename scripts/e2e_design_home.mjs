/**
 * Playwright E2E smoke test for the "Design Eco Home" flow:
 *   Home -> Project Setup (starter shell) -> Enclosed shell + BOM sq ft ->
 *   Project Settings edit -> Foundation (Imperial units) -> 3D Preview ->
 *   Reload + Resume Last Design (autosave recovery).
 *
 * Usage:
 *   NODE_PATH=/path/to/node_modules node scripts/e2e_design_home.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const WEB_DIR = path.resolve(import.meta.dirname, '..', 'web');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.brp': 'text/plain',
};

function startServer() {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      const urlPath = (req.url || '/').split('?')[0];
      const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
      const full = path.join(WEB_DIR, rel);
      if (!full.startsWith(WEB_DIR) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      const ext = path.extname(full);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

const { srv, port } = await startServer();
const browser = await chromium.launch({ headless: true });
const errors = [];

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', err => errors.push(`pageerror: ${err.message}`));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });

  // 1. Start DESIGN ECO HOME -> pick 16x24 Cabin starter shell -> GO
  await page.click('#btn-home-design');
  await page.waitForSelector('#options-modal.open');
  await page.fill('#opt-name', 'E2E Cabin');
  await page.selectOption('#opt-preset', 'cabin');
  await page.click('#opt-go');

  // 2. Verify enclosed shell, BOM living area, and NEXT TRADE enabled
  await page.waitForSelector('#btn-next-trade.ready');
  const bomText = await page.textContent('#bom-content');
  assert.ok(bomText.includes('sq ft'), `Expected sq ft in BOM, got: ${bomText}`);
  assert.ok(bomText.includes('Footprint'), `Expected Footprint in BOM, got: ${bomText}`);

  // 3. Reopen Project Settings, rename project, save
  await page.click('#btn-project-settings');
  await page.waitForSelector('#options-modal.open');
  await page.fill('#opt-name', 'E2E Cabin Renamed');
  await page.click('#opt-go');

  // 4. Advance to FOUNDATION, verify Imperial default (in), generate foundation
  await page.click('#btn-next-trade');
  await page.waitForSelector('#foundation-modal.open');
  const slabVal = parseFloat(await page.inputValue('#fnd-slab'));
  assert.ok(Math.abs(slabVal - 4) < 0.2, `Expected ~4 in slab default, got ${slabVal}`);
  await page.click('#fnd-go');

  // 5. Advance to 3D PREVIEW and toggle conceptual roof
  await page.waitForSelector('#btn-next-trade.ready');
  await page.click('#btn-next-trade');
  await page.waitForSelector('#view3d-layer-controls', { state: 'visible' });
  await page.check('#v3d-show-roof');

  // 6. Reload page and verify RESUME LAST DESIGN restores the autosaved project
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#btn-home-resume', { state: 'visible' });
  const resumeText = await page.textContent('#btn-home-resume');
  assert.ok(resumeText.includes('E2E Cabin Renamed'), `Expected renamed project on Resume button, got: ${resumeText}`);
  await page.click('#btn-home-resume');
  await page.waitForSelector('#home-view', { state: 'hidden' });

  // Filter out benign Google Fonts network errors if offline
  const realErrors = errors.filter(e => !e.includes('fonts.googleapis.com') && !e.includes('ERR_NAME_NOT_RESOLVED'));
  assert.equal(realErrors.length, 0, `Unexpected browser errors:\n${realErrors.join('\n')}`);
  console.log('E2E Design Eco Home smoke test PASSED');
} finally {
  await browser.close();
  srv.close();
}
