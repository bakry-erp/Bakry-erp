/* Independent release identity for Bakry License Manager — V1.2.0. */
(() => {
  'use strict';
  const OWNER_RELEASE = 'V1.2.0';
  const meta = document.querySelector('meta[name="bakry-owner-app-version"]');
  if (meta) meta.content = OWNER_RELEASE.slice(1);
  document.documentElement.dataset.ownerReleaseVersion = OWNER_RELEASE;
  window.BakryOwnerRelease = Object.freeze({ version: OWNER_RELEASE, appId: 'bakry-license-manager' });
})();
