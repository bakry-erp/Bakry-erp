import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('HF66 installs the unified white print stylesheet after all theme and report styles', () => {
  const html = read('index.html');
  const css = read('css/hf66-unified-print.css');
  const cssLink = 'css/hf66-unified-print.css?v=9.4.22-r66-hf66';
  assert.ok(html.includes(cssLink), 'unified stylesheet is loaded by the application');
  assert.ok(html.indexOf(cssLink) > html.indexOf('css/hf65-print-refinement.css'), 'unified print rules load after prior report-specific print rules');
  assert.match(css, /@media print/);
  assert.match(css, /background:#fff!important/);
  assert.match(css, /color:#172033!important/);
  assert.match(css, /color-scheme:light!important/);
  assert.match(css, /#receipt-print-modal\.hidden\s*\{\s*display:none!important/);
  assert.match(css, /#receipt-print-modal:not\(\.hidden\)/);
  assert.match(css, /body\.bakry-a4-print-isolated/);
  assert.match(css, /body\.bakry-a4-print-page \.page\.active/);
  assert.match(css, /break-before:auto!important/);
  assert.match(css, /page-break-before:auto!important/);
  assert.match(css, /table-header-group!important/);
  assert.match(css, /border:1px solid #aeb9c7!important/);
  assert.doesNotMatch(css, /html\[data-theme=/, 'print surface does not depend on UI theme selectors');
  assert.doesNotMatch(css, /@page\\s*\\{\\s*size\\s*:\\s*A4/, 'generic print rules must preserve document-specific paper sizes such as A5');
  assert.match(css, /background-color:transparent!important/, 'theme-colored surfaces are neutralized for print');
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'CSS blocks are balanced');
});

test('all supported print surfaces route through the white print layer', () => {
  const manager = read('js/platform/document-export.js');
  const visibility = read('js/platform/print-visibility.js');
  const statement = read('js/modules/hf9-features.js');
  const reports = read('js/modules/reports.js');
  const appUi = read('js/core/app-ui.js');
  assert.match(manager, /root\.dataset\.bakryPrintSurface = 'true'/);
  assert.match(manager, /bakry-print-document/);
  assert.match(manager, /body\.classList\.add\('bakry-a4-print-isolated'\)/);
  assert.match(visibility, /bakry-a4-print-page/);
  assert.match(statement, /printCustomerStatement\(\)[\s\S]*BakryPrintManager\?\.printElement/);
  assert.match(reports, /BakryPrintManager\.printElement\(paper/);
  assert.match(appUi, /printReceiptModal:\s*function\(\)\s*\{\s*window\.print\(\)/);
  assert.match(read('css/hf16-invoice-layout-print.css'), /@media print/);
  assert.match(read('css/hf17-purchase-invoice-contrast-print.css'), /#receipt-print-modal\.purchase-print-active/);
});

test('HF66 release manifest pins the unified print stylesheet and consistent resource version', () => {
  const manifest = JSON.parse(read('release.json'));
  const css = manifest.assets.resources.find(row => row.url === './css/hf66-unified-print.css?v=9.4.22-r66-hf66');
  assert.ok(css && css.required === true, 'unified stylesheet is required in offline resources');
  assert.equal(manifest.assets.resourceCount, manifest.assets.resources.length);
  assert.equal(manifest.version, '9.4.22');
  assert.equal(manifest.displayVersion, 'V9.4.22');
  assert.equal(manifest.invoiceVersion, 'V9.4.22');
  assert.equal(manifest.release, 'R6.6');
  assert.equal(manifest.hotfixRevision, 66);
  assert.equal(manifest.workerBuild, '9.4.22-r66');
  assert.equal(manifest.cacheName, 'bakry-erp-local-v9422-r66-hf66');
});
