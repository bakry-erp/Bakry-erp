/* Bakry ERP — privacy-safe client diagnostics for authentication and cloud startup.
   Stores bounded technical events only. Never stores passwords, tokens, usernames or tenant codes. */
(function (global) {
  'use strict';
  const doc = global.document;
  const surface = global.BAKRY_UI_SURFACE || 'browser';
  const storageKey = `bakry_login_diagnostics_v1_${surface}`;
  const MAX_EVENTS = 60;
  const allowed = new Set([
    'mode', 'stage', 'duration_ms', 'since_start_ms', 'http_status', 'error_code',
    'request_path', 'request_id', 'network_online', 'surface', 'platform',
    'browser', 'viewport_width', 'database', 'api_version', 'prewarm_result',
    'failure_stage', 'diagnostic_code',
    'conflict_type', 'store_name', 'record_id', 'local_revision', 'server_revision', 'pending_count',
    'conflict_type', 'store_name', 'record_id', 'local_revision', 'server_revision', 'pending_count'
  ]);
  let active = null;
  let sequence = 0;

  function safeDetails(input = {}) {
    const out = {};
    for (const [key, value] of Object.entries(input || {})) {
      if (!allowed.has(key) || value === undefined || value === null) continue;
      if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
      else out[key] = String(value).slice(0, 140);
    }
    return out;
  }
  function read() {
    try {
      const parsed = JSON.parse(global.localStorage.getItem(storageKey) || '[]');
      return Array.isArray(parsed) ? parsed.slice(-MAX_EVENTS) : [];
    } catch (_) { return []; }
  }
  function record(event, details = {}) {
    const events = read();
    events.push({ at: new Date().toISOString(), event: String(event).slice(0, 48), ...safeDetails(details) });
    try { global.localStorage.setItem(storageKey, JSON.stringify(events.slice(-MAX_EVENTS))); } catch (_) {}
    return events.length;
  }
  function environment() {
    const ua = String(global.navigator?.userAgent || '');
    const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'unknown';
    return {
      surface,
      platform: String(global.navigator?.userAgentData?.platform || global.navigator?.platform || 'unknown').slice(0, 48),
      browser,
      viewport_width: Number(global.innerWidth || global.screen?.width || 0),
      network_online: Boolean(global.navigator?.onLine)
    };
  }
  function start(mode) {
    active = { id: ++sequence, startedAt: Date.now(), lastAt: Date.now(), stage: 'started' };
    record('login_started', { mode, ...environment() });
  }
  function stage(name, details = {}) {
    const now = Date.now();
    const elapsed = active ? Math.max(0, now - active.lastAt) : undefined;
    if (active) { active.stage = String(name); active.lastAt = now; }
    record('login_stage', { stage: name, duration_ms: elapsed, since_start_ms: active ? Math.max(0, now - active.startedAt) : undefined, ...details });
  }
  function finish(success, error, details = {}) {
    const now = Date.now();
    const payload = {
      ...details,
      stage: details.stage || active?.stage || 'unknown',
      duration_ms: active ? Math.max(0, now - active.startedAt) : undefined,
      error_code: error?.payload?.error || error?.code || error?.name || (error ? 'unknown_error' : undefined),
      http_status: error?.status,
      request_path: error?.path,
      request_id: error?.requestId || error?.payload?.request_id,
      ...(!success ? environment() : {})
    };
    record(success ? 'login_succeeded' : 'login_failed', payload);
    active = null;
  }
  function report() {
    return {
      product: 'Bakry ERP',
      report_version: 2,
      generated_at: new Date().toISOString(),
      surface,
      privacy: 'لا يتضمن كلمات مرور أو رموز جلسات أو أسماء مستخدمين أو أكواد منشآت.',
      events: read()
    };
  }
  function download() {
    try {
      const blob = new Blob([JSON.stringify(report(), null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = doc.createElement('a');
      link.href = url;
      link.download = `Bakry_Login_Diagnostics_${surface}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
      link.hidden = true;
      doc.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      return true;
    } catch (error) {
      console.warn('Bakry diagnostics export failed:', error?.name || 'Error');
      return false;
    }
  }
  function attachDownloadButton(container) {
    if (!container || !doc?.createElement) return;
    container.querySelector?.('[data-bakry-diagnostics-download]')?.remove();
    const button = doc.createElement('button');
    button.type = 'button';
    button.dataset.bakryDiagnosticsDownload = 'true';
    button.textContent = 'تنزيل تقرير تشخيص الدخول';
    button.style.cssText = 'display:block;margin:9px auto 0;padding:7px 12px;border:1px solid rgba(148,163,184,.45);border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer;';
    button.addEventListener('click', download);
    container.appendChild(button);
  }
  global.BakryLoginDiagnostics = { start, stage, finish, record, report, download, attachDownloadButton, storageKey };
})(window);
