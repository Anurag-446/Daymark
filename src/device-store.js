import { DateTime } from 'luxon';
import { database, read } from './database.js';
import { supportedTimeZone } from './timezone.js';
import { occurrences } from './schedule.js';

const fileLimit = 12 * 1024 * 1024;
const stamp = () => new Date().toISOString();

const transact = database('daymark-device-workspace', (db) => {
  db.createObjectStore('reminders', { keyPath: 'id' });
  db.createObjectStore('documents', { keyPath: 'id' });
  const done = db.createObjectStore('completions', { keyPath: ['reminder_id', 'occurrence'] });
  done.createIndex('reminder', 'reminder_id');
});

export function getWorkspace() {
  return transact(['reminders', 'documents', 'completions'], 'readonly', async (store) => {
    const [reminders, files, completions] = await Promise.all([
      read(store('reminders').getAll()), read(store('documents').getAll()), read(store('completions').getAll()),
    ]);
    // Blob contents are read on demand. Keep only the file details in the UI.
    const documents = files.map(({ id, filename, size, uploaded_at }) => ({ id, filename, size, uploaded_at }))
      .sort((a, b) => b.uploaded_at.localeCompare(a.uploaded_at));
    return { reminders, documents, completions };
  });
}

async function clearCompletions(store, id) {
  const done = store('completions');
  const keys = await read(done.index('reminder').getAllKeys(id));
  for (const key of keys) done.delete(key);
}

const repeats = {
  task: ['once', 'daily'], subscription: ['once', 'monthly'], occasion: ['yearly'], travel: ['once'],
};
const clockTime = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function saveReminder(values, id) {
  const { category, date, recurrence, notes = '' } = values;
  const title = values.title.trim();
  const timezone = supportedTimeZone(values.timezone);
  const time = values.time.slice(0, 5);
  const alert_time = values.alert_time.slice(0, 5);
  const document_id = category === 'travel' ? values.document_id || null : null;
  if (!title || title.length > 120) throw new Error('Enter a title of up to 120 characters.');
  if (notes.length > 1000) throw new Error('Keep your notes under 1,001 characters.');
  if (!timezone) throw new Error('Choose a valid time zone.');
  if (!repeats[category]?.includes(recurrence)) throw new Error('Choose a valid repeat option.');
  if (DateTime.fromISO(date).toISODate() !== date || date < '1900-01-01' || date > '2200-12-31' ||
      !clockTime.test(time) || !clockTime.test(alert_time)) throw new Error('Choose a valid date and time.');

  return transact(['reminders', 'documents', 'completions'], 'readwrite', async (store) => {
    const reminders = store('reminders');
    const previous = id ? await read(reminders.get(id)) : null;
    if (id && !previous) throw new Error('This reminder has been deleted.');
    if (document_id && !await read(store('documents').getKey(document_id))) {
      throw new Error('This ticket has been deleted. Choose another file or select None.');
    }
    const sameSeries = previous && previous.date === date && previous.category === category &&
      previous.recurrence === recurrence;
    if (previous && !sameSeries) await clearCompletions(store, id);
    reminders.put({
      id: id || crypto.randomUUID(), title, category, date, time, alert_time, timezone, recurrence,
      document_id, notes, created_at: previous?.created_at || stamp(),
      series_id: sameSeries ? previous.series_id || previous.id : crypto.randomUUID(),
    });
  });
}

export function deleteReminder(id) {
  return transact(['reminders', 'completions'], 'readwrite', async (store) => {
    store('reminders').delete(id);
    await clearCompletions(store, id);
  });
}

export function setCompletion(reminder, date, done) {
  return transact(['reminders', 'completions'], 'readwrite', async (store) => {
    const current = await read(store('reminders').get(reminder.id));
    if (!current || (current.series_id || current.id) !== (reminder.series_id || reminder.id) ||
        !occurrences(current, date).includes(date)) {
      throw Object.assign(new Error('This occurrence is no longer scheduled.'), { obsolete: true });
    }
    const completions = store('completions');
    if (done) completions.put({ reminder_id: reminder.id, occurrence: date, completed_at: stamp() });
    else completions.delete([reminder.id, date]);
  });
}

async function classify(blob) {
  if (!blob.size) throw new Error('This file is empty.');
  if (blob.size > fileLimit) throw new Error('Choose a file no larger than 12 MB.');
  const signature = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const matches = (start, prefix) => prefix.every((value, index) => signature[start + index] === value);
  if (matches(0, [37, 80, 68, 70, 45])) return ['application/pdf', 'pdf'];
  if (matches(0, [137, 80, 78, 71, 13, 10, 26, 10])) return ['image/png', 'png'];
  if (matches(0, [255, 216, 255])) return ['image/jpeg', 'jpg'];
  if (matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80])) return ['image/webp', 'webp'];
  throw new Error('Choose a PDF, PNG, JPEG or WebP file.');
}

export async function saveDocument(blob) {
  const [media_type, extension] = await classify(blob);
  const base = (blob.name || 'Document').split(/[\\/]/).at(-1)
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 174) || 'Document';
  const suffix = base.split('.').at(-1).toLowerCase();
  const safeName = base.includes('.') && (suffix === extension || (extension === 'jpg' && suffix === 'jpeg')) ? base : base + '.' + extension;
  const file = {
    id: crypto.randomUUID(), filename: safeName, media_type, size: blob.size,
    uploaded_at: stamp(), content: blob.slice(0, blob.size, media_type),
  };
  await transact('documents', 'readwrite', (store) => { store('documents').add(file); });
}

export async function readDocument(file, signal) {
  signal?.throwIfAborted();
  const saved = await transact('documents', 'readonly', (store) => read(store('documents').get(file.id)));
  signal?.throwIfAborted();
  if (!saved) throw Object.assign(new Error('This document has been deleted.'), { status: 404 });
  if (saved.content?.size !== saved.size) throw new Error('This file is incomplete. Upload it again.');
  return saved.content;
}

export function deleteDocument(id) {
  return transact(['documents', 'reminders'], 'readwrite', async (store) => {
    store('documents').delete(id);
    const reminders = store('reminders');
    for (const item of await read(reminders.getAll())) {
      if (item.document_id === id) reminders.put({ ...item, document_id: null });
    }
  });
}
