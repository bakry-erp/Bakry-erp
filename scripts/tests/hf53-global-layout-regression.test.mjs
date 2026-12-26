import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = path => readFile(resolve(root, path), 'utf8');

function ruleBody(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}', 'm'));
  return match ? match[1] : '';
}

test('HF31 fixed sidebar and main-content offset are unchanged', async () => {
  const css = await read('css/style.css');
  const sidebar = ruleBody(css, '.sidebar');
  const main = ruleBody(css, '.main-content');
  assert.match(sidebar, /width:\\s*270px/);
  assert.match(sidebar, /right:\\s*0/);
  assert.match(main, /margin-right:\\s*270px/);
  assert.match(main, /flex:\\s*1/);
  assert.match(main, /min-width:\\s*0/);
  assert.doesNotMatch(main, /width\\s*:/);
  assert.doesNotMatch(main, /max-width\\s*:/);
});

test('HF39 containment no longer imposes width caps or global title wrapping', async () => {
  const css = await read('css/bakry-hf38-page-repair.css');
  assert.doesNotMatch(css, /\\.main-content\\s*,[^{}]*\\{[^}]*max-width\\s*:/s);
  assert.doesNotMatch(css, /\\.content-wrapper[^{}]*\\{[^}]*max-width\\s*:/s);
  assert.doesNotMatch(css, /\\.page-title-row\\s*\\{[^}]*flex-wrap\\s*:/s);
  assert.doesNotMatch(css, /\\.page\\s+table\\s*\\{[^}]*max-width\\s*:/s);
  assert.doesNotMatch(css, /\\.sidebar\\s*\\{/);
  assert.match(css, /overflow-x:\\s*auto/);
  assert.match(css, /min-width:\\s*0/);
});

test('HF40 alignment keeps desktop title/search/filter rows in their HF31 authored geometry', async () => {
  const css = await read('css/hf31-layout-alignment.css');
  const mobile = css.indexOf('@media (max-width: 800px)');
  const wraps = [...css.matchAll(/flex-wrap:\\s*wrap/g)].map(match => match.index);
  assert.ok(mobile >= 0);
  assert.ok(wraps.length > 0);
  assert.ok(wraps.every(index => index > mobile), 'all global flex wrapping must be inside the mobile breakpoint');
  assert.doesNotMatch(css, /\\.main-content[^{}]*\\{[^}]*width\\s*:/s);
  assert.doesNotMatch(css, /\\.main-content[^{}]*\\{[^}]*max-width\\s*:/s);
  assert.doesNotMatch(css, /\\.page-title-row[^{}]*\\{[^}]*max-width\\s*:/s);
  assert.match(css, /\\.page-title-row > div:first-child/);
  assert.match(css, /min-width:\\s*0/);
  assert.match(css, /direction:\\s*rtl/);
  assert.match(css, /direction:\\s*ltr\\s*!important/);
});

test('all pages keep the shared HF31 page shell and RTL title structure', async () => {
  const html = await read('index.html');
  const css = await read('css/hf31-layout-alignment.css');
  const pages = [
    'purchases-page', 'customer-credit-page', 'unclassified-customers-page',
    'guarantor-risk-page', 'inventory-audit-page', 'outgoing-register-page',
    'cases-page', 'six-month-audit-page', 'fully-paid-customers-page',
    'audit-page', 'accounting-page', 'installments-page'
  ];
  for (const id of pages) assert.ok(html.includes('id="' + id + '"'), 'missing page: ' + id);
  assert.match(html, /css\\/hf31-layout-alignment\\.css/);
  assert.match(html, /css\\/bakry-hf38-page-repair\\.css/);
  assert.match(css, /\\.main-content \\.page \\.page-title-row/);
  assert.match(css, /\\.main-content \\.page :is\\([\\s\\S]*?\\.search-inputs[\\s\\S]*?\\.filter-row/);
});

