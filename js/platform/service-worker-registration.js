(function () {
    if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
    window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }).then(function (registration) {
            return registration.update().catch(function () {});
        }).catch(function (error) {
            console.warn('Bakry ERP service worker registration failed:', error && error.message ? error.message : error);
        });
    }, { once: true });
})();
