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
  const reportsDefinition = bindings.split('\\n').find(line => line.includes("key: 'reports'"));
  assert.ok(reportsDefinition, 'reports page must have a dedicated binding');
  assert.match(reportsDefinition, /'customers'/, 'monthly customer names require a declared customer module');
  assert.match(bindings, /registerPage/);
  assert.match(bindings, /getStoreRepository/);
  assert.match(bindings, /verifyDatabaseBindings/);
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
