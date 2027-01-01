import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const read = relative => readFile(resolve(root, relative), 'utf8');

test('local license remains signed, SQLite-backed and protected against clock rollback', async () => {
  const source = await read('js/modules/local-license.js');
  assert.match(source, /ECDSA/);
  assert.match(source, /HMAC/);
  assert.match(source, /clock-rollback/);
  assert.match(source, /BakrySQLiteLicenseRepository/);
});

test('local desktop boundary and repository remain explicit', async () => {
  const [policy, repository, api] = await Promise.all([
    read('js/platform/local-runtime-policy.js'),
    read('js/data/sqlite-license-repository.js'),
    read('desktop/backend/api.py')
  ]);
  assert.match(policy, /local/i);
  assert.match(repository, /SQLite/i);
  assert.match(api, /127\.0\.0\.1|loopback/i);
  assert.match(api, /token/i);
});

test('release preserves version, SQLite schema and worker protocol', async () => {
  const release = JSON.parse(await read('release.json'));
  assert.equal(release.version, '9.4.23');
  assert.equal(release.displayVersion, 'V9.4.23');
  assert.equal(release.release, 'R6.7');
  assert.equal(release.schemaVersion, 8);
  assert.equal(release.workerProtocol, 13);
});

test('every page uses the modular SQLite binding contract', async () => {
  const bindings = await read('js/data/sqlite-page-repository-bindings.js');
  assert.ok(bindings.includes("{ key: 'reports', title: 'التقارير والبحث', pageId: 'reports-page', component: 'Reports', modules: ['reports-search', 'sales', 'installments', 'collections', 'treasury', 'supplier-dues', 'customers'] }"), 'monthly customer names require a declared customer module');
  assert.match(bindings, /registerPage/);
  assert.match(bindings, /getStoreRepository/);
  assert.match(bindings, /verifyDatabaseBindings/);
});

test('treasury voucher deletion protects linked records and requires a verified pre-delete backup', async () => {
  const accounting = await read('js/modules/accounting.js');
  const reconciliation = await read('js/modules/treasury-reconciliation.js');
  assert.match(accounting, /const linkedCategories = new Set/);
  assert.match(accounting, /hasLinkedRecord/);
  assert.match(accounting, /_createVerifiedCleanupBackup/);
  assert.match(accounting, /سيؤثر هذا الحذف على رصيد الخزينة بحسب قيمة السند واتجاهه/);
  assert.match(accounting, /نسخة SQLite موثقة قبل الحذف ويسجل العملية في سجل التدقيق/);
  const deleteStart = accounting.indexOf('deleteTransaction: async function(id)');
  const deleteEnd = accounting.indexOf('renderSupplierDues: async function()', deleteStart);
  const deleteMethod = accounting.slice(deleteStart, deleteEnd);
  const lockAt = deleteMethod.indexOf('MotoDB._withUserMutationLock(async () =>');
  const backupAt = deleteMethod.indexOf('verifiedBackup.call(App.TreasuryReconciliation)');
  const deleteAt = deleteMethod.indexOf("MotoDB._deleteUnlocked('transactions', id)");
  assert.ok(deleteStart >= 0 && deleteEnd > deleteStart);
  assert.ok(lockAt >= 0 && backupAt > lockAt && deleteAt > backupAt);
  assert.ok(reconciliation.includes('backup?.sqlite_snapshot?.saved'), 'treasury cleanup must verify its pre-operation SQLite snapshot');
});

test('private license signing keys remain outside the ERP client and owner app boundaries stay isolated', async () => {
  const [issuer, clientVerifier, ownerBoundary, licenseGuide] = await Promise.all([
    read('tools/issue-local-license.mjs'),
    read('js/modules/local-license.js'),
    read('owner-app/ISOLATION_BOUNDARY_AR.md'),
    read('docs/LOCAL_LICENSE_C1_SECURITY_AND_USAGE_AR.md')
  ]);
  assert.match(issuer, /--key/);
  assert.match(ownerBoundary, /DPAPI/);
  assert.match(ownerBoundary, /owner-app/);
  assert.match(licenseGuide, /لا تُخزن مفاتيح إصدار خاصة داخل SQLite/);
  assert.doesNotMatch(clientVerifier, /-----BEGIN (?:RSA )?PRIVATE KEY-----/);
  assert.equal(clientVerifier.includes('privateKey'), false, 'the browser verifier must never contain a private signing key');
});

test('monthly collections are read-only, searchable and exportable', async () => {
  const [html, reports, utility] = await Promise.all([
    read('index.html'), read('js/modules/reports.js'), read('js/core/collection-ledger-utils.js')
  ]);
  assert.match(html, /id="rep-monthly-content"/);
  assert.match(html, /App\.Reports\.switchReportTab\('monthly'\)/);
  assert.match(reports, /calculateMonthlyCollectionReport/);
  assert.match(reports, /exportMonthlyCollection/);
  assert.match(reports, /REPORT_HTML_ESCAPE/);
  assert.match(utility, /buildMonthlyCollectionSummary/);
  assert.match(reports, /لا يغيّر أي رصيد أو سجل/);
});

