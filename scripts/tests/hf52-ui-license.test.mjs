import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFile(resolve(root, path), 'utf8');
const sha256 = value => createHash('sha256').update(String(value).replace(/\r\n?/g, '\n'), 'utf8').digest('hex');

test('client copies one combined device request code and keeps legacy activations readable', async () => {
  const [html, license] = await Promise.all([
    read('index.html'),
    read('js/modules/local-license.js')
  ]);
  assert.match(html, /id="local-license-device-code"/);
  assert.match(html, /App\.LocalLicense\.copyDeviceCode\(\)/);
  assert.doesNotMatch(html, /App\.LocalLicense\.copyInstallationId\(\)|App\.LocalLicense\.copyDeviceFingerprint\(\)/);
  assert.doesNotMatch(html, /id="local-license-installation-id"|id="local-license-device-fingerprint"/);
  assert.match(license, /BKRYREQ1\./);
  assert.match(license, /deviceFingerprint:\s*fingerprint/);
  assert.match(license, /installationId:\s*getInstallationId\(\)/);
  assert.match(license, /if\s*\(payload\.deviceFingerprint\)/);
  assert.match(license, /payload\.installationId\s*!==\s*installationId/);
});

test('both trial notices use the requested message and full-version action', async () => {
  const html = await read('index.html');
  const message = 'نسخة تجريبية محدودة للتقييم والدعاية لتفعيل النسخة الكاملة بدون قيود يرجى التواصل مع Hossam Hamaki';
  assert.equal(html.split(message).length - 1, 2);
  assert.match(html, /id="trial-mode-login-banner"[\s\S]*?تفعيل النسخة الكاملة/);
  assert.match(html, /id="trial-mode-banner"[\s\S]*?تفعيل النسخة الكاملة/);
  assert.match(html, /html\[data-theme="light"\]/);
  assert.match(html, /html\[data-theme="dark"\]/);
  assert.match(html, /html\[data-theme="bluegold"\]/);
});

test('open-page tabs and internal route trail support all three themes', async () => {
  const [desktopCss, routeCss, navigation] = await Promise.all([
    read('css/desktop-experience.css'),
    read('css/style.css'),
    read('js/core/app-navigation.js')
  ]);
  for (const theme of ['light', 'dark', 'bluegold']) {
    assert.ok(desktopCss.includes('html[data-theme="' + theme + '"] .desktop-tabbar'));
    assert.ok(desktopCss.includes('html[data-theme="' + theme + '"] .desktop-tab'));
    assert.ok(routeCss.includes('html[data-theme="' + theme + '"] .bakry-breadcrumbs'));
  }
  assert.match(navigation, /bakry_breadcrumb_trail/);
  assert.match(navigation, /breadcrumb-route/);
  assert.match(navigation, /document\.title\s*=\s*activeTitle/);
  assert.match(routeCss, /\.breadcrumb-current/);
  assert.match(routeCss, /\.page-title-row/);
});

