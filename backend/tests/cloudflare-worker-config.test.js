import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const backend = path.resolve(root, '..');
const worker = await readFile(path.join(backend, 'cloudflare-worker.js'), 'utf8');
const config = await readFile(path.join(backend, 'wrangler.jsonc'), 'utf8');
const packageJson = JSON.parse(await readFile(path.join(backend, 'package.json'), 'utf8'));

test('Cloudflare Worker reuses the existing Express application through httpServerHandler', () => {
  assert.match(worker, /createApp\(\{ pool, env: appEnv \}\)/);
  assert.match(worker, /httpServerHandler\(\{ port: PORT \}\)/);
  assert.match(worker, /env\.HYPERDRIVE\?\.connectionString/);
  assert.match(worker, /BAKRY_BACKUPS: env\.BAKRY_BACKUPS/);
});

test('Wrangler config binds Neon Hyperdrive and private R2 storage', () => {
  assert.match(config, /"binding": "HYPERDRIVE"/);
  assert.match(config, /"binding": "BAKRY_BACKUPS"/);
  assert.match(config, /"bucket_name": "bakry-erp-backups"/);
  assert.match(config, /REPLACE_WITH_CLOUDFLARE_HYPERDRIVE_ID/);
});

test('Cloudflare deploy dependencies use a Hyperdrive-compatible pg version', () => {
  assert.match(packageJson.dependencies.pg, /^\^8\.16\.3$/);
  assert.equal(packageJson.devDependencies.wrangler, '4.158.0');
});