test('Bakry AI ships as a local SQLite data assistant without model or inference resources', async () => {
  const [ai, api, ui, nativeBridge, modernBuild, legacyBuild, modernSpec, legacySpec, security, releaseText] = await Promise.all([
    read('js/modules/bakry-ai.js'),
    read('desktop/backend/api.py'),
    read('desktop/ui_server.py'),
    read('desktop/native_bridge.py'),
    read('.github/workflows/build-windows-exe.yml'),
    read('.github/workflows/build-windows7-exe.yml'),
    read('desktop/BakryERP.spec'),
    read('desktop/BakryERP-Windows7.spec'),
    read('docs/security/DEFENSE_IN_DEPTH_AR.md'),
    read('release.json')
  ]);
  const release = JSON.parse(releaseText);
  assert.match(ai, /async function readLocalStore\(name\)/);
  assert.match(ai, /async function queryLocalProgramAnswer\(question\)/);
  assert.match(ai, /await writePref\(MEMORY,messages\)/);
  assert.match(ai, /async function searchMemory\(query\)/);
  assert.match(ai, /function refreshLocalStatus\(\)/);
  assert.match(ai, /بيانات معرض البكري المسجلة في SQLite/);
  assert.doesNotMatch(ai, /desktopRequest|\/api\/local-ai\/|llama-cli|\.gguf|modelPath|runnerPath/);
  assert.doesNotMatch(api, /LocalAIEngine|local_ai|@app\.(?:get|post)\("\/ai\//);
  assert.doesNotMatch(ui, /\/api\/local-ai\//);
  assert.doesNotMatch(nativeBridge, /choose_ai_runtime_file|choose_ai_model_file|llama-cli|\.gguf/i);
  for (const workflow of [modernBuild, legacyBuild]) {
    assert.doesNotMatch(workflow, /llama\.cpp|DigitalAhmed|prepare_ai_model|prepare_ai_runtimes|package_ai_runtime|runtime_target/);
    assert.match(workflow, /arch: x64/);
    assert.match(workflow, /arch: x86/);
  }
  assert.match(modernBuild, /python-version: "3.12"/);
  assert.match(legacyBuild, /python-version: "3.8.10"/);
  assert.match(legacyBuild, /PyInstaller 5\.13\.2/);
  for (const spec of [modernSpec, legacySpec]) {
    assert.doesNotMatch(spec, /resources\/ai|ai_resources/);
    assert.match(spec, /sqlite_root\.rglob/);
  }
  for (const removed of [
    'desktop/backend/local_ai.py',
    'desktop/backend/ai_memory.py',
    'desktop/resources/ai/BUNDLE_MANIFEST.json',
    'desktop/resources/ai/models/README.txt',
    'desktop/resources/ai/knowledge/BAKRY_ERP_GUIDE_AR.md',
    'tools/prepare_ai_model.py',
    'tools/prepare_ai_runtimes.py',
    'tools/package_ai_runtime.py'
  ]) {
    await assert.rejects(read(removed), {code:'ENOENT'}, 'removed model/runtime file should be absent: '+removed);
  }
  assert.match(release.notes[0], /مساعد محلي قائم على قواعد قراءة SQLite فقط/);
  assert.match(release.notes[0], /إزالة النموذج والمحرك/);
  assert.match(security, /يمكن استخراج ZIP وقراءة الشيفرة/);
  assert.match(security, /لا نغيّر طريقة بناء EXE/);
});


test('Bakry AI uses the authoritative treasury calculator for cash and bank balances', async () => {
  const [ai, metrics] = await Promise.all([
    read('js/modules/bakry-ai.js'),
    read('js/modules/live-metrics.js')
  ]);
  assert.match(ai, /window\.BakryLiveMetrics\?\.calculateTreasury/);
  assert.match(ai, /treasuryCashBalance/);
  assert.match(ai, /treasuryBankBalance/);
  assert.match(ai, /treasuryTotalBalance/);
  assert.match(ai, /لن أقدّر الرصيد من إجمالي القبض والصرف/);
  assert.match(ai, /asksClosingBalance/);
  assert.match(ai, /calculateTreasury\(transactions\|\|\[\],purchases\|\|\[\]\)/);
  assert.match(ai, /إجمالي الخزينة/);
  assert.match(metrics, /cashBalance/);
  assert.match(metrics, /bankBalance/);
  assert.match(metrics, /safeBalance: netMovement/);
});


test('local Bakry AI, guarantor risk, treasury review and trial notice modules remain present', async () => {
  const [ai, api, features, treasury, cloud] = await Promise.all([
    read('js/modules/bakry-ai.js'),
    read('desktop/backend/api.py'),
    read('js/modules/hf9-features.js'),
    read('js/modules/treasury-reconciliation.js'),
    read('js/cloud-sync.js')
  ]);
  assert.match(ai, /MotoDB/);
  assert.match(ai, /async function queryLocalProgramAnswer/);
  assert.match(ai, /readLocalStore\('customers'\)|MotoDB\.getSnapshot\(\['customers'\]\)/);
  assert.doesNotMatch(api, /LocalAIEngine|local_ai|\/ai\//);
  assert.match(features, /renderGuarantorRisk/);
  assert.match(features, /purchases-page|hf9-purchases/i);
  assert.match(treasury, /createLocalBackupSnapshot/);
  assert.match(treasury, /cleanIssue/);
  assert.match(cloud, /trial-mode-login-banner/);
});


test('application navigation exposes a role-aware clickable breadcrumb trail', async () => {
  const [html, navigation] = await Promise.all([
    read('index.html'),
    read('js/core/app-navigation.js')
  ]);
  assert.match(html, /<nav id="bakry-breadcrumbs"[^>]*aria-label="مسار التنقل"/);
  assert.match(html, /id="bakry-breadcrumbs-list"/);
  assert.match(navigation, /updateBreadcrumbs: function/);
  assert.match(navigation, /sessionStorage\.getItem\('bakry_breadcrumb_trail'\)/);
  assert.match(navigation, /data-breadcrumb-route/);
  assert.match(navigation, /this\.updateBreadcrumbs\(tabId, allowedList\)/);
});


test('monthly dues statement is available inside installment tracking', async () => {
  const [html, installments, reports] = await Promise.all([
    read('index.html'),
    read('js/modules/installments.js'),
    read('js/modules/reports.js')
  ]);
  assert.ok(html.includes('data-subtab="monthly-dues"'));
  assert.ok(html.includes("App.Installments.switchSubTab('monthly-dues')"));
  assert.match(html, /id="monthly-dues-subtab" class="subtab-content"/);
  assert.match(html, /id="rep-monthly-dues-content"/);
  assert.equal((html.match(/id="rep-monthly-dues-content"/g) || []).length, 1);
  assert.match(installments, /subTabId === 'monthly-dues'/);
  assert.match(installments, /calculateMonthlyDuesReport/);
  assert.ok(reports.includes("Promise.resolve(App.switchTab('installments'))"));
});


test('Bakry AI chat UI removes EOS tokens and prompt placeholders', async () => {
  const ui = await read('js/modules/bakry-ai.js');
  assert.ok(ui.includes('end\\s+of\\s+(?:text|task)'));
  assert.ok(ui.includes('end_of_text'));
  assert.ok(ui.includes('im_end'));
  assert.ok(ui.includes('eot_id'));
  assert.ok(ui.includes('الإجابة\\s+على\\s+المستخدم'));
  assert.ok(ui.includes('```'));
  assert.ok(ui.includes('SELECT\\b'));
});

test('manual update signal advances internal hotfix without changing public release identity', async () => {
  const [rawManifest, identity, html] = await Promise.all([
    read('release.json'),
    read('js/core/app-release.js'),
    read('index.html')
  ]);
  const manifest = JSON.parse(rawManifest);
  assert.equal(manifest.version, '9.4.23');
  assert.equal(manifest.displayVersion, 'V9.4.23');
  assert.equal(manifest.release, 'R6.7');
  assert.equal(manifest.hotfixRevision, 67);
  assert.equal(manifest.cacheName, 'bakry-erp-local-v9423-r67-hf67');
  assert.equal(manifest.assets.resourceSetVersion, '9.4.23-r67-hf67');
  assert.ok(manifest.assets.resources.every(entry => {
    const parsed = new URL(entry.url, 'https://bakry.invalid/');
    const version = parsed.searchParams.get('v');
    return version === null || version === '9.4.23-r67-hf67';
  }));
  assert.ok(html.includes('9.4.23-r67-hf67'), 'entry-point cache keys must use the current hotfix revision');
  assert.doesNotMatch(html, /9\.4\.17-r61/, 'entry-point resources must not retain the retired cache key');
  assert.match(identity, /version: RELEASE_VERSION, build: 'R6.7', hotfixRevision: 67/);
});


test('release asset integrity accepts LF/CRLF text checkouts but keeps binary hashes exact', async () => {
  const [releaseTool, serviceWorker] = await Promise.all([
    read('scripts/release/prepare-release-manifest.mjs'),
    read('sw.js')
  ]);
  assert.match(releaseTool, /TEXT_RESOURCE_EXTENSIONS/);
  assert.match(releaseTool, /acceptedHashes/);
  assert.match(serviceWorker, /verifiedResourceDigest/);
  assert.match(serviceWorker, /new TextDecoder/);
  assert.match(serviceWorker, /TextEncoder/);
});
