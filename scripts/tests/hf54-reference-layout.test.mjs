import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFile(resolve(root, path), 'utf8');

const affectedPages = [
  'purchases-page',
  'customer-credit-page',
  'unclassified-customers-page',
  'guarantor-risk-page',
  'calculator-page',
  'defaults-page',
  'accounting-page',
  'reports-page',
  'inventory-audit-page',
  'outgoing-register-page',
  'cases-page',
  'six-month-audit-page',
  'fully-paid-customers-page',
  'audit-page'
];

test('HF54 applies the Customers reference page canvas to all 14 affected pages', async () => {
  const [html, css, release] = await Promise.all([
    read('index.html'),
    read('css/hf31-layout-alignment.css'),
    read('release.json')
  ]);
  const hf54 = css.slice(css.indexOf('HF54 — 14-page layout restoration'));
  assert.ok(hf54.length > 0, 'HF54 reference layout layer must be present');
  assert.match(hf54, /--bakry-reference-page-gutter:\s*30px/);
  assert.match(hf54, /padding-inline:\s*var\(--bakry-reference-page-gutter\)/);
  assert.match(hf54, /overflow-x:\s*clip/);
  assert.match(hf54, /overflow-x:\s*auto/);

  for (const id of affectedPages) {
    assert.ok(html.includes('id="' + id + '"'), 'missing affected page: ' + id);
    assert.ok(hf54.includes('#' + id), 'missing reference layout scope: ' + id);
  }

  const hf55 = css.slice(css.indexOf('HF55: enforce the reference canvas'));
  assert.ok(hf55.length > 0, 'HF55 explicit top-level width contract must be present');
  assert.match(hf55, /width:\\s*100%/);
  assert.match(hf55, /max-width:\\s*100%/);

  assert.equal(affectedPages.length, 14);
  assert.doesNotMatch(hf54, /#customers-page/, 'the reference page must not be modified by the repair layer');
  assert.match(hf54, /#calculator-page > div\[style\*="justify-content: center"\][\s\S]*?width:\s*100%\s*!important/);
  assert.match(hf54, /#calculator-page > div\[style\*="justify-content: center"\] > \.card[\s\S]*?width:\s*100%\s*!important/);

  const manifest = JSON.parse(release);
  assert.equal(manifest.version, '9.4.17');
  assert.equal(manifest.displayVersion, 'V9.4.17');
  assert.equal(manifest.release, 'R6.1');
  assert.equal(manifest.hotfixRevision, 55);
  assert.equal(manifest.schemaVersion, 8);
  assert.equal(manifest.workerProtocol, 13);
  assert.equal(manifest.cacheName, 'bakry-erp-local-v9417-r61-hf55');
});

test('HF54 constrains page children without rewriting global sidebar or business behavior', async () => {
  const css = await read('css/hf31-layout-alignment.css');
  const hf54 = css.slice(css.indexOf('HF54 — 14-page layout restoration'));
  assert.doesNotMatch(hf54, /\.sidebar\s*\{/);
  assert.doesNotMatch(hf54, /\.main-content\s*\{[^}]*width\s*:/s);
  assert.match(hf54, /box-sizing:\s*border-box/);
  assert.match(hf54, /max-width:\s*100%/);
  assert.match(hf54, /min-width:\s*0/);
  assert.match(hf54, /overscroll-behavior-x:\s*contain/);
  assert.match(hf54, /@media \(max-width: 800px\)/);
});
