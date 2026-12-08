/**
 * Offline support for the POS terminal.
 *
 * The terminal keeps a snapshot of the catalog/settings so it can still be
 * used when the network drops, and queues completed sales in IndexedDB with
 * their idempotency key. When the connection returns, queued sales are sent
 * through /pos/sales/sync, which is safe to retry: the server de-duplicates by
 * idempotency key and never deducts stock or records revenue twice.
 *
 * Nothing here invents a sale: a queued sale is a real cash/card tender the
 * cashier already took, waiting for the server to acknowledge it. Stock is
 * re-validated by the server on sync, and conflicts are surfaced to the user.
 */

const DB_NAME = 'mybiz-pos';
const DB_VERSION = 1;
const QUEUE_STORE = 'salesQueue';
const CACHE_STORE = 'posCache';
const BOOTSTRAP_KEY = 'bootstrap';
const bootstrapKey = (businessId) =>
  businessId ? `${BOOTSTRAP_KEY}:${businessId}` : BOOTSTRAP_KEY;

let dbPromise = null;

const supported = () => typeof indexedDB !== 'undefined';

function openDb() {
  if (!supported()) return Promise.reject(new Error('Offline storage is unavailable in this browser'));
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(QUEUE_STORE)) {
        const queue = db.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
        queue.createIndex('queuedAt', 'queuedAt');
      }
      if (!db.objectStoreNames.contains(CACHE_STORE)) {
        db.createObjectStore(CACHE_STORE, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error('Could not open offline storage'));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error('Offline storage is locked by another tab'));
    };
  });

  return dbPromise;
}

function run(storeName, mode, operation) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        let result;
        try {
          result = operation(store);
        } catch (error) {
          reject(error);
          return;
        }
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error || new Error('Offline storage write aborted'));
      })
  );
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function isOfflineError(error) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!error) return false;
  if (error.code === 'ERR_NETWORK' || error.code === 'ECONNABORTED') return true;
  return !error.response;
}

export async function cacheBootstrap(data, businessId) {
  if (!data) return;
  const snapshot = {
    key: bootstrapKey(businessId),
    cachedAt: new Date().toISOString(),
    data: {
      business: data.business,
      settings: data.settings,
      permissions: data.permissions,
      mpesaConfigured: data.mpesaConfigured,
      products: data.products || [],
      categories: data.categories || [],
      locations: data.locations || [],
      registers: data.registers || [],
      openSessions: data.openSessions || [],
      customerCount: data.customerCount,
      serverTime: data.serverTime,
    },
  };
  await run(CACHE_STORE, 'readwrite', (store) => store.put(snapshot));
  return snapshot;
}

export async function readBootstrapCache(businessId) {
  try {
    const db = await openDb();
    const transaction = db.transaction(CACHE_STORE, 'readonly');
    const record = await requestResult(
      transaction.objectStore(CACHE_STORE).get(bootstrapKey(businessId))
    );
    return record || null;
  } catch (error) {
    console.warn('POS offline cache unavailable:', error.message);
    return null;
  }
}

export async function queueSale(payload) {
  const id = payload.idempotencyKey || crypto.randomUUID();
  const record = {
    id,
    payload: { ...payload, idempotencyKey: id, offlineId: payload.offlineId || id },
    queuedAt: new Date().toISOString(),
    attempts: 0,
    lastError: null,
  };
  await run(QUEUE_STORE, 'readwrite', (store) => store.put(record));
  return record;
}

export async function listQueuedSales() {
  try {
    const db = await openDb();
    const transaction = db.transaction(QUEUE_STORE, 'readonly');
    const rows = await requestResult(transaction.objectStore(QUEUE_STORE).getAll());
    return (rows || []).sort((a, b) => String(a.queuedAt).localeCompare(String(b.queuedAt)));
  } catch (error) {
    console.warn('POS offline queue unavailable:', error.message);
    return [];
  }
}

export async function countQueuedSales() {
  return (await listQueuedSales()).length;
}

export async function removeQueuedSale(id) {
  await run(QUEUE_STORE, 'readwrite', (store) => store.delete(id));
}

export async function updateQueuedSale(id, patch) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(QUEUE_STORE, 'readwrite');
    const store = transaction.objectStore(QUEUE_STORE);
    const request = store.get(id);
    request.onsuccess = () => {
      if (request.result) store.put({ ...request.result, ...patch });
    };
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Offline storage write aborted'));
  });
}

/**
 * Sends every queued sale in one batch. The server returns one result per
 * sale, keyed by offlineId; acknowledged sales leave the queue, conflicts stay
 * with the server's explanation so a cashier can resolve them.
 */
export async function syncQueuedSales(api) {
  const queued = await listQueuedSales();
  if (queued.length === 0) {
    return { synced: 0, duplicates: 0, conflicts: 0, failed: 0, remaining: 0 };
  }

  const response = await api.post('/pos/sales/sync', {
    sales: queued.map((row) => row.payload),
  });

  const body = response.data || {};
  const byOfflineId = new Map();
  for (const result of body.results || []) {
    if (result.offlineId) byOfflineId.set(String(result.offlineId), result);
    if (result.idempotencyKey) byOfflineId.set(String(result.idempotencyKey), result);
  }

  let removed = 0;
  for (const row of queued) {
    const result = byOfflineId.get(String(row.id)) || byOfflineId.get(String(row.payload.idempotencyKey));
    if (result && (result.status === 'synced' || result.status === 'duplicate')) {
      await removeQueuedSale(row.id);
      removed += 1;
    } else if (result) {
      await updateQueuedSale(row.id, {
        attempts: (row.attempts || 0) + 1,
        lastError: result.message || result.code || 'The server rejected this sale',
        lastStatus: result.status,
      });
    }
  }

  return {
    synced: body.synced || 0,
    duplicates: body.duplicates || 0,
    conflicts: body.conflicts || 0,
    failed: body.failed || 0,
    removed,
    remaining: Math.max(queued.length - removed, 0),
  };
}
