/* Deprecated V9.3.63 compatibility stub. OPFS is now opened by a DedicatedWorker created by the page. */
self.onconnect = event => {
  const port = event.ports[0];
  port.postMessage({
    requestId: null,
    ok: false,
    error: {
      name: 'NotSupportedError',
      message: 'منسق SharedWorker القديم متوقف في V9.3.62. استخدم جسر Dedicated Worker المباشر مع Web Locks.'
    }
  });
  port.close();
};
