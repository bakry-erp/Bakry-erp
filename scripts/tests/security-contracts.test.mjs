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
  assert.equal(release.version, '9.4.17');
  assert.equal(release.displayVersion, 'V9.4.17');
  assert.equal(release.release, 'R6.1');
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

test('AI model and source protection disclosures match the shipped package', async () => {
  const [manifestText, aiReadme, licenses, security, localAi, modelReadme, guide] = await Promise.all([
    read('desktop/resources/ai/BUNDLE_MANIFEST.json'),
    read('desktop/resources/ai/README_AR.md'),
    read('desktop/resources/ai/THIRD_PARTY_LICENSES_AR.md'),
    read('docs/security/DEFENSE_IN_DEPTH_AR.md'),
    read('desktop/backend/local_ai.py'),
    read('desktop/resources/ai/models/README.txt'),
    read('desktop/resources/ai/knowledge/BAKRY_ERP_GUIDE_AR.md')
  ]);
  const manifest = JSON.parse(manifestText);
  const digitalAhmed = manifest.components.find(item => item.id === 'digitalahmed-v3-egyptian-qwen2.5-0.5b-q4-k-m');
  const nawah = manifest.components.find(item => item.id === 'nawah-50m-rag-support-2k-q8-0');
  const miniNabd = manifest.components.find(item => item.id === 'mini-nabd-egyptian-style-qwen2.5-1.5b-q4-k-m');
  assert.ok(digitalAhmed, 'DigitalAhmed V3 is the selected bundled Egyptian-Arabic model');
  assert.match(digitalAhmed.status, /pinned-download.*SHA-256.*bundled/i);
  assert.match(digitalAhmed.expectedFile, /DigitalAhmed.*Q4_K_M.*gguf/i);
  assert.match(digitalAhmed.fineTuning, /Egyptian Arabic instruction dataset/);
  assert.equal(digitalAhmed.includedIn.length, 4);
  assert.equal(digitalAhmed.approximateSize, '398 MB');
  assert.equal(Number(digitalAhmed.maxModelSizeBytes), 400000000);
  assert.match(digitalAhmed.pinnedFileSha256, /^[a-f0-9]{64}$/i);
  assert.ok(nawah, 'the compact Nawah RAG model remains documented as optional');
  assert.match(nawah.status, /not-bundled/i);
  assert.equal(nawah.includedIn?.length || 0, 0);
  assert.equal(nawah.approximateSize, '57 MB');
  assert.ok(Number(nawah.maxModelSizeBytes) < 100000000);
  assert.match(miniNabd.status, /not-bundled/);
  assert.match(aiReadme, /Windows 7 x86/);
  assert.match(aiReadme, /Windows 7 x64/);
  assert.ok(aiReadme.includes('Windows 10/11 x86'));
  assert.ok(aiReadme.includes('Windows 10/11 x64'));
  assert.match(aiReadme, /DigitalAhmed.*Q4_K_M/);
  assert.match(aiReadme, /398 MB/);
  assert.match(aiReadme, /حد أقصى 400 ميجابايت/);
  assert.match(aiReadme, /Nawah.*غير مضمّن/);
  assert.match(aiReadme, /fork مجتمعي غير رسمي/);
  assert.match(localAi, /"tier": "egyptian-small"/);
  assert.match(localAi, /لا تقل إنك أحمد أو تتقمص شخصية صاحب أي نموذج/);
  assert.ok(localAi.includes('bakry-runtime.json'));
  assert.match(localAi, /static_linking/);
  assert.match(localAi, /_answer_numbers_are_grounded/);
  assert.match(localAi, /أجب عن سؤال العميل بالفصحى اعتماداً فقط/);
  assert.ok(modelReadme.includes('DigitalAhmed-V3-qwen2.5-0.5B.Q4_K_M.gguf'));
  assert.match(modelReadme, /لا يلزم تنزيل ملف النموذج على جهاز المستخدم/);
  const localGuide = manifest.components.find(item => item.id === 'bakry-erp-egyptian-user-guide');
  assert.ok(localGuide, 'the Arabic program knowledge guide must be packaged');
  assert.equal(localGuide.includedIn.length, 4);
  assert.match(localAi, /_load_program_knowledge/);
  assert.match(guide, /الأقساط والتحصيل/);
  assert.match(guide, /الخزينة والمحاسبة/);
  assert.match(guide, /لا تخمّن أرقامًا أو أسماء/);
  assert.ok(licenses.includes('Apache-2.0'));
  assert.match(licenses, /MIT/);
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


test('existing AI, guarantor risk, treasury review and trial notice modules remain present', async () => {
  const [ai, localAi, features, treasury, cloud] = await Promise.all([
    read('js/modules/bakry-ai.js'),
    read('desktop/backend/local_ai.py'),
    read('js/modules/hf9-features.js'),
    read('js/modules/treasury-reconciliation.js'),
    read('js/cloud-sync.js')
  ]);
  assert.match(ai, /MotoDB/);
  assert.match(localAi, /networkRequired/);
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
  assert.equal(manifest.version, '9.4.17');
  assert.equal(manifest.displayVersion, 'V9.4.17');
  assert.equal(manifest.release, 'R6.1');
  assert.equal(manifest.hotfixRevision, 60);
  assert.equal(manifest.cacheName, 'bakry-erp-local-v9417-r61-hf60');
  assert.equal(manifest.assets.resourceSetVersion, '9.4.17-r61-hf60');
  assert.ok(manifest.assets.resources.every(entry => {
    const parsed = new URL(entry.url, 'https://bakry.invalid/');
    const version = parsed.searchParams.get('v');
    return version === null || version === '9.4.17-r61' || /^9\.4\.17-r61-hf\d+$/.test(version);
  }));
  assert.ok(!html.includes('9.4.17-r61-hf55'), 'entry-point cache keys must not retain the previous hotfix revision');
  assert.ok(html.includes('9.4.17-r61-hf60'), 'HF58 stylesheet and updated entry-point resources must use the current cache key');
  assert.ok(!html.includes('9.4.17-r61-hf54'));
  assert.match(identity, /version: RELEASE_VERSION, build: 'R6.1', hotfixRevision: 60/);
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
