import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { alertMessage } from './schedule.js';
import { playBrowserAlarm } from './browser-alarm.js';
import workerUrl from './notification-worker.js?worker&url';

export const android = Capacitor.getPlatform() === 'android';
const actionTypeId = 'DAYMARK_REMINDER';
// Android retains a channel's sound after creation, including across app updates.
const channelId = 'daymark-system-alarms-v2';
const registryKey = 'daymark.nativeAlerts';
const getRegistry = () => JSON.parse(localStorage.getItem(registryKey) || '{}');
const launchedAt = Date.now();
let queue = Promise.resolve();
let registrationTask;
let browserAction;
let channelSetup;
const browserNotices = new Map();

function enqueue(operation) {
  const next = queue.then(operation);
  queue = next.catch(() => {});
  return next;
}

export async function notificationStatus() {
  if (android) return (await LocalNotifications.checkPermissions()).display;
  return typeof Notification === 'undefined' ? 'unavailable' : Notification.permission;
}

export async function enableNotifications() {
  return android ? (await LocalNotifications.requestPermissions()).display :
    typeof Notification === 'undefined' ? 'unavailable' : Notification.requestPermission();
}

export async function exactAlarmStatus() {
  if (!android) return null;
  return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm;
}

export async function openExactAlarmSettings() {
  if (android) return LocalNotifications.changeExactNotificationSetting();
}

export async function watchNotificationActions(handle) {
  if (!android) {
    browserAction = handle;
    const relay = (event) => {
      if (event.data?.type === 'daymark-alert-action') handle({ actionId: event.data.action });
    };
    navigator.serviceWorker?.addEventListener('message', relay);
    browserRegistration();
    return { remove: () => {
      navigator.serviceWorker?.removeEventListener('message', relay);
      browserAction = null;
    } };
  }
  return LocalNotifications.addListener('localNotificationActionPerformed', handle);
}

function prepareAndroidAlerts() {
  channelSetup ??= (async () => {
    await LocalNotifications.registerActionTypes({
      types: [{ id: actionTypeId, actions: [{ id: 'done', title: 'Task done', foreground: true }] }],
    });
    await LocalNotifications.createChannel({
      id: channelId, name: 'Reminder alarms', description: 'Alerts using your device’s default alarm sound',
      importance: 4, visibility: 0, vibration: true,
    });
  })().catch((error) => {
    channelSetup = null;
    throw error;
  });
  return channelSetup;
}

function browserRegistration() {
  if (!navigator.serviceWorker || !window.isSecureContext) return Promise.resolve(null);
  registrationTask ??= navigator.serviceWorker.register(workerUrl, { type: 'module' }).then(async (registration) => {
    const worker = registration.installing || registration.waiting;
    if (!registration.active && worker) {
      await new Promise((resolve) => {
        const finish = () => {
          clearTimeout(timeout);
          worker.removeEventListener('statechange', ready);
          resolve();
        };
        const ready = () => {
          if (worker.state === 'activated' || worker.state === 'redundant') finish();
        };
        const timeout = setTimeout(finish, 3000);
        worker.addEventListener('statechange', ready);
        ready();
      });
    }
    return registration.active ? registration : null;
  }).catch(() => null);
  return registrationTask;
}

async function syncBrowserAlerts(agenda, due, onAlarm) {
  const storageKey = 'daymark.browserAlerts';
  const delivered = new Set(JSON.parse(localStorage.getItem(storageKey) || '[]'));
  const fired = [];
  for (const { row, alert } of due) {
    const tag = row.key + '/' + alert.lead;
    if (alert.at.toMillis() < launchedAt || delivered.has(tag)) continue;
    delivered.add(tag);
    fired.push({ row, alert, tag });
  }
  if (fired.length) {
    localStorage.setItem(storageKey, JSON.stringify([...delivered].slice(-800)));
    onAlarm(fired[0].row.key);
    playBrowserAlarm().catch(() => {});
  }

  const active = new Set(agenda.filter((row) => !row.completed).map((row) => row.key));
  for (const [key, notices] of browserNotices) {
    if (active.has(key)) continue;
    for (const notice of notices) notice.close();
    browserNotices.delete(key);
  }
  if (await notificationStatus() !== 'granted') return;
  const registration = await browserRegistration();
  if (registration) {
    for (const notice of await registration.getNotifications()) {
      if (notice.data?.daymark && !active.has(notice.data.key)) notice.close();
    }
  }
  for (const { row, alert, tag } of fired) {
    const options = {
      body: alertMessage(row, alert.lead), tag, requireInteraction: true, icon: '/daymark.svg',
    };
    if (registration) {
      try {
        await registration.showNotification(row.reminder.title, {
          ...options,
          data: { daymark: true, series: row.reminder.series_id || row.reminder.id, key: row.key, id: row.reminder.id, date: row.date },
          actions: [{ action: 'done', title: 'Task done' }],
        });
        continue;
      } catch {
        // Fall back to a page notification if this browser rejects worker notifications.
      }
    }
    try {
      const notice = new Notification(row.reminder.title, options);
      notice.onclick = () => { window.focus(); browserAction?.({ actionId: 'tap' }); };
      if (!browserNotices.has(row.key)) browserNotices.set(row.key, []);
      browserNotices.get(row.key).push(notice);
    } catch {
      // The in-app alert remains available when the browser cannot display a notification.
    }
  }
}

