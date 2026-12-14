/* Shared cloud-session lifecycle across same-origin tabs and installed PWA. */
(() => {
  'use strict';
  const IDLE_TIMEOUT_MS = 60 * 60 * 1000;
  const ACTIVITY_KEY = 'bakry_cloud_last_activity_v1';
  const TENANT_KEY = 'bakry_cloud_session_tenant_id';
  const CHANNEL_NAME = 'bakry-cloud-session-v1';
  const HEARTBEAT_MS = 2 * 60 * 1000;
  const WATCHDOG_MS = 10 * 1000;

  const coordinator = {
    started: false,
    expired: false,
    channel: null,
    lastActivityAt: 0,
    lastPersistAt: 0,
    lastHeartbeatAt: 0,
    watchdog: null,
    heartbeatTimer: null,
    _boundActivity: null,
    _boundStorage: null,
    _boundVisibility: null,

    getTenantId() {
      try { return String(localStorage.getItem(TENANT_KEY) || '').trim().toLowerCase(); }
      catch (_) { return ''; }
    },
    hasSharedCloudSessionHint() {
      const id = this.getTenantId();
      return /^[0-9a-f-]{36}$/.test(id);
    },
    readLastActivity() {
      let value = 0;
      try { value = Number(localStorage.getItem(ACTIVITY_KEY)) || 0; } catch (_) {}
      return value;
    },
    start() {
      if (this.started || !window.CloudSync?.isActive?.()) return false;
      const stored = this.readLastActivity();
      this.lastActivityAt = stored || Date.now();
      if (Date.now() - this.lastActivityAt >= IDLE_TIMEOUT_MS) {
        this.expire('idle');
        return false;
      }
      this.expired = false;
      this.started = true;
      try {
        if (typeof BroadcastChannel === 'function') {
          this.channel = new BroadcastChannel(CHANNEL_NAME);
          this.channel.onmessage = event => this.onMessage(event.data || {});
        }
      } catch (_) { this.channel = null; }

      this._boundActivity = () => this.recordActivity();
      ['pointerdown', 'keydown', 'touchstart', 'scroll', 'click'].forEach(type =>
        window.addEventListener(type, this._boundActivity, { passive: true, capture: true })
      );
      this._boundStorage = event => {
        if (event.key === ACTIVITY_KEY) {
          const value = Number(event.newValue) || 0;
          if (value > this.lastActivityAt) {
            this.lastActivityAt = value;
            this.scheduleWatchdog();
          }
        } else if (event.key === 'bakry_cloud_session_logout_v1' && event.newValue) {
          this.applyRemoteLogout('logout');
        }
      };
      this._boundVisibility = () => {
        if (document.visibilityState === 'visible') this.checkIdle();
      };
      window.addEventListener('storage', this._boundStorage);
      document.addEventListener('visibilitychange', this._boundVisibility);
      this.watchdog = setInterval(() => this.checkIdle(), WATCHDOG_MS);
      this.heartbeatTimer = setInterval(() => this.sendHeartbeat(), HEARTBEAT_MS);
      this.scheduleWatchdog();
      return true;
    },
    stop() {
      if (!this.started) return;
      this.started = false;
      clearInterval(this.watchdog);
      clearInterval(this.heartbeatTimer);
      this.watchdog = this.heartbeatTimer = null;
      if (this._boundActivity) {
        ['pointerdown', 'keydown', 'touchstart', 'scroll', 'click'].forEach(type =>
          window.removeEventListener(type, this._boundActivity, true)
        );
      }
      if (this._boundStorage) window.removeEventListener('storage', this._boundStorage);
      if (this._boundVisibility) document.removeEventListener('visibilitychange', this._boundVisibility);
      this._boundActivity = this._boundStorage = this._boundVisibility = null;
      try { this.channel?.close(); } catch (_) {}
      this.channel = null;
    },
    onMessage(message) {
      if (message.type === 'activity') {
        const value = Number(message.at) || 0;
        if (value > this.lastActivityAt) {
          this.lastActivityAt = value;
          this.scheduleWatchdog();
        }
      } else if (message.type === 'logout' || message.type === 'idle-expired') {
        this.applyRemoteLogout(message.type);
      }
    },
    recordActivity() {
      if (!this.started || this.expired || document.visibilityState === 'hidden') return;
      const now = Date.now();
      this.lastActivityAt = now;
      if (now - this.lastPersistAt >= 2500) {
        this.lastPersistAt = now;
        try { localStorage.setItem(ACTIVITY_KEY, String(now)); } catch (_) {}
        window.CloudSync && MotoDB.putMeta('cloud_session_last_activity_at', now).catch(() => {});
        try { this.channel?.postMessage({ type: 'activity', at: now }); } catch (_) {}
      }
      this.scheduleWatchdog();
    },
    scheduleWatchdog() {
      if (!this.started) return;
      const remaining = Math.max(0, IDLE_TIMEOUT_MS - (Date.now() - this.lastActivityAt));
      if (remaining <= 0) this.expire('idle');
    },
    checkIdle() {
      if (!this.started || this.expired) return;
      const shared = this.readLastActivity();
      if (shared > this.lastActivityAt) this.lastActivityAt = shared;
      if (Date.now() - this.lastActivityAt >= IDLE_TIMEOUT_MS) this.expire('idle');
    },
    async sendHeartbeat() {
      if (!this.started || this.expired || !window.CloudSync?.isActive?.() || !navigator.onLine) return;
      const now = Date.now();
      const shared = this.readLastActivity();
      if (shared > this.lastActivityAt) this.lastActivityAt = shared;
      if (now - this.lastActivityAt >= IDLE_TIMEOUT_MS || now - this.lastActivityAt > HEARTBEAT_MS * 2) return;
      if (document.visibilityState === 'hidden' && now - this.lastHeartbeatAt < HEARTBEAT_MS * 2) return;
      if (now - this.lastHeartbeatAt < HEARTBEAT_MS - 5000) return;
      this.lastHeartbeatAt = now;
      try {
        await CloudSync.request('/api/auth/tenant-activity', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', timeoutMs: 10000
        });
        const sharedSession = await MotoDB.getMeta('cloud_shared_session_v1').catch(() => null);
        if (sharedSession) {
          sharedSession.lastActivityAt = this.lastActivityAt;
          await MotoDB.putMeta('cloud_shared_session_v1', sharedSession).catch(() => {});
        }
      } catch (error) {
        if (error?.payload?.error === 'tenant_idle_timeout' || error?.payload?.error === 'tenant_session_invalid') {
          await this.expire('idle');
        } else {
          console.warn('Bakry session activity heartbeat failed:', error?.message || error);
        }
      }
    },
    async clearSharedCredentials() {
      try {
        await MotoDB.deleteMeta('cloud_refresh_token');
        await MotoDB.deleteMeta('cloud_refresh_saved_at');
        await MotoDB.deleteMeta('cloud_shared_session_v1');
        await MotoDB.deleteMeta('cloud_session_last_activity_at');
      } catch (error) {
        console.warn('تعذر مسح بيانات اعتماد الجلسة المحلية:', error?.message || error);
      }
      try {
        localStorage.removeItem(TENANT_KEY);
        localStorage.removeItem(ACTIVITY_KEY);
        localStorage.removeItem('bakry_cloud_session_logout_v1');
      } catch (_) {}
      try { localStorage.removeItem('bakry_local_shared_session_v1'); } catch (_) {}
      sessionStorage.removeItem('bakry_tenant_token');
      sessionStorage.removeItem('motomax_session');
      sessionStorage.removeItem('bakry_cloud_restore_retry_required');
    },
    showLogin(message) {
      try { CloudSync.stop(); } catch (_) {}
      document.documentElement.classList.remove('bakry-authenticated', 'bakry-auth-pending');
      document.documentElement.removeAttribute('data-auth-restore');
      const wrapper = document.getElementById('app-wrapper');
      if (wrapper) wrapper.setAttribute('aria-hidden', 'true');
      const overlay = document.getElementById('login-overlay');
      if (overlay) overlay.style.display = 'flex';
      const hint = document.getElementById('login-hint');
      if (hint && message) { hint.textContent = message; hint.style.display = 'block'; }
    },
    async expire(reason = 'idle', { broadcast = true } = {}) {
      if (this.expired) return;
      this.expired = true;
      if (broadcast) {
        try { this.channel?.postMessage({ type: reason === 'idle' ? 'idle-expired' : 'logout', at: Date.now() }); } catch (_) {}
        try { localStorage.setItem('bakry_cloud_session_logout_v1', String(Date.now())); } catch (_) {}
      }
      // Revoke the server-side refresh session on an explicit user logout. Idle
      // expiry is already enforced by requireTenant/tenant-refresh and must still
      // complete locally even when the network is unavailable.
      if (reason === 'logout' && window.CloudSync?.isActive?.()) {
        try {
          await window.CloudSync.request('/api/auth/tenant-logout', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', timeoutMs: 5000
          });
        } catch (error) {
          console.warn('تعذر إبطال الجلسة على الخادم أثناء تسجيل الخروج:', error?.message || error);
        }
      }
      this.stop();
      await this.clearSharedCredentials();
      this.showLogin(reason === 'idle' ? 'انتهت الجلسة بعد ساعة من عدم النشاط. سجّل الدخول مرة أخرى لحماية بياناتك.' : 'تم تسجيل الخروج من الجلسة المشتركة.');
    },
    async applyRemoteLogout(reason = 'logout') {
      if (this.expired) return;
      this.expired = true;
      this.stop();
      await this.clearSharedCredentials();
      this.showLogin(reason === 'idle-expired' ? 'انتهت الجلسة بعد ساعة من عدم النشاط. سجّل الدخول مرة أخرى.' : 'تم تسجيل الخروج من جلسة أخرى.');
    },
    async logoutSharedSession() { return this.expire('logout', { broadcast: true }); }
  };
  window.BakryAuthSessionCoordinator = coordinator;
})();
