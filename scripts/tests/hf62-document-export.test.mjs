import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

function loadDocumentExport() {
  const window = {};
  const document = {};
  const context = { window, document, Blob, URL, setTimeout, console };
  vm.runInNewContext(read('js/platform/document-export.js'), context, { filename: 'js/platform/document-export.js' });
  return window.BakryDocumentExport;
}

test('HF62 Word exports force white A4 paper, RTL typography, repeating table headers and page fields', () => {
  const api = loadDocumentExport();
  const html = api.injectWordStyles('<table><thead><tr><th>العقد</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>');
  assert.match(html, /@page WordSection1\s*\{\s*size:\s*A4 portrait/);
  assert.match(html, /direction:\s*rtl/);
  assert.match(html, /thead\s*\{\s*display:\s*table-header-group/);
  assert.match(html, /break-inside:\s*avoid/);
  assert.match(html, /mso-field-code:\s*PAGE/);
  assert.match(html, /mso-field-code:\s*NUMPAGES/);
  assert.match(html, /صفحة[\s\S]*?من/);
});

test('HF62 Word exports provide an A4 landscape section for wide reports', () => {
  const api = loadDocumentExport();
  const html = api.injectWordStyles('<p>تقرير أفقي</p>', 'landscape');
  assert.match(html, /@page WordSection1Landscape\s*\{\s*size:\s*A4 landscape/);
  assert.match(html, /class="WordSection1 is-landscape"/);
});

test('HF62 print CSS supports A4 page counters, repeated headings and safe row breaks', () => {
  const css = read('css/document-export.css');
  assert.match(css, /@page[\s\S]*?size:\s*A4 portrait/);
  assert.match(css, /@page bakryLandscape[\s\S]*?size:\s*A4 landscape/);
  assert.match(css, /counter\(page\)/);
  assert.match(css, /counter\(pages\)/);
  assert.match(css, /display:\s*table-header-group/);
  assert.match(css, /break-inside:\s*avoid/);
  assert.match(css, /body\.bakry-a4-print-isolated/);
});

test('HF62 print visibility preserves dedicated receipt, monthly preview and active page print paths', () => {
  const visibility = read('js/platform/print-visibility.js');
  const appCss = read('css/style.css');
  assert.match(visibility, /receipt-print-modal/);
  assert.match(visibility, /bakry-a4-print-isolated/);
  assert.match(visibility, /bakry-printing-monthly-dues/);
  assert.match(visibility, /bakry-a4-print-page/);
  assert.match(appCss, /body:not\(\.bakry-a4-print-isolated\):not\(\.bakry-a4-print-page\):not\(\.bakry-printing-monthly-dues\)\s*>\s*:not\(#receipt-print-modal\)/);
});

test('HF62 PDF renderer dynamically paginates long rows and numbers the complete document', () => {
  const pdf = read('js/modules/inventory-audit-pdf.js');
  assert.match(pdf, /function paginateTableRows\(rows, columns\)/);
  assert.match(pdf, /wrapCellText/);
  assert.match(pdf, /const totalDocumentPages\s*=\s*1\s*\+/);
  assert.match(pdf, /drawBase\(ctx, report, pageNumber, table\.title, totalDocumentPages\)/);
  assert.match(pdf, /صفحة \$\{pageNumber[\s\S]*?من \$\{totalPages/);
  assert.match(pdf, /function exportRows\(/);
});

test('HF62 new statement/export resources are registered in the page and offline manifest', () => {
  const html = read('index.html');
  const manifest = JSON.parse(read('release.json'));
  const paths = ['css/hf9-customer-statement.css', 'css/document-export.css', 'js/platform/document-export.js'];
  for (const path of paths) {
    assert.ok(html.includes(path), `entry page must load ${path}`);
    assert.ok(manifest.assets.resources.some(row => row.url.split('?')[0] === './' + path), `offline manifest must cache ${path}`);
  }
  assert.equal(manifest.assets.resourceCount, manifest.assets.resources.length);
  assert.equal(manifest.invoiceVersion, manifest.displayVersion, 'invoice version must match the public release');
  assert.equal(manifest.displayVersion, 'V9.4.18');
});

test('HF62 date entry and date display fields are centered without affecting other LTR inputs', () => {
  const alignment = read('css/hf31-layout-alignment.css');
  assert.match(alignment, /\.bakry-date-field\s*\{[^}]*justify-content:\s*center/s);
  const baseDates = read('css/bakry-v3-refinements.css');
  assert.match(baseDates, /\.bakry-date-control[^}]*text-align:\s*center/s);
  assert.match(alignment, /td\[data-field\*="date" i\][^}]*text-align:\s*center/s);
  assert.match(alignment, /\.date-value[^}]*text-align:\s*center/s);
  assert.doesNotMatch(alignment, /input\[type="(?:text|number)"\]\s*\{[^}]*text-align:\s*center/s);
});
