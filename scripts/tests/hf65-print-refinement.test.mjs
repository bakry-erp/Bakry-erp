import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('HF65 monthly print preview selects a single page and renders only that page rows', () => {
  const reports = read('js/modules/reports.js');
  const start = reports.indexOf('        printMonthlyDues() {');
  const end = reports.indexOf('        calculateCollectorReport', start);
  assert.ok(start >= 0 && end > start, 'monthly print renderer exists');
  const method = reports.slice(start, end);
  assert.match(method, /const pageSize = Math\.max\(1, Number\(this\.monthlyDuesPageSize\) \|\| 10\)/);
  assert.match(method, /const totalPages = Math\.max\(1, Math\.ceil\(rows\.length \/ pageSize\)\)/);
  assert.match(method, /data-page-select/);
  assert.match(method, /pageSelect\.addEventListener\('change'/);
  assert.match(method, /const pageRows = rows\.slice\(firstIndex, firstIndex \+ pageSize\)/);
  assert.match(method, /pageRows\.map\(row =>/);
  assert.match(method, /طباعة الصفحة المحددة/);
  assert.match(method, /selectedPage \+ ' من ' \+ totalPages/);
  assert.doesNotMatch(method, /rows\.map\(row => '<tr>'/);
});

test('HF65 print surfaces use white A4 paper across all application themes', () => {
  const css = read('css/hf65-print-refinement.css');
  assert.match(css, /@page bakryA4CleanLandscape\s*\{\s*size:\s*A4 landscape;\s*margin:\s*0;/);
  assert.match(css, /@page bakryA4CleanPortrait\s*\{\s*size:\s*A4 portrait;\s*margin:\s*0;/);
  assert.match(css, /body\.bakry-a4-print-isolated > \.bakry-a4-print-root\.is-landscape/);
  assert.match(css, /background: #fff !important/);
  assert.match(css, /color-scheme: light !important/);
  assert.match(css, /display: table-header-group !important/);
  assert.match(css, /break-inside: avoid !important/);
  assert.match(css, /\.hf9-customer-statement/);
  assert.match(css, /\.bakry-monthly-dues-preview-paper/);
  assert.match(css, /body\.bakry-printing-monthly-dues/);
  assert.match(css, /body\.bakry-a4-print-isolated\s*\{[\s\S]*?display:\s*block\s*!important/);
  assert.match(css, /flex:\s*none\s*!important/);
  assert.match(css, /bakry-monthly-dues-print-table-wrap tbody tr[\s\S]*?background:\s*#fff\s*!important/);
  assert.match(css, /bakry-monthly-dues-print-table-wrap tbody tr:nth-child\(even\) td[\s\S]*?background:\s*#f7f9fc\s*!important/);
  assert.match(css, /body\.bakry-a4-print-isolated\s*\{[\s\S]*?display:\s*block\s*!important/);
  assert.match(css, /flex:\s*none\s*!important/);
});

test('HF65 entry point and offline manifest load the isolated print stylesheet', () => {
  const html = read('index.html');
  const manifest = JSON.parse(read('release.json'));
  assert.match(html, /css\/hf64-print-refinement\.css\?v=9\.4\.20-r64-hf64-p1/);
  assert.ok(manifest.assets.resources.some(row =>
    row.url === './css/hf65-print-refinement.css?v=9.4.21-r65-hf65-p1' && row.required === true
  ));
  assert.equal(manifest.assets.resourceCount, manifest.assets.resources.length);
});

test('HF65 release, invoice, cache, worker and Windows installer identities are aligned', () => {
  const release = JSON.parse(read('release.json'));
  const app = read('js/core/app-release.js');
  const index = read('index.html');
  const sw = read('sw.js');
  const worker = read('js/data/sqlite-db.dedicated-worker.js');
  const bridge = read('js/data/sqlite-runtime-bridge.js');
  const desktopBridge = read('js/data/sqlite-desktop-runtime-bridge.js');
  const nativeSqlite = read('desktop/backend/native_sqlite.py');
  const installer = read('setup/BakryERP.iss');
  const modernWorkflow = read('.github/workflows/build-windows-exe.yml');
  const legacyWorkflow = read('.github/workflows/build-windows7-exe.yml');
  const publishWorkflow = read('.github/workflows/publish-v9.4.21-r6.5-hf65-direct.yml');

  assert.equal(release.version, '9.4.21');
  assert.equal(release.displayVersion, 'V9.4.21');
  assert.equal(release.invoiceVersion, 'V9.4.21');
  assert.equal(release.release, 'R6.5');
  assert.equal(release.hotfixRevision, 65);
  assert.equal(release.workerBuild, '9.4.21-r65');
  assert.equal(release.sqliteRuntimeCache, 'bakry-sqlite-runtime-3.55.0-r65');
  assert.equal(release.cacheName, 'bakry-erp-local-v9421-r65-hf65');
  assert.equal(release.schemaVersion, 8);
  assert.equal(release.workerProtocol, 13);
  assert.equal(release.assets.resourceSetVersion, '9.4.21-r65-hf65');
  assert.equal(release.desktopInstallers.windows10_x64.assetName, 'BakryERP-Setup-x64-V9.4.21-R6.5.exe');
  assert.equal(release.desktopInstallers.windows7_x64.assetName, 'BakryERP-Setup-Windows7-x64-V9.4.21-R6.5.exe');
  assert.equal(release.desktopInstallers.windows7_x86.assetName, 'BakryERP-Setup-Windows7-x86-V9.4.21-R6.5.exe');
  assert.equal(release.assets.resourceCount, release.assets.resources.length);
  assert.match(app, /RELEASE_VERSION = 'V9\\.4\\.21'/);
  assert.match(app, /build: 'R6\\.5', hotfixRevision: 65/);
  assert.match(index, /meta name="bakry-app-version" content="9\\.4\\.21"/);
  assert.match(sw, /MIGRATION_RELEASE = 'V9\\.4\\.21'/);
  assert.match(worker, /WORKER_BUILD_VERSION = '9\\.4\\.21-r65'/);
  assert.match(worker, /CACHE_NAME = 'bakry-sqlite-runtime-3\\.55\\.0-r65'/);
  assert.match(bridge, /VERSION = '9\\.4\\.21-r65'/);
  assert.match(bridge, /-hf65/);
  assert.match(desktopBridge, /9\\.4\\.21-r65-native/);
  assert.match(nativeSqlite, /9\\.4\\.21-r65-native/);
  assert.match(installer, /AppVersion "9\\.4\\.21\\.65"/);
  for (const workflow of [modernWorkflow, legacyWorkflow]) {
    assert.match(workflow, /V9\\.4\\.21-R6\\.5/);
    assert.match(workflow, /V9\\.4\\.21-R6\\.5-HF65/);
  }
  assert.match(publishWorkflow, /\\[publish-hf65\\]/);
  assert.match(publishWorkflow, /V9\\.4\\.21-R6\\.5-HF65/);
});
