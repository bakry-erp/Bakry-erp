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

function run() {
  const original = fs.readFileSync(MANIFEST_PATH, 'utf8');
  const manifest = JSON.parse(original);
  validateIdentity(manifest);
  const normalized = normalizeResources(manifest.assets?.resources);
  manifest.assets.resources = normalized.resources;
  manifest.assets.resourceCount = normalized.resources.length;
  validateIdentity(manifest);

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
