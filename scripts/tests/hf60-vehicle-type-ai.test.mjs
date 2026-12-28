import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const root = new URL('../../', import.meta.url);

test('central release notes parse without the reported unexpected-string syntax error', () => {
  const source = fs.readFileSync(new URL('js/core/app-release.js', root), 'utf8');
  assert.doesNotThrow(() => new vm.Script(source, { filename: 'js/core/app-release.js' }));
});

test('vehicle type choices are present in inventory and new-model forms', () => {
  const html = fs.readFileSync(new URL('index.html', root), 'utf8');
  for (const id of ['prod-type', 'unit-type', 'unified-new-type']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  for (const value of ['موتوسيكل', 'اسكوتر', 'اسكوتر كهرباء', 'تروكسيل', 'فيسبا', 'توك توك', 'سيارة']) {
    assert.ok(html.includes('value="' + value + '"'), 'missing vehicle type: ' + value);
  }
});

test('inventory and purchase saves persist the selected vehicle type', () => {
  const products = fs.readFileSync(new URL('js/modules/products.js', root), 'utf8');
  const purchases = fs.readFileSync(new URL('js/modules/hf9-features.js', root), 'utf8');
  assert.match(products, /const prodObj = \{ code, brand, type, year, cc, price, supplierId, notes \}/);
  assert.match(products, /type: modelType === 'new' \?/);
  assert.match(products, /type: productType/);
  assert.match(purchases, /hf9-line-type/);
  assert.match(purchases, /const unit=\{id:unitId,productId,type,/);
  assert.match(purchases, /if\(!type\) fail\('حدد نوع المركبة لكل بند مشتريات\.'/);
});

test('Bakry AI resolves type queries from local SQLite-backed stores', () => {
  const source = fs.readFileSync(new URL('js/modules/bakry-ai.js', root), 'utf8');
  assert.match(source, /async function readLocalStore\(name\)/);
  assert.match(source, /return MotoDB\.getAll\(name\)/);
  assert.match(source, /asksProduct=.*اسكوتر.*فيسبا.*تروكسيل.*توك توك.*سيارة/);
  assert.match(source, /p\.code,p\.brand,p\.type/);
  assert.match(source, /'النوع: '\+\(p\.type/);
});

// HF60 release contract: keep public V9.4.17 R6.1 and internal hotfix 60 aligned.
