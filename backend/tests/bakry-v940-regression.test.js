import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const app = read('js/app.js');
const settings = read('js/modules/settings.js');
const db = read('js/db.js');
const cloud = read('js/cloud-sync.js');
const css = read('css/bakry-v940-ui.css');
const sw = read('sw.js');

test('old sample branches are filtered and retired without deleting history', () => {
  assert.match(app, /function isLegacyDefaultBranch/);
  assert.match(app, /filter\(value => value && !isLegacyDefaultBranch\(value\)\)/);
  assert.match(settings, /row\.active !== false && !isLegacyDefaultBranch\(row\.name\)/);
  assert.match(settings, /await MotoDB\.update\('branches', \{ \.\.\.row, active: false \}\)/);
  assert.match(settings, /ستظل الفواتير والسجلات التاريخية المرتبطة به محفوظة/);
});

test('branch manager provides guarded add, rename and soft-delete actions', () => {
  assert.match(html, /id="settings-add-branch-button"/);
  assert.match(html, /id="settings-branches-empty"/);
  assert.match(settings, /addBranch: async function/);
  assert.match(settings, /saveBranchRename: async function/);
  assert.match(settings, /deleteBranch: async function/);
  assert.match(settings, /saveBranches: async function/);
  assert.match(settings, /currentRole !== 'admin'/);
  assert.match(settings, /const wasCurrentLocalBranch = localStorage\.getItem\('motomax_local_branch'\) === oldName/);
});

test('showroom title is sourced from saved branding and refreshed immediately', () => {
  assert.match(settings, /const name = String\(BRANDING\.name/);
  assert.doesNotMatch(settings, /const name = 'معرض البكري'/);
  assert.match(settings, /this\.applyBrandingToUI\(\);/);
  assert.match(html, /window\.App\?\.Settings\?\.applyBrandingToUI/);
});

test('large JSON imports use one snapshot and atomic batched IndexedDB writes', () => {
  assert.match(settings, /MotoDB\.getSnapshot\(importOrder\)/);
  assert.match(settings, /const chunkSize = 240/);
  assert.match(settings, /await MotoDB\.addBatch\(store, chunk\)/);
  assert.match(settings, /تم فحص/);
  assert.match(settings, /دون مسح أو استبدال أي بيانات حالية/);
  assert.match(db, /async addBatch\(name,items\)/);
  assert.match(db, /this\.db\.transaction\(storeNames,'readwrite'\)/);
  assert.match(cloud, /async prepareBatchEnqueue\(store,rows\)/);
  assert.match(cloud, /const byRecord=new Map\(\)/);
  assert.match(cloud, /bulkImportInProgress/);
  assert.match(settings, /CloudSync\.bulkImportInProgress = true/);
  assert.match(settings, /CloudSync\.bulkImportInProgress = false/);
  assert.match(db, /outbox\.put\(operation\)/);
});

test('import preflight reports absent customers and invoices instead of inventing them', () => {
  assert.match(settings, /if \(!customerSource\.length\) missingSections\.push\('العملاء \(0\)'\)/);
  assert.match(settings, /if \(!salesSource\.length\) missingSections\.push\('فواتير البيع \(0\)'\)/);
  assert.match(settings, /orphanNotes/);
  assert.match(settings, /العملاء والفواتير غير موجودين داخل ملف النسخة المرفوع/);
});

test('light-theme cards, unified search and desktop-only centering are scoped', () => {
  assert.match(html, /css\/bakry-v940-ui\.css\?v=9\.4\.0/);
  assert.match(css, /html\[data-theme="light"\] \.header-search input/);
  assert.match(css, /background: transparent !important/);
  assert.match(css, /@media \(min-width: 801px\)/);
  assert.match(css, /@media \(max-width: 800px\)/);
  assert.match(css, /#smart-alerts-container \.smart-alert-chip/);
});

test('Service Worker advances cache and precaches the new UI stylesheet', () => {
  assert.match(sw, /bakry-erp-local-v39/);
  assert.match(sw, /\.\/css\/bakry-v940-ui\.css\?v=9\.4\.0/);
  assert.match(sw, /js\/modules\/settings\.js\?v=9\.4\.0/);
});
