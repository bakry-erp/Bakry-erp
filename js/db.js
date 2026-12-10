/* Compatibility facade: the SQLite-only MotoDB adapter is composed from focused modules. */
(function initializeMotoDBNamespace() {
  const db = window.MotoDB = window.MotoDB || {};
  db.dbName = db.dbName || 'bakry_erp_local';
  db.version = Math.max(Number(db.version) || 0, 8);
  db.stores = db.stores || ['customers','guarantors','suppliers','products','units','sales','installments','transactions','supplier_dues','audit_logs','branches','defaults','traffic','notifications','collection_notes','outgoing_records','purchases','purchase_items','sale_guarantors','cases_records'];
  db._modules = db._modules || Object.create(null);
  db.registerModule = function registerModule(name, methods) {
    if (!name || !methods || typeof methods !== 'object') throw new TypeError('Invalid MotoDB module registration.');
    Object.assign(this, methods);
    this._modules[name] = true;
  };
  db.assertReady = function assertReady() {
    const required = ['core','sync','records','backups'];
    const missing = required.filter(name => !this._modules[name]);
    if (missing.length) throw new Error('MotoDB modules are missing: ' + missing.join(', '));
    return true;
  };
  if (!('db' in db)) db.db = null;
  if (!('initPromise' in db)) db.initPromise = null;
  // Expose the legacy identifier for existing scripts and diagnostics.
  window.MotoDB = db;
})();
var MotoDB = window.MotoDB;
