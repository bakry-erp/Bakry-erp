import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('HF66 monthly print preview selects a single page and renders only that page rows', () => {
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

test('HF66 print surfaces use white A4 paper across all application themes', () => {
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

test('HF66 entry point and offline manifest load the isolated print stylesheet', () => {
  const html = read('index.html');
  const manifest = JSON.parse(read('release.json'));
  assert.ok(html.includes('css/hf65-print-refinement.css?v=9.4.23-r67-hf67'));
  assert.ok(manifest.assets.resources.some(row =>
    row.url === './css/hf65-print-refinement.css?v=9.4.23-r67-hf67' && row.required === true
  ));
  assert.equal(manifest.assets.resourceCount, manifest.assets.resources.length);
});

test('HF66 release, invoice, cache, worker and Windows installer identities are aligned', () => {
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
  const historicalPublishWorkflow = read('.github/workflows/publish-v9.4.22-r6.6-hf66-direct.yml');
  const publishWorkflow = read('.github/workflows/publish-v9.4.23-r6.7-hf67-direct.yml');

  assert.equal(release.version, '9.4.23');
  assert.equal(release.displayVersion, 'V9.4.23');
  assert.equal(release.invoiceVersion, 'V9.4.23');
  assert.equal(release.release, 'R6.7');
  assert.equal(release.hotfixRevision, 67);
  assert.equal(release.workerBuild, '9.4.23-r67');
  assert.equal(release.sqliteRuntimeCache, 'bakry-sqlite-runtime-3.55.0-r67');
  assert.equal(release.cacheName, 'bakry-erp-local-v9423-r67-hf67');
  assert.equal(release.schemaVersion, 8);
  assert.equal(release.workerProtocol, 13);
  assert.equal(release.assets.resourceSetVersion, '9.4.23-r67-hf67');
  assert.equal(release.desktopInstallers.windows10_x64.assetName, 'BakryERP-Setup-x64-V9.4.23-R6.7.exe');
  assert.equal(release.desktopInstallers.windows7_x64.assetName, 'BakryERP-Setup-Windows7-x64-V9.4.23-R6.7.exe');
  assert.equal(release.desktopInstallers.windows7_x86.assetName, 'BakryERP-Setup-Windows7-x86-V9.4.23-R6.7.exe');
  assert.equal(release.assets.resourceCount, release.assets.resources.length);
  assert.ok(app.includes("RELEASE_VERSION = 'V9.4.23'"));
  assert.ok(app.includes("build: 'R6.7', hotfixRevision: 67"));
  assert.ok(index.includes('meta name="bakry-app-version" content="9.4.23"'));
  assert.ok(sw.includes("MIGRATION_RELEASE = 'V9.4.23'"));
  assert.ok(worker.includes("WORKER_BUILD_VERSION = '9.4.23-r67'"));
  assert.ok(worker.includes("CACHE_NAME = 'bakry-sqlite-runtime-3.55.0-r67'"));
  assert.ok(bridge.includes("VERSION = '9.4.23-r67'"));
  assert.ok(bridge.includes('-hf67'));
  assert.ok(desktopBridge.includes('9.4.23-r67-native'));
  assert.ok(nativeSqlite.includes('9.4.23-r67-native'));
  assert.ok(installer.includes('AppVersion "9.4.23.67"'));
  for (const workflow of [modernWorkflow, legacyWorkflow]) {
    assert.ok(workflow.includes('V9.4.23-R6.7'));
    assert.ok(workflow.includes('V9.4.23-R6.7-HF67'));
  }
  assert.ok(historicalPublishWorkflow.includes('[publish-hf66]'));
  assert.ok(historicalPublishWorkflow.includes('V9.4.22-R6.6-HF66'));
  assert.ok(historicalPublishWorkflow.includes('assert manifest.get("hotfixRevision") == 66'));
  assert.ok(historicalPublishWorkflow.includes('bakry-erp-local-v9422-r66-hf66'));
  assert.ok(historicalPublishWorkflow.includes('hotfixRevision: 66'));
  assert.ok(publishWorkflow.includes('[publish-hf67]'));
  assert.ok(publishWorkflow.includes('V9.4.23-R6.7-HF67'));
  assert.ok(publishWorkflow.includes('assert manifest.get("hotfixRevision") == 67'));
  assert.ok(publishWorkflow.includes('bakry-erp-local-v9423-r67-hf67'));
  assert.ok(publishWorkflow.includes('hotfixRevision: 67'));
});
