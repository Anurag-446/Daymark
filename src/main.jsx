import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { IonApp, setupIonicReact } from '@ionic/react';
import { App as CapacitorApp } from '@capacitor/app';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { ArrowRight, Bell, BellRing, Check, CircleCheck, Menu, Plus, Settings as SettingsIcon, X } from 'lucide-react';
import { DateTime } from 'luxon';
import '@ionic/react/css/core.css';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/fraunces/standard.css';
import './style.css';
import './dark.css';
import { deleteDocument, deleteReminder as removeReminder, getWorkspace, readDocument, saveDocument,
  saveReminder as writeReminder, setCompletion } from './device-store.js';
import { alertMessage, elapsedAlerts, makeAgenda, nextPerReminder, occurrenceKey } from './schedule.js';
import { byDisplayTime } from './reminder-display.js';
import { deviceTimeZone, supportedTimeZone } from './timezone.js';
import { enableNotifications, exactAlarmStatus, android, notificationStatus,
  openExactAlarmSettings, syncNotifications, watchNotificationActions } from './notifications.js';
import { forgetTaskAction, pendingTaskActions, rememberTaskDone } from './database.js';
import { playBrowserAlarm, prepareBrowserAlarm } from './browser-alarm.js';
import { Brand, Busy, Calendar, Categories, CategoryIcon, DayHeader, EmptySchedule, Modal, Nav, NavigationDrawer, PageHeading, ReminderList, categories, navigation } from './ui.jsx';
import { Editor } from './editor.jsx';
import { Settings, Vault } from './views.jsx';

setupIonicReact({ mode: 'md' });

const blank = { reminders: [], completions: [], documents: [] };
const currentPage = () => navigation.find((item) => '#' + item.id === location.hash)?.id || 'overview';
const themeKey = 'daymark.theme';
const locationZoneKey = 'daymark.location-time-zone';

