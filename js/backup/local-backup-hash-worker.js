/* SHA-256 serializer worker: keeps large local backup hashing off the UI thread. */
'use strict';
const MAX_DIGEST_BYTES = 160 * 1024 * 1024;
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}
self.onmessage = async event => {
  try {
    if (event.data?.mode === 'serialize') {
      const json = JSON.stringify(event.data.payload);
      self.postMessage({ ok: true, json });
      return;
    }
    if (!self.crypto?.subtle || typeof TextEncoder === 'undefined') throw new Error('SHA-256 غير متاح داخل عامل النسخ.');
    const encoded = new TextEncoder().encode(canonical(event.data));
    if (encoded.byteLength > MAX_DIGEST_BYTES) throw new Error('حجم النسخة تجاوز حد الفحص الآمن الحالي.');
    const digest = await self.crypto.subtle.digest('SHA-256', encoded);
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    self.postMessage({ ok: true, hash });
  } catch (error) {
    self.postMessage({ ok: false, error: String(error?.message || error) });
  }
};