function uniqueId(key, used) {
  let hash = 2166136261;
  for (const char of key) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  let id = (hash >>> 0) % 2147483646 + 1;
  while (used.has(id)) id = id === 2147483646 ? 1 : id + 1;
  used.add(id);
  return id;
}

export function syncNotifications(agenda, now, { due, onAlarm, exact }) {
  return enqueue(async () => {
    if (!android) return syncBrowserAlerts(agenda, due, onAlarm);
    if (await notificationStatus() !== 'granted') return;
    await prepareAndroidAlerts();

    const active = new Map(agenda.filter((row) => !row.completed).map((row) => [row.key, row]));
    const cutoff = Math.max(now.toMillis(), Date.now()) + 1000;
    const future = [...active.values()].flatMap((row) => row.alerts.map((alert) => ({ row, alert })))
      .filter(({ alert }) => alert.at.toMillis() > cutoff)
      .sort((a, b) => a.alert.at - b.alert.at);
    // Reserve the next occurrence of each reminder before filling the device queue with repeat instances.
    const nextDates = new Map();
    const priority = [], repeats = [];
    for (const entry of future) {
      const { row } = entry;
      if (!nextDates.has(row.reminder.id)) nextDates.set(row.reminder.id, row.date);
      (nextDates.get(row.reminder.id) === row.date ? priority : repeats).push(entry);
    }
    const reserved = [...priority, ...repeats].slice(0, 120);
    const pending = (await LocalNotifications.getPending()).notifications;
    const delivered = (await LocalNotifications.getDeliveredNotifications()).notifications;
    const registry = getRegistry();
    const metadata = (item) => item.extra?.daymark ? item.extra : registry[item.id];
    // Android's delivered-notification API omits Capacitor's extra payload.
    const stale = delivered.filter((item) => {
      const extra = metadata(item);
      const reminder = active.get(extra?.key)?.reminder;
      return extra?.daymark && (!reminder || extra.series !== (reminder.series_id || reminder.id));
    });
    if (stale.length) await LocalNotifications.removeDeliveredNotifications({ notifications: stale });
    const keptDelivered = delivered.filter((item) => !stale.includes(item));
    const used = new Set([...pending, ...keptDelivered].map((item) => item.id));
    const pendingByKey = new Map();
    for (const item of pending) {
      const extra = metadata(item);
      if (extra?.daymark) pendingByKey.set(extra.scheduleKey, { id: item.id, extra });
    }
    const keep = new Set();
    const schedule = [];
    const updated = Object.fromEntries(keptDelivered.filter((item) => metadata(item)?.daymark).map((item) => [item.id, metadata(item)]));
    for (const { row, alert } of reserved) {
      const scheduleKey = row.key + '/' + alert.lead;
      const body = alertMessage(row, alert.lead);
      const series = row.reminder.series_id || row.reminder.id;
      // Keep the empty tone field so upgrades preserve existing Android alarms.
      const scheduleVersion = [series, alert.at.toMillis(), row.reminder.title, body, channelId, '', exact].join('|');
      const current = pendingByKey.get(scheduleKey);
      if (current?.extra.scheduleVersion === scheduleVersion) {
        keep.add(current.id);
        updated[current.id] = current.extra;
        continue;
      }
      const id = uniqueId(scheduleKey, used);
      const extra = { daymark: true, series, key: row.key, id: row.reminder.id, date: row.date, scheduleKey, scheduleVersion };
      updated[id] = extra;
      schedule.push({
        id, title: row.reminder.title, body,
        schedule: { at: alert.at.toJSDate(), allowWhileIdle: true },
        actionTypeId, channelId, ongoing: true, autoCancel: false,
        extra,
      });
    }
    const outdated = pending.filter((item) => metadata(item)?.daymark && !keep.has(item.id));
    if (outdated.length) await LocalNotifications.cancel({ notifications: outdated });
    if (schedule.length) await LocalNotifications.schedule({ notifications: schedule });
    localStorage.setItem(registryKey, JSON.stringify(updated));
  });
}