function App({ theme, setTheme }) {
  const [snapshot, setSnapshot] = useState(blank);
  const [serviceError, setServiceError] = useState('');
  const [notice, setNotice] = useState(null);
  const [permission, setPermission] = useState('default');
  const [exact, setExact] = useState(null);
  const [actionRevision, setActionRevision] = useState(0);
  const [alarmKey, setAlarmKey] = useState(null);
  const [clock, setClock] = useState(() => DateTime.local());
  const [page, setPage] = useState(currentPage);
  const [selectedDay, setDay] = useState(null);
  const [filter, setFilter] = useState('upcoming');
  const [category, setCategory] = useState('');
  const [editor, setEditor] = useState(null);
  const [showInbox, setShowInbox] = useState(() => location.hash === '#alerts');
  const [showNavigation, setShowNavigation] = useState(false);
  const [locationZone, setLocationZone] = useState(() => supportedTimeZone(localStorage.getItem(locationZoneKey)));
  const scroll = useRef(null);
  const toastTimer = useRef(0);
  const completionPending = useRef(new Set());
  const ready = snapshot !== blank;
  const loading = !ready && !serviceError;
  const timezone = locationZone || deviceTimeZone();
  const now = useMemo(() => clock.setZone(timezone), [clock, timezone]);
  const today = now.toISODate();
  const day = selectedDay || today;

  function changeLocationZone(zone) {
    if (zone) localStorage.setItem(locationZoneKey, zone);
    else localStorage.removeItem(locationZoneKey);
    setLocationZone(zone);
  }

  const toast = useCallback((text, undo = null, error = false) => {
    clearTimeout(toastTimer.current);
    setNotice({ text, undo, error });
    toastTimer.current = setTimeout(() => setNotice(null), undo ? 9000 : 5000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await getWorkspace());
      setServiceError('');
    } catch {
      setServiceError('Daymark could not open storage on this device. Check available space and try again.');
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { clearTimeout(toastTimer.current); };
  }, [refresh]);

  const refreshPermission = useCallback(async () => {
    setPermission(await notificationStatus());
    setExact(await exactAlarmStatus());
  }, []);

  useEffect(() => {
    const onWake = () => {
      setClock(DateTime.local());
      refreshPermission().catch(() => {});
      void refresh();
      setActionRevision((value) => value + 1);
    };
    const onHash = () => { setPage(currentPage()); scroll.current?.scrollTo(0, 0); };
    const primeAlarm = () => prepareBrowserAlarm().catch(() => {});
    const timer = setInterval(() => setClock(DateTime.local()), 5000);
    window.addEventListener('hashchange', onHash);
    window.addEventListener('focus', onWake);
    if (!android) {
      document.addEventListener('pointerup', primeAlarm, { once: true });
      document.addEventListener('keydown', primeAlarm, { once: true });
    }
    const listener = android ? CapacitorApp.addListener('resume', onWake) : Promise.resolve();
    const onAlert = watchNotificationActions(async ({ actionId, notification }) => {
      if (actionId === 'tap') setShowInbox(true);
      if (actionId !== 'done') return;
      try {
        if (notification?.extra?.daymark) await rememberTaskDone(notification.extra);
        setActionRevision((value) => value + 1);
      } catch {
        toast('Daymark could not save that action. Open the inbox to mark it done.', null, true);
      }
    }).catch((error) => toast(error.message, null, true));
    refreshPermission().catch(() => {});
    return () => {
      listener.then((handle) => handle?.remove());
      onAlert.then((handle) => handle?.remove());
      clearInterval(timer);
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('pointerup', primeAlarm);
      document.removeEventListener('keydown', primeAlarm);
    };
  }, [refresh, refreshPermission, toast]);

  const agenda = useMemo(() => makeAgenda(snapshot.reminders, snapshot.completions, now), [snapshot, today]);
  const due = useMemo(() => elapsedAlerts(agenda, now), [agenda, now]);
  const activeAlarm = due.find(({ row }) => row.key === alarmKey);
  const upcoming = useMemo(() => byDisplayTime(nextPerReminder(agenda, today), now), [agenda, now, today]);

  useEffect(() => {
    if (ready && !serviceError && (!android || permission === 'granted')) {
      syncNotifications(agenda, now, { due, onAlarm: setAlarmKey, exact }).catch((error) => {
        if (android) setServiceError('Daymark could not update device alerts. ' + error.message);
      });
    }
  }, [agenda, now, ready, serviceError, permission, exact, due]);

  useEffect(() => {
    if (android || !ready) return;
    let next = Infinity;
    for (const row of agenda) {
      if (row.completed) continue;
      for (const alert of row.alerts) {
        const time = alert.at.toMillis();
        if (time > now.toMillis()) next = Math.min(next, time);
      }
    }
    if (next < Infinity) {
      const timer = setTimeout(() => setClock(DateTime.local()), Math.max(0, Math.min(2147483647, next - Date.now())));
      return () => clearTimeout(timer);
    }
  }, [agenda, now, ready]);

  const complete = useCallback(async (reminder, date, done) => {
    const key = occurrenceKey(reminder.id, date);
    if (completionPending.current.has(key)) return 'retry';
    completionPending.current.add(key);
    try {
      await setCompletion(reminder, date, done);
      await refresh();
      toast(done ? 'Marked as done' : 'Reminder reopened', done ? () => complete(reminder, date, false) : null);
      return 'saved';
    } catch (error) {
      toast(error.message, null, true);
      return error.obsolete ? 'obsolete' : 'retry';
    } finally {
      completionPending.current.delete(key);
    }
  }, [refresh, toast]);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    let retryTimer;
    const reminders = new Map(snapshot.reminders.map((reminder) => [reminder.id, reminder]));
    async function applyActions() {
      let retry = false;
      for (const action of await pendingTaskActions()) {
        if (!alive) return;
        const reminder = reminders.get(action.id);
        if (!reminder || action.series !== (reminder.series_id || reminder.id)) {
          await forgetTaskAction(action.key);
          continue;
        }
        const result = await complete(reminder, action.date, true);
        if (result === 'retry') retry = true;
        else await forgetTaskAction(action.key);
      }
      if (alive && retry) retryTimer = setTimeout(() => setActionRevision((value) => value + 1), 30000);
    }
    applyActions().catch(() => {});
    return () => { alive = false; clearTimeout(retryTimer); };
  }, [actionRevision, ready, snapshot.reminders, complete]);

  function go(next, options = {}) {
    setPage(next);
    if (next === 'overview') setDay(null);
    if (next === 'reminders') {
      setCategory(options.category || '');
      setFilter(options.filter || 'upcoming');
    }
    if (location.hash !== '#' + next) location.hash = next;
    scroll.current?.scrollTo(0, 0);
  }

  async function saveReminder(values) {
    const item = editor.item;
    await writeReminder(values, item?.id);
    setEditor(null);
    toast(item ? 'Reminder updated' : 'Reminder scheduled');
    await refresh();
  }

  async function deleteReminder() {
    await removeReminder(editor.item.id);
    setEditor(null);
    toast('Reminder deleted');
    await refresh();
  }

  async function upload(file) {
    await saveDocument(file);
    await refresh();
    toast('Document saved');
  }

  async function exportDocument(file) {
    const blob = await readDocument(file);
    if (android) {
      const path = 'daymark/' + file.id + '/' + file.filename;
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(new Error('Daymark could not prepare this file.'));
        reader.readAsDataURL(blob);
      });
      const saved = await Filesystem.writeFile({ path, data, directory: Directory.Cache, recursive: true });
      try {
        await Share.share({ title: file.filename, files: [saved.uri] });
      } catch (error) {
        if (error?.message !== 'Share canceled') throw error;
      } finally {
        await Filesystem.deleteFile({ path, directory: Directory.Cache }).catch(() => {});
      }
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function removeDocument(file) {
    await deleteDocument(file.id);
    toast('Document deleted');
    await refresh();
  }

  async function enable() {
    try {
      const status = await enableNotifications();
      setPermission(status);
      if (status === 'granted') toast('Device alerts enabled');
      setExact(await exactAlarmStatus());
    } catch (error) { toast(error.message, null, true); }
  }

  async function testAlarm() {
    try {
      await prepareBrowserAlarm();
      if (!await playBrowserAlarm()) toast('This browser could not play the alarm.', null, true);
    } catch (error) { toast(error.message, null, true); }
  }

  function openExact() {
    openExactAlarmSettings().then(refreshPermission).catch((error) => toast(error.message, null, true));
  }

  const listActions = {
    now,
    onEdit: (item) => setEditor({ item }),
    onDone: (row, done) => complete(row.reminder, row.date, done),
  };
  const rowsFor = (date) => byDisplayTime(agenda.filter((row) => !row.completed &&
    (row.date === date || row.alerts.some(({ at }) => at.toISODate() === date))), now, date);
  const selectedDate = filter === 'today' ? today : filter === 'day' ? day : null;
  const filteredRows = () => (selectedDate ? rowsFor(selectedDate) : filter === 'done'
    ? agenda.filter((row) => row.completed).sort((a, b) => b.completed.completed_at.localeCompare(a.completed.completed_at))
    : upcoming).filter((row) => !category || row.reminder.category === category);
  const previewRows = page === 'overview' && selectedDay ? rowsFor(selectedDay) : upcoming;
  const newReminder = () => setEditor({ category, date: selectedDate });
  const addForDay = () => setEditor({ date: selectedDay });
  const focusDate = DateTime.fromISO(day);
  const selectedLabel = selectedDay === today ? 'Today' : focusDate.toFormat(focusDate.year === now.year ? 'EEE, MMM d' : 'MMM d, yyyy');

  return <div className="shell">
    <header className="topbar">
      <div className="topbar-inner">
        <div className="top-start">
          <button className="icon-button menu-button" onClick={() => setShowNavigation(true)}
            aria-label="Open navigation" aria-haspopup="dialog" aria-expanded={showNavigation}><Menu size={23} /></button>
          <button className="brand-button" onClick={() => go('overview')} aria-label="Daymark home"><Brand /></button>
        </div>
        <div className="top-actions">
          <button className="icon-button inbox-button" onClick={() => setShowInbox(true)} aria-label={'Notifications' + (due.length ? ', ' + due.length + ' pending' : '')} title="Notifications">
            <Bell size={20} />{due.length > 0 && <i />}
          </button>
          <button className="icon-button settings-shortcut" onClick={() => go('settings')} aria-label="Settings"><SettingsIcon size={20} /></button>
        </div>
      </div>
    </header>
    <Nav page={page} go={go} />
    <div className="app-body" ref={scroll}>
      <main className={'content ' + page}>
        {activeAlarm && <div className="info-banner due-alarm">
          <BellRing size={21} />
          <div role="status"><strong>{activeAlarm.row.reminder.title}</strong>
            <small>{alertMessage(activeAlarm.row, activeAlarm.alert.lead)}</small></div>
          <button className="primary" onClick={() => complete(activeAlarm.row.reminder, activeAlarm.row.date, true)}>
            <Check size={16} />Task done
          </button>
        </div>}
        {serviceError && <div className="service-error" role="alert"><span>{serviceError}</span>
          <button className="secondary" onClick={refresh}>Retry</button></div>}
        {loading && page !== 'settings' && page !== 'overview' ? <div className="loading-card card"><Busy>Loading reminders…</Busy></div> : <>
          {page === 'overview' && <>
            <DayHeader now={now} onAdd={addForDay} />
            <Categories rows={upcoming} onOpen={(id) => go('reminders', { category: id })} />
            <div className="overview-grid">
              <section className="card agenda-card">
                <div className="section-heading">
                  <h2>{selectedDay ? selectedLabel : 'Upcoming reminders'}</h2>
                  {selectedDay ? <button className="text-button" onClick={() => setDay(null)}>Clear date <X size={15} /></button> :
                    <button className="text-button" onClick={() => go('reminders')}>View all <ArrowRight size={16} /></button>}
                </div>
                {loading ? <div className="loading-card"><Busy>Loading reminders…</Busy></div> :
                  <ReminderList rows={previewRows.slice(0, 5)} {...listActions} forDay={selectedDay}
                  empty={selectedDay && <EmptySchedule title="No reminders for this day">
                    <button className="text-button" onClick={addForDay}><Plus size={17} />Add for {focusDate.toFormat('MMM d')}</button>
                  </EmptySchedule>} />}
                {selectedDay && previewRows.length > 5 && <button className="text-button see-more" onClick={() => go('reminders', { filter: 'day' })}>
                  View all {previewRows.length} reminders <ArrowRight size={16} />
                </button>}
              </section>
              <Calendar now={now} agenda={agenda} day={selectedDay} onSelect={setDay} />
            </div>
          </>}
          {page === 'reminders' && <>
            <PageHeading title="Reminders" onAdd={newReminder} />
            <section className="card reminders-view">
              <div className="filter-bar">
                <div className="segmented" aria-label="Filter reminders">
                  {[['upcoming', 'Upcoming'], ['today', 'Today'], ['done', 'Done'], ...(filter === 'day' ? [['day', focusDate.toFormat('MMM d')]] : [])].map(([id, label]) =>
                    <button key={id} className={filter === id ? 'active' : ''} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
                </div>
                <label className="filtration"><span>Category</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value)} aria-label="Filter by category">
                    <option value="">All categories</option>
                    {Object.entries(categories).map(([id, value]) => <option value={id} key={id}>{value.title}</option>)}
                  </select></label>
              </div>
              <ReminderList rows={filteredRows()} {...listActions} forDay={selectedDate}
                empty={filter === 'done' ?
                  <EmptySchedule done title="Nothing completed yet"><p>Reminders you finish will appear here.</p></EmptySchedule> :
                  <EmptySchedule title={selectedDate ? 'No reminders for this day' : category ? 'No reminders in this category' : 'Your schedule is clear'}>
                    <button className="text-button" onClick={newReminder}><Plus size={17} />{category ? 'Add ' + categories[category].single.toLowerCase() : 'Create a reminder'}</button>
                  </EmptySchedule>} />
            </section>
          </>}
          {page === 'vault' && <Vault documents={snapshot.documents} reminders={snapshot.reminders} onUpload={upload} onExport={exportDocument} onDelete={removeDocument} />}
          {page === 'settings' && <Settings permission={permission} exact={exact} enable={enable} enableExact={openExact} testAlarm={testAlarm}
            timezone={timezone} locationZone={locationZone} changeLocationZone={changeLocationZone} theme={theme} setTheme={setTheme} />}
        </>}
      </main>
    </div>
    {showNavigation && <NavigationDrawer page={page} go={go} onClose={() => setShowNavigation(false)} />}
    {editor && <Editor {...editor} timezone={timezone} documents={snapshot.documents}
      onClose={() => setEditor(null)} onSave={saveReminder} onDelete={deleteReminder} />}
    {showInbox && <Modal title="Notifications" onClose={() => setShowInbox(false)}>
      <p className="muted">Alerts stay in your inbox until you mark them done.</p>
      {!due.length ? <div className="empty inbox-empty"><BellRing size={27} /><p>No pending alerts.</p></div> :
        <ul className="inbox-list">{due.map(({ row, alert }) => <li key={row.key}>
          <CategoryIcon category={row.reminder.category} /><div><strong>{row.reminder.title}</strong>
            <small>{alertMessage(row, alert.lead)} · {alert.at.toFormat('MMM d, h:mm a')}</small></div>
          <button className="secondary" onClick={() => complete(row.reminder, row.date, true)}><Check size={16} />Task done</button>
        </li>)}</ul>}
    </Modal>}
    {notice && <div className={'toast' + (notice.error ? ' toast-error' : '')} role="status">
      {notice.error ? <Bell size={18} /> : <CircleCheck size={18} />}<span>{notice.text}</span>
      {notice.undo && <button onClick={() => { notice.undo(); setNotice(null); }}>Undo</button>}
      <button className="toast-close" aria-label="Dismiss message" onClick={() => setNotice(null)}><X size={16} /></button>
    </div>}
  </div>;
}

function Daymark() {
  const [theme, setTheme] = useState(() => localStorage.getItem(themeKey) || 'system');
  useLayoutEffect(() => {
    const preference = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && preference.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]').content = dark ? '#111c1b' : '#f8f8f4';
    };
    localStorage.setItem(themeKey, theme);
    apply();
    if (theme === 'system') {
      preference.addEventListener('change', apply);
      return () => preference.removeEventListener('change', apply);
    }
  }, [theme]);

  return <IonApp><App theme={theme} setTheme={setTheme} /></IonApp>;
}

createRoot(document.getElementById('root')).render(<Daymark />);
