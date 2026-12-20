/* Shared Smart Processing Engine. Stage 5B uses it in isolation; legacy JSON import is intentionally not wired to this module. */
(() => {
  'use strict';

  class ProcessingPause extends Error {
    constructor(message = 'تم إيقاف المعالجة عند نقطة آمنة مع حفظ نقطة الاستكمال.') {
      super(message);
      this.name = 'ProcessingPause';
    }
  }

  function estimateBatchSize(environment = {}) {
    const memory = Number(environment.deviceMemory || globalThis.navigator?.deviceMemory || 4);
    const cores = Number(environment.hardwareConcurrency || globalThis.navigator?.hardwareConcurrency || 4);
    if (memory <= 2 || cores <= 2) return 48;
    if (memory <= 4 || cores <= 4) return 80;
    if (memory <= 8 || cores <= 8) return 144;
    return 240;
  }

  function nextBatchSize(current, elapsedMs, limits = {}, estimatedBytes = 0) {
    const min = Number(limits.minBatchSize || 32);
    const max = Number(limits.maxBatchSize || 384);
    const target = Number(limits.targetMs || 45);
    const targetBytes = Number(limits.targetBatchBytes || 1024 * 1024);
    let next = current;
    if (elapsedMs > target * 1.8) next = Math.max(min, Math.floor(current * 0.7));
    else if (elapsedMs < target * 0.55) next = Math.min(max, Math.max(current + 8, Math.ceil(current * 1.2)));
    if (estimatedBytes > targetBytes * 1.4) next = Math.max(min, Math.floor(next * Math.sqrt((targetBytes * 1.1) / estimatedBytes)));
    else if (estimatedBytes > 0 && estimatedBytes < targetBytes * 0.45 && elapsedMs < target) next = Math.min(max, Math.ceil(next * 1.12));
    return Math.min(max, Math.max(min, next));
  }

  function formatDuration(milliseconds) {
    if (!Number.isFinite(milliseconds) || milliseconds < 0) return 'يُحسب';
    const seconds = Math.ceil(milliseconds / 1000);
    if (seconds < 60) return `${seconds} ثانية`;
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return rest ? `${minutes} دقيقة و${rest} ثانية` : `${minutes} دقيقة`;
  }

  function yieldToEventLoop() {
    return new Promise(resolve => {
      if (typeof globalThis.requestIdleCallback === 'function') {
        globalThis.requestIdleCallback(() => resolve(), { timeout: 60 });
      } else {
        setTimeout(resolve, 0);
      }
    });
  }

  async function runBatches(options) {
    if (!options || typeof options.getBatch !== 'function' || typeof options.processBatch !== 'function') {
      throw new TypeError('Smart Processing Engine يحتاج getBatch وprocessBatch.');
    }
    const startedAt = Date.now();
    const state = options.state || {};
    const total = Math.max(0, Number(options.total || 0));
    let cursor = state.cursor ?? options.initialCursor ?? null;
    let processed = Math.max(0, Number(state.processed || options.initialProcessed || 0));
    let batchSize = Math.min(
      Number(options.maxBatchSize || 384),
      Math.max(Number(options.minBatchSize || 32), Number(state.batchSize || options.initialBatchSize || estimateBatchSize()))
    );
    let batchCount = Math.max(0, Number(state.batchCount || 0));
    let retries = Math.max(0, Number(state.retries || 0));
    let lastError = null;

    while (true) {
      if (options.shouldPause?.()) throw new ProcessingPause();
      const batch = await options.getBatch(cursor, batchSize);
      if (!batch || !Array.isArray(batch.items)) throw new TypeError('مصدر الدفعات أعاد نتيجة غير صالحة.');
      if (!batch.items.length) return { processed, total, batchCount, retries, batchSize, elapsedMs: Date.now() - startedAt, cursor, completed: true };

      const batchStarted = Date.now();
      let attempt = 0;
      let processResult = null;
      while (true) {
        try {
          processResult = await options.processBatch(batch.items, {
            cursor,
            nextCursor: batch.nextCursor,
            processedBefore: processed,
            batchOrdinal: batchCount + 1,
            batchSize,
            idempotencyKey: `${options.operationId || 'operation'}:${batchCount + 1}:${processed}`
          });
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          if (attempt >= Number(options.maxRetries ?? 1)) throw error;
          attempt += 1;
          retries += 1;
          await yieldToEventLoop();
        }
      }

      processed += batch.items.length;
      batchCount += 1;
      cursor = batch.nextCursor;
      const elapsed = Date.now() - batchStarted;
      const estimatedBytes = Math.max(0, Number(processResult?.estimatedBytes || 0));
      batchSize = nextBatchSize(batchSize, elapsed, options, estimatedBytes);
      const overallElapsed = Date.now() - startedAt;
      const rate = overallElapsed > 0 ? processed / (overallElapsed / 1000) : 0;
      const remaining = total > processed && rate > 0 ? ((total - processed) / rate) * 1000 : null;
      const progress = {
        processed,
        total,
        remaining: Math.max(0, total - processed),
        percent: total ? Math.min(100, Math.round((processed / total) * 1000) / 10) : 100,
        batchSize,
        batchCount,
        retries,
        estimatedBytes,
        elapsedMs: overallElapsed,
        eta: formatDuration(remaining),
        recordsPerSecond: Math.round(rate * 10) / 10
      };
      const nextState = { cursor, processed, batchSize, batchCount, retries };
      await options.onCheckpoint?.(nextState, progress);
      options.onProgress?.(progress);
      await yieldToEventLoop();
      if (options.shouldPause?.()) throw new ProcessingPause();
    }
  }

  window.BakrySmartProcessingEngine = Object.freeze({
    version: '1.0.0',
    estimateBatchSize,
    nextBatchSize,
    formatDuration,
    runBatches,
    ProcessingPause,
    yieldToEventLoop
  });
})();
