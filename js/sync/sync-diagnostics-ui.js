/* Adds a non-invasive read-only sync diagnostics action to the existing sync badge. */
(() => {
  let observer = null;
  let attachedBadge = null;

  function addButton() {
    const badge = document.getElementById('dashboard-cloud-status');
    if (!badge || !window.BakrySyncAudit) return;
    if (attachedBadge !== badge) {
      observer?.disconnect();
      attachedBadge = badge;
      observer = new MutationObserver(() => ensureButton());
      observer.observe(badge, { childList: true, subtree: true });
    }
    ensureButton();
  }

  function ensureButton() {
    if (!attachedBadge || attachedBadge.querySelector('[data-bakry-sync-audit]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.bakrySyncAudit = '1';
    button.textContent = 'تنزيل تقرير فحص المزامنة';
    button.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;margin:8px 4px 2px;padding:8px 12px;border:1px solid var(--border-color,#ccd3df);border-radius:9px;background:var(--card-bg,#fff);color:var(--text-color,#263244);font:inherit;font-size:13px;font-weight:700;cursor:pointer;max-width:100%;';
    button.addEventListener('click', async () => {
      const original = button.textContent;
      button.disabled = true;
      button.textContent = 'جارٍ فحص طابور المزامنة محليًا…';
      try {
        const report = await window.BakrySyncAudit.collect();
        const filename = window.BakrySyncAudit.download(report);
        button.textContent = `تم تنزيل التقرير: ${report.outbox.total} معلّق / ${report.conflicts.total} تعارض`;
        button.title = filename;
      } catch (error) {
        console.error('Bakry sync audit failed:', error);
        button.textContent = 'تعذر إنشاء التقرير؛ لم تتغير البيانات';
        button.title = String(error?.message || error);
      } finally {
        setTimeout(() => { if (button.isConnected) button.textContent = original; button.disabled = false; }, 7000);
      }
    });
    attachedBadge.appendChild(button);
  }

  function start() {
    addButton();
    if (!document.getElementById('dashboard-cloud-status')) {
      const bodyObserver = new MutationObserver(() => addButton());
      bodyObserver.observe(document.body, { childList: true, subtree: true });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
