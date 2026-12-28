// Each database opens on first use. The notification worker only needs the action queue.
export function database(name, initialize) {
  let opening;
  function open() {
    opening ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => initialize(request.result);
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = db.onclose = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      opening = null;
      throw error;
    });
    return opening;
  }

  // Report a successful write only after the transaction commits.
  return async (names, mode, operation) => {
    const db = await open();
    const tx = db.transaction(names, mode);
    const finished = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('The device could not save that change.'));
    });
    try {
      const result = Promise.resolve().then(() => operation((store) => tx.objectStore(store)));
      return (await Promise.all([result, finished]))[0];
    } catch (error) {
      try { tx.abort(); } catch { /* Already closed. */ }
      if (error.name === 'QuotaExceededError') {
        throw new Error('Not enough space on this device. Free some space and try again.');
      }
      throw error;
    }
  };
}

export function read(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const queue = database('daymark-alert-actions', (db) => {
  db.createObjectStore('done', { keyPath: 'key' });
});

export function rememberTaskDone(detail) {
  const { series, id, date } = detail || {};
  if (typeof series !== 'string' || !series || typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) ||
      typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return Promise.resolve();
  return queue('done', 'readwrite', (store) => {
    store('done').put({ series, id, date, key: series + '/' + id + '/' + date });
  });
}

export const pendingTaskActions = () => queue('done', 'readonly', (store) => read(store('done').getAll()));
export const forgetTaskAction = (key) => queue('done', 'readwrite', (store) => { store('done').delete(key); });
