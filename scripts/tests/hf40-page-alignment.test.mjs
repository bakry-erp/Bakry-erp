import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = relative => readFile(resolve(root, relative), 'utf8');

test('HF40 restores consistent RTL alignment across all pages using the HF31 baseline', async () => {
  const [html, css] = await Promise.all([
    read('index.html'),
    read('css/hf31-layout-alignment.css')
  ]);
  assert.match(html, /<html[^>]+lang="ar"[^>]+dir="rtl"/);
  for (const pageId of [
    'inventory-audit-page',
    'outgoing-register-page',
    'cases-page',
    'six-month-audit-page',
    'fully-paid-customers-page',
    'audit-page'
  ]) {
    assert.ok(html.includes('id="' + pageId + '"'), 'missing priority page: ' + pageId);
    assert.ok(css.includes('#' + pageId), 'missing priority alignment scope: ' + pageId);
  }
  assert.match(css, /direction:\s*rtl/);
  assert.match(css, /text-align:\s*right/);
  assert.match(css, /flex-wrap:\s*wrap/);
  assert.match(css, /overflow-x:\s*auto/);
  assert.match(css, /input\[type="number"\]/);
  assert.match(css, /input\[type="date"\]/);
  assert.match(css, /input\[type="tel"\]/);
  assert.match(css, /input\[id\*="phone" i\]/);
  assert.match(css, /input\[id\*="date" i\]/);
  assert.match(css, /input\[id\*="chassis" i\]/);
  assert.match(css, /input\[id\*="motor" i\]/);
  assert.match(css, /input\[id\*="code" i\]/);
  assert.match(css, /td\[data-field\*="phone" i\]/);
  assert.match(css, /td\[data-field\*="invoice" i\]/);
  assert.match(css, /\.identifier-value/);
  assert.match(css, /\[dir="ltr"\]/);
  assert.match(css, /\.text-center[\s\S]*?text-align:\s*center\s*!important/);
});

test('HF53 layout layer restores HF31 heading flow without changing page geometry', async () => {
  const [html, css, base] = await Promise.all([
    read('index.html'),
    read('css/hf31-layout-alignment.css'),
    read('css/style.css')
  ]);
  const repair = html.indexOf('css/bakry-hf38-page-repair.css');
  const alignment = html.indexOf('css/hf31-layout-alignment.css');
  assert.ok(repair >= 0 && alignment > repair, 'alignment layer must load after the shared repair layer');
  assert.doesNotMatch(css, /grid-template-columns\s*:/i);
  assert.doesNotMatch(css, /^\s*width\s*:\s*\d+(?:px|rem)\s*;?/im);
  assert.doesNotMatch(css, /margin-(?:left|right)\s*:/i);
  const mobileBreakpoint = css.indexOf('@media (max-width: 800px)');
  const wrapPositions = [...css.matchAll(/flex-wrap:\s*wrap/g)].map(match => match.index);
  assert.ok(mobileBreakpoint >= 0);
  assert.ok(wrapPositions.length > 0);
  assert.ok(wrapPositions.every(position => position > mobileBreakpoint), 'all shared wrapping must stay inside the mobile breakpoint');
  assert.match(css, /\.main-content \.page \.page-title-row/);
  assert.match(base, /\.sidebar\s*\{[^}]*width:\s*270px/s);
  assert.match(base, /\.main-content\s*\{[^}]*margin-right:\s*270px/s);
  assert.doesNotMatch(css, /\.sidebar\s*\{/);
  assert.match(css, /direction:\s*rtl/);
  assert.match(css, /direction:\s*ltr\s*!important/);
});

test('HF40 RTL layer preserves explicit LTR values and semantic alignment classes', async () => {
  const css = await read('css/hf31-layout-alignment.css');
  assert.match(css, /input\[type="number"\][\s\S]*?direction:\s* ltr|input\[type="number"\][\s\S]*?direction:\s*ltr/i);
  assert.match(css, /input\[type="date"\]/);
  assert.match(css, /\.phone-number/);
  assert.match(css, /\.date-value/);
  assert.match(css, /\.text-center/);
  assert.match(css, /\.text-left/);
  assert.match(css, /\.text-right/);
});
