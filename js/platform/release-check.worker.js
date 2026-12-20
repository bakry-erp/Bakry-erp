/* Isolated one-shot update discovery worker. It never downloads app assets. */
'use strict';
self.onmessage = async event => {
  const request = event.data || {};
  const timeoutMs = Math.max(1500, Math.min(5000, Number(request.timeoutMs) || 3500));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort('timeout'), timeoutMs);
  try {
    const url = new URL(String(request.url || ''), self.location.href);
    if (url.origin !== self.location.origin) throw new Error('مصدر بيان الإصدار غير مسموح.');
    const response = await fetch(url.href, {
      method: 'GET', cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
      headers: { Accept: 'application/json', 'X-Bakry-Background-Release-Check': '1' }
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const manifest = await response.json();
    if (!manifest || !/^\d+\.\d+\.\d+$/.test(String(manifest.version || '')) || !manifest.workerBuild) {
      throw new Error('بيان الإصدار غير صالح.');
    }
    self.postMessage({ ok: true, manifest });
  } catch (error) {
    self.postMessage({ ok: false, error: String(error?.message || error || 'unavailable') });
  } finally {
    clearTimeout(timer);
  }
};