test('monthly dues printing uses an in-app preview and never opens a blank tab', async () => {
  const [reports, printCss] = await Promise.all([
    read('js/modules/reports.js'),
    read('css/bakry-scanner-and-print.css')
  ]);
  const start = reports.indexOf('printMonthlyDues() {');
  const end = reports.indexOf('calculateCollectorReport:', start);
  assert.ok(start >= 0 && end > start);
  const fn = reports.slice(start, end);
  assert.match(fn, /bakry-monthly-dues-print-root/);
  assert.match(fn, /data-action="print"/);
  assert.match(fn, /window\.print\(\)/);
  assert.doesNotMatch(fn, /window\.open\s*\(/);
  assert.match(printCss, /body\.bakry-printing-monthly-dues/);
  assert.match(printCss, /bakry-monthly-dues-preview-paper/);
});

test('HF55 manifest pins changed offline resources and preserves SQLite/runtime contracts', async () => {
  const manifest = JSON.parse(await read('release.json'));
  console.log('[HF63 manifest index entry]', JSON.stringify(manifest.assets.resources.filter(item => item.url.split('?')[0] === './index.html')));
  assert.equal(manifest.version, '9.4.23');
  assert.equal(manifest.release, 'R6.7');
  assert.equal(manifest.hotfixRevision, 67);
  assert.equal(manifest.cacheName, 'bakry-erp-local-v9423-r67-hf67');
  assert.equal(manifest.assets.resourceSetVersion, '9.4.23-r67-hf67');
  assert.equal(manifest.assets.resourceCount, manifest.assets.resources.length);
  assert.equal(manifest.schemaVersion, 8);
  assert.equal(manifest.workerProtocol, 13);

  const changed = [
    'index.html',
    'desktop-tabs.html',
    'css/style.css',
    'css/local-licensing.css',
    'css/desktop-experience.css',
    'js/modules/local-license.js',
    'js/core/app-navigation.js',
    'js/modules/reports.js',
    'js/core/app-release.js',
    'js/modules/bakry-ai.js',
    'js/modules/six-month-audit.js',
    'css/hf31-credit-ai.css',
    'css/bakry-scanner-and-print.css',
    'css/hf31-layout-alignment.css',
    'css/bakry-hf38-page-repair.css',
    'js/core/branch-identity.js',
    'js/modules/sales.js',
    'js/modules/hf9-features.js',
    'js/core/app-data.js',
    'js/modules/guarantors.js',
    'js/modules/defaults.js',
    'js/modules/fully-paid-customers.js',
    'js/platform/desktop-native-bridge.js',
    'css/hf66-unified-print.css',
    'css/hf61-purchase-monthly-ui.css',
    'css/hf9-customer-statement.css',
    'css/document-export.css',
    'js/excel-export-worker.js',
    'js/modules/settings.js',
    'js/modules/fully-paid-customers.js',
    'js/modules/inventory-audit-pdf.js',
    'js/modules/inventory-audit.js',
    'js/data/sqlite-runtime-bridge.js',
    'js/data/sqlite-desktop-runtime-bridge.js',
    'js/data/sqlite-db.dedicated-worker.js',
    'js/platform/release-updater.js',
    'js/platform/service-worker-registration.js',
    'js/platform/document-export.js',
    'manifest.webmanifest'
  ];
  const actualHashes = await Promise.all(changed.map(async path => ({path, hash: sha256(await read(path))})));
  for (const item of actualHashes) console.log('[HF61 resource digest]', item.path, item.hash);
  for (const {path, hash: expected} of actualHashes) {
    const entries = manifest.assets.resources.filter(item => item.url.split('?')[0] === './' + path);
    assert.ok(entries.length > 0, 'resource is missing from release manifest: ' + path);
    for (const entry of entries) assert.equal(entry.sha256, expected, 'stale resource digest: ' + entry.url);
  }
});

test('Bakry AI overdue boundary uses the device local calendar date, not UTC', async () => {
  const ai = await read('js/modules/bakry-ai.js');
  assert.match(ai, /function localDateKey\(date = new Date\(\)\)/);
  assert.match(ai, /const today = localDateKey\(\);/);
  assert.match(ai, /function localDateKey\(date = new Date\(\)\)[\s\S]{0,240}getFullYear\(\)/);
  assert.match(ai, /const today = localDateKey\(\);/);
});

test('HF57 applies right-edge numeric entry alignment globally, including dialogs', async () => {
  const css = await read('css/hf31-layout-alignment.css');
  const start = css.lastIndexOf('HF57: program-wide numeric entry alignment.');
  assert.ok(start >= 0, 'HF57 global numeric alignment rule is missing');
  const rule = css.slice(start);
  assert.match(rule, /body input:is\(/);
  assert.match(rule, /\[type="number"\]/);
  assert.match(rule, /\[type="tel"\]/);
  assert.match(rule, /\[inputmode="numeric"\]/);
  assert.match(rule, /\[id\*="phone" i\]/);
  assert.match(rule, /\[id\*="amount" i\]/);
  assert.match(rule, /direction:\s*ltr\s*!important/);
  assert.match(rule, /text-align:\s*right\s*!important/);
  assert.match(rule, /unicode-bidi:\s*isolate/);
  assert.doesNotMatch(rule, /\.main-content \.page input/);
});
