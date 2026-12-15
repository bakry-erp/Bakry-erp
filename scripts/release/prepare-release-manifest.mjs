#!/usr/bin/env node
/**
 * Build-time normalizer and integrity gate for Bakry ERP release.json.
 *
 * Usage:
 *   node scripts/release/prepare-release-manifest.mjs --write  # safely de-duplicate identical URLs and refresh hashes
 *   node scripts/release/prepare-release-manifest.mjs --check  # CI/read-only validation
 *
 * Exact duplicate cache URLs may be removed only when their metadata is identical.
 * Different URLs that point to the same physical file (for example a versioned
 * URL and an unversioned Worker import) remain separate cache keys; their hashes
 * must still match the same on-disk bytes. Conflicting duplicates always fail.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MANIFEST_PATH = path.join(ROOT, 'release.json');
const mode = process.argv.includes('--write') ? 'write' : 'check';
if (process.argv.includes('--write') && process.argv.includes('--check')) {
  throw new Error('Choose only one mode: --write or --check.');
}

function fail(message) { throw new Error(`[release-manifest] ${message}`); }
function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }

function resolveAsset(url) {
  if (typeof url !== 'string' || !url.startsWith('./') || url.startsWith('/') || url.includes('\\')) {
    fail(`Unsafe or non-relative resource URL: ${String(url)}`);
  }
  const parsed = new URL(url, 'https://bakry.invalid/');
  if (parsed.origin !== 'https://bakry.invalid' || parsed.pathname.split('/').some(part => part === '..')) {
    fail(`Resource escapes the application root: ${url}`);
  }
  const relative = decodeURIComponent(parsed.pathname).replace(/^\//, '');
  const absolute = path.resolve(ROOT, relative);
  if (absolute !== ROOT && !absolute.startsWith(`${ROOT}${path.sep}`)) fail(`Resource escapes the project directory: ${url}`);
  if (absolute === MANIFEST_PATH || relative === 'sw.js') fail(`Self-managed file cannot be part of the resource list: ${url}`);
  return absolute;
}

function normalizeResources(resources) {
  if (!Array.isArray(resources) || resources.length < 20) fail('Resource list is missing or unexpectedly small.');
  const exact = new Map();
  const physical = new Map();
  const result = [];
  const duplicateUrls = [];
  let hashChanges = 0;

  for (const raw of resources) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('Every resource must be an object.');
    const url = raw.url;
    const absolute = resolveAsset(url);
    const entry = { ...raw };
    const duplicate = exact.get(url);
    if (duplicate) {
      if (duplicate.sha256 !== entry.sha256 || Boolean(duplicate.required !== false) !== Boolean(entry.required !== false)) {
        fail(`Conflicting duplicate cache URL. No entry was discarded: ${url}`);
      }
      duplicateUrls.push(url);
      continue;
    }

    if (!fs.existsSync(absolute) || !fs.statSync(absolute).isFile()) fail(`Required resource is missing: ${url}`);
    const actualHash = sha256(fs.readFileSync(absolute));
    if (!/^[a-f0-9]{64}$/i.test(String(entry.sha256 || ''))) fail(`Missing/invalid SHA-256: ${url}`);
    if (entry.sha256.toLowerCase() !== actualHash) {
      if (mode === 'check') fail(`SHA-256 mismatch for ${url}; expected ${entry.sha256}, found ${actualHash}`);
      entry.sha256 = actualHash;
      hashChanges += 1;
    }

    const pathKey = new URL(url, 'https://bakry.invalid/').pathname;
    const previousForPath = physical.get(pathKey);
    if (previousForPath && previousForPath.sha256 !== actualHash) {
      fail(`Different cache URLs point to different bytes at the same file path: ${url}`);
    }
    physical.set(pathKey, { sha256: actualHash, url });
    exact.set(url, entry);
    result.push(entry);
  }
  return { resources: result, duplicateUrls, hashChanges };
}

function validateIdentity(manifest) {
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.version || ''))) fail('Invalid semantic release version.');
  if (manifest.displayVersion !== `V${manifest.version}`) fail('displayVersion does not match version.');
  if (manifest.invoiceVersion !== manifest.displayVersion) fail('invoiceVersion does not match displayVersion.');
  if (!/^bakry-erp-local-v\d+[a-z0-9-]*$/i.test(String(manifest.cacheName || ''))) fail('Invalid application cache name.');
  if (manifest.assets?.resourceCount !== manifest.assets?.resources?.length && mode === 'check') {
    fail(`resourceCount mismatch: manifest says ${manifest.assets?.resourceCount}, list contains ${manifest.assets?.resources?.length}.`);
  }
}

function validateCentralReleaseReferences(manifest) {
  const version = String(manifest.version);
  const displayVersion = `V${version}`;
  const build = String(manifest.release || '').toLowerCase().replace('.', '');
  if (!/^r\d+$/.test(build)) fail(`Invalid release build identifier: ${manifest.release}`);
  const hotfix = String(manifest.hotfix || '').toLowerCase();
  if (hotfix && !/^hf\d+$/.test(hotfix)) fail(`Invalid hotfix identifier: ${manifest.hotfix}`);
  const revision = Number(manifest.hotfixRevision || 0);
  if (!Number.isInteger(revision) || revision < 0) fail(`Invalid internal hotfixRevision: ${manifest.hotfixRevision}`);
  const cacheSuffix = hotfix ? `-${hotfix}` : (revision > 0 ? `-hf${revision}` : '');
  const workerBuild = `${version}-${build}${hotfix ? `-${hotfix}` : ''}`;
  const hotfixNumber = hotfix ? hotfix.replace(/\D/g, '') : '';
  const versionDigits = version.replace(/\D/g, '');
  const expectedCacheName = `bakry-erp-local-v${versionDigits}-${build}${cacheSuffix}`;
  const expectedRuntimeCache = `bakry-sqlite-runtime-${manifest.sqliteRuntime}-${build}${hotfix ? `-${hotfix}` : ''}`;

  if (manifest.displayVersion !== displayVersion || manifest.invoiceVersion !== displayVersion) {
    fail('Display and invoice versions must match the central semantic version.');
  }
  if (manifest.workerBuild !== workerBuild) fail(`workerBuild must be ${workerBuild}.`);
  if (manifest.cacheName !== expectedCacheName) fail(`cacheName must be ${expectedCacheName}.`);
  if (manifest.sqliteRuntimeCache !== expectedRuntimeCache) fail(`sqliteRuntimeCache must be ${expectedRuntimeCache}.`);

  const requiredReferences = [
    ['js/core/app-release.js', `RELEASE_VERSION = '${displayVersion}'`, 'central UI release version'],
    ['js/core/app-release.js', `build: '${manifest.release}'`, 'central UI release build'],
    ['index.html', `name="bakry-app-version" content="${version}"`, 'HTML release meta'],
    ['sw.js', `const MIGRATION_RELEASE = '${displayVersion}'`, 'stable service-worker migration version'],
    ['js/data/sqlite-runtime-bridge.js', `const VERSION = '${workerBuild}'`, 'browser SQLite bridge build'],
    ['js/data/sqlite-db.dedicated-worker.js', `const WORKER_BUILD_VERSION = '${workerBuild}'`, 'Dedicated Worker build'],
    ['js/data/sqlite-db.dedicated-worker.js', `const CACHE_NAME = '${expectedRuntimeCache}'`, 'Dedicated Worker runtime cache'],
    ['js/data/sqlite-desktop-runtime-bridge.js', `version: '${workerBuild}-native'`, 'native desktop bridge build'],
    ['desktop/backend/native_sqlite.py', `"workerVersion": "${workerBuild}-native"`, 'native SQLite service build'],
    ['setup/BakryERP.iss', `#define AppVersion "${version}.${build.slice(1)}${hotfixNumber}"`, 'Windows installer version'],
    ['.github/workflows/build-windows-exe.yml', `V${version}-${manifest.release}`, 'Windows x64 artifact identity'],
    ['.github/workflows/build-windows7-exe.yml', `V${version}-${manifest.release}`, 'Windows 7 artifact identity'],
  ];
  for (const [relative, expected, label] of requiredReferences) {
    const sourcePath = path.join(ROOT, relative);
    if (!fs.existsSync(sourcePath)) fail(`Required release reference file is missing: ${relative}`);
    const source = fs.readFileSync(sourcePath, 'utf8');
    if (!source.includes(expected)) fail(`${label} is not aligned with ${displayVersion} (${manifest.release}): ${relative}`);
  }

  // Cache keys in the release manifest are part of the same version contract.
  const allowedCacheBuilds = new Set([workerBuild, `${workerBuild}-hf${revision || 0}`]);
  const staleManifestQueries = (manifest.assets?.resources || []).map(entry => {
    const parsed = new URL(String(entry.url), 'https://bakry.invalid/');
    return parsed.searchParams.has('v') ? parsed.searchParams.get('v') : null;
  }).filter(value => value !== null && !allowedCacheBuilds.has(value));
  if (staleManifestQueries.length) {
    fail(`release.json contains cache-busting versions other than ${workerBuild}: ${[...new Set(staleManifestQueries)].join(', ')}`);
  }

  // Every versioned entry point must request the same current cache-busting build.
  for (const relative of ['index.html', 'manifest.webmanifest']) {
    const source = fs.readFileSync(path.join(ROOT, relative), 'utf8');
    const versionedQueries = [...source.matchAll(/[?&]v=([^"'&\s]+)/g)].map(match => match[1]);
    const stale = versionedQueries.filter(value => !allowedCacheBuilds.has(value));
    if (stale.length) fail(`${relative} contains cache-busting versions other than ${workerBuild}: ${[...new Set(stale)].join(', ')}`);
  }
}

function run() {
  const original = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const manifest = JSON.parse(original);
  validateIdentity(manifest);
  validateCentralReleaseReferences(manifest);
  const normalized = normalizeResources(manifest.assets?.resources);
  manifest.assets.resources = normalized.resources;
  manifest.assets.resourceCount = normalized.resources.length;
  validateIdentity(manifest);
  validateCentralReleaseReferences(manifest);

  if (mode === 'write') {
    const tempPath = `${MANIFEST_PATH}.tmp`;
    fs.writeFileSync(tempPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    fs.renameSync(tempPath, MANIFEST_PATH);
  } else if (normalized.duplicateUrls.length) {
    fail(`Found ${normalized.duplicateUrls.length} duplicate resource URL(s): ${normalized.duplicateUrls.join(', ')}`);
  }

  console.log(`[release-manifest] ${mode === 'write' ? 'Prepared' : 'Validated'} ${manifest.displayVersion} (${manifest.release})`);
  console.log(`[release-manifest] resources=${manifest.assets.resourceCount}; duplicateUrlsRemoved=${normalized.duplicateUrls.length}; hashesRefreshed=${normalized.hashChanges}`);
  console.log('[release-manifest] all resource paths exist and SHA-256 values match.');
}

try { run(); }
catch (error) { console.error(error.message || error); process.exitCode = 1; }
