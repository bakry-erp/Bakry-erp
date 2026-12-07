/* Dedicated registration for /Bakry-erp/owner-app/. Never reload-loop under the ERP root worker. */
(() => {
  'use strict';
  if (!('serviceWorker' in navigator) || location.protocol !== 'https:') return;
  const expected = new URL('./sw.js', location.href).href;
  const isOwnerController = () => navigator.serviceWorker.controller?.scriptURL === expected;
  const waitForController = (timeoutMs=10000) => new Promise(resolve => {
    if (isOwnerController()) return resolve(true);
    let settled=false;
    const finish=value=>{if(settled)return;settled=true;clearTimeout(timer);navigator.serviceWorker.removeEventListener('controllerchange',onChange);resolve(value);};
    const onChange=()=>{if(isOwnerController())finish(true);};
    const timer=setTimeout(()=>finish(isOwnerController()),timeoutMs);
    navigator.serviceWorker.addEventListener('controllerchange',onChange);
    onChange();
  });
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      await registration.update().catch(() => {});
      if (registration.installing) {
        await new Promise(resolve => {
          const worker=registration.installing;
          if(!worker)return resolve();
          const done=()=>{if(worker.state==='activated'||worker.state==='redundant')resolve();};
          worker.addEventListener('statechange',done);done();
        });
      }
      const controlled=await waitForController();
      if(!controlled) console.warn('Bakry License Manager: scoped worker is registered but has not taken control yet. No automatic reload was performed.');
    } catch (error) {
      console.warn('Bakry License Manager service worker registration failed:', error?.message || error);
    }
  }, { once:true });
})();
