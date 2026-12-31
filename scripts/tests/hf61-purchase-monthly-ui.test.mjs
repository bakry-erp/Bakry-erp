import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
test('HF61 supplier purchase item editor is modal-based and preserves chassis/motor controls', () => {
 const source=read('../../js/modules/hf9-features.js');
 assert.match(source,/id='hf9-purchase-line-modal'/);assert.match(source,/role="dialog" aria-modal="true"/);
 assert.match(source,/function makePurchaseSerialField\(kind,index\)/);assert.match(source,/hf9-line-chassis/);assert.match(source,/hf9-line-motor/);
 assert.match(source,/function commitPurchaseLine\(\)/);assert.match(source,/function editPurchaseLine\(/);
 assert.match(source,/function syncPurchaseSerialRows\(target\)/);assert.match(source,/function readPurchaseSerials\(line,selector\)/);assert.match(source,/value\.chassis\.length!==value\.qty/);
});
test('HF61 monthly dues report has separate palettes for all three themes',()=>{
 const css=read('../../css/hf61-purchase-monthly-ui.css');
 for(const theme of ['light','dark','bluegold'])assert.ok(css.includes(`html[data-theme="${theme}"] #monthly-dues-subtab .bakry-monthly-dues`));
 assert.match(css,/\.data-table thead th/);assert.match(css,/\.health-card/);assert.match(css,/\.btn\.btn-secondary/);
});
test('HF61 entry points and release identity are aligned',()=>{
 const html=read('../../index.html'),app=read('../../js/core/app-release.js'),manifest=JSON.parse(read('../../release.json'));
 assert.ok(html.includes('hf61-purchase-monthly-ui.css?v=9.4.21-r65-hf65'));assert.match(app,/hotfixRevision: 65/);
 assert.equal(manifest.hotfixRevision,65);assert.equal(manifest.cacheName,'bakry-erp-local-v9421-r65-hf65');assert.equal(manifest.assets.resourceSetVersion,'9.4.21-r65-hf65');
});
