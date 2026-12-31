/* Bakry ERP V9.4.21 R6.5 HF65 — explicit Primary device management UI. */
(function () {
  const AppRef = window.App = window.App || {};
  AppRef.DeviceManagement = {
    refreshPrimaryPanel() {
      const card = document.getElementById('primary-device-settings-card');
      const status = document.getElementById('primary-device-current-status');
      const button = document.getElementById('primary-device-claim-button');
      if (!card || !status || !button) return;
      const sync = window.CloudSync;
      const isAdmin = Boolean(sync?.isActive?.() && sync.user?.role === 'admin');
      card.hidden = !isAdmin;
      if (!isAdmin) return;
      if (sync.isPrimaryDevice()) {
        status.textContent = 'هذا الجهاز هو الجهاز الأساسي الحالي للمنشأة.';
        button.disabled = true;
        button.innerHTML = '<i class="fa-solid fa-circle-check"></i> هذا الجهاز معتمد بالفعل';
      } else {
        status.textContent = 'هذا الجهاز Secondary (سحابي فقط). لا يوجد تعيين تلقائي للجهاز الأساسي.';
        button.disabled = !sync.initialSyncReady;
        button.innerHTML = '<i class="fa-solid fa-shield-halved"></i> اعتماد هذا الجهاز كالجهاز الأساسي';
      }
    },
    async claimCurrentDevice() {
      const sync = window.CloudSync;
      if (!sync?.isActive?.() || sync.user?.role !== 'admin') {
        window.alert('اعتماد الجهاز الأساسي متاح لمدير المنشأة المسجل سحابيًا فقط.');
        return false;
      }
      try {
        const result = await sync.claimPrimaryDevice();
        this.refreshPrimaryPanel();
        return result;
      } catch (error) {
        window.alert(error?.message || 'تعذر اعتماد الجهاز الأساسي. لم يتم تغيير الجلسة.');
        return false;
      }
    }
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => AppRef.DeviceManagement.refreshPrimaryPanel(), { once: true });
  } else {
    AppRef.DeviceManagement.refreshPrimaryPanel();
  }
})();
