#!/usr/bin/env node
/**
 * Offline Bakry ERP local-license issuer.
 * Keep the P-256 private key outside the customer application and do not distribute it.
 * The generated key is bound to the Installation ID displayed by the target local app.
 */
import { readFile } from 'node:fs/promises';
import { createSign, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

function parseArgs(args) {
  const out = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const key = arg.slice(2);
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`Missing value for --${key}`);
    out[key] = value; i += 1;
  }
  return out;
}
function addMonthsClamped(date, months) {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}
function addDays(date, days) { return new Date(date.getTime() + days * 86400000); }

try {
  const args = parseArgs(process.argv.slice(2));
  const keyPath = args.key && resolve(args.key);
  const installationId = String(args['installation-id'] || '').trim();
  const deviceFingerprint = String(args['device-fingerprint'] || '').trim().toLowerCase();
  const plan = String(args.plan || '').trim().toLowerCase();
  if (!keyPath || !installationId || !deviceFingerprint || !plan) {
    throw new Error('Usage: node tools/issue-local-license.mjs --key /secure/private.pem --installation-id <UUID> --device-fingerprint <SHA256> --plan permanent|annual|semiannual|quarterly|custom [--months N | --days N]');
  }
  if (!/^[0-9a-f-]{36}$/i.test(installationId)) throw new Error('Installation ID must be a UUID copied from the local activation screen.');
  if (!/^[a-f0-9]{64}$/.test(deviceFingerprint)) throw new Error('Device fingerprint must be a 64-character SHA-256 digest copied from the Windows activation screen.');
  const privateKey = await readFile(keyPath, 'utf8');
  const now = new Date();
  let expiresAt = null;
  let planLabel;
  if (plan === 'permanent') planLabel = 'دائم';
  else if (plan === 'annual') { expiresAt = addMonthsClamped(now, 12); planLabel = 'سنوي'; }
  else if (plan === 'semiannual') { expiresAt = addMonthsClamped(now, 6); planLabel = 'نصف سنوي'; }
  else if (plan === 'quarterly') { expiresAt = addMonthsClamped(now, 3); planLabel = 'ربع سنوي'; }
  else if (plan === 'custom') {
    if (args.months) {
      const months = Number(args.months);
      if (!Number.isInteger(months) || months < 1 || months > 120) throw new Error('--months must be an integer from 1 to 120.');
      expiresAt = addMonthsClamped(now, months); planLabel = `مدة مخصصة (${months} شهر)`;
    } else if (args.days) {
      const days = Number(args.days);
      if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('--days must be an integer from 1 to 3650.');
      expiresAt = addDays(now, days); planLabel = `مدة مخصصة (${days} يوم)`;
    } else throw new Error('For --plan custom, supply --months N or --days N.');
  } else throw new Error('Unsupported plan.');

  const payload = {
    app: 'bakry-erp-local', version: 1, licenseId: randomUUID(), installationId, deviceFingerprint,
    plan, planLabel, issuedAt: now.toISOString(), expiresAt: expiresAt ? expiresAt.toISOString() : null,
    nonce: randomUUID(), features: ['local-business-write', 'local-password-management']
  };
  const payloadPart = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signer = createSign('SHA256');
  signer.update(payloadPart, 'utf8'); signer.end();
  const signature = signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  process.stdout.write(`\n${['BKRY1', payloadPart, signature].join('.')}\n\n`);
  process.stderr.write(`Issued ${planLabel}; license ${payload.licenseId}; expires ${payload.expiresAt || 'never'}.\n`);
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
}
