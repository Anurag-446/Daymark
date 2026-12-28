import { useRef, useState } from 'react';
import { ArrowDownToLine, BellRing, CalendarClock, CircleHelp, CloudUpload, FileText, Globe2, LockKeyhole, Moon, Share2, Trash2, Volume2 } from 'lucide-react';
import { DateTime } from 'luxon';
import { Busy, Modal, PageHeading } from './ui.jsx';
import { android } from './notifications.js';
import travel from './art/travel.webp';
import { timeZoneAtCurrentLocation } from './timezone.js';

function sizeLabel(size) {
  return size < 1024 * 1024 ? Math.max(1, Math.round(size / 1024)) + ' KB' : (size / 1024 / 1024).toFixed(1) + ' MB';
}

const DocumentActionIcon = android ? Share2 : ArrowDownToLine;
const documentActionLabel = android ? 'Share' : 'Download';

export function Vault({ documents, reminders, onUpload, onExport, onDelete }) {
  const input = useRef();
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(null);
  const [drag, setDrag] = useState(false);
  const [error, setError] = useState('');
  async function upload(file) {
    if (!file || busy) return;
    setError('');
    setBusy(true);
    try { await onUpload(file); } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  async function deleteFile() {
    setBusy(true);
    try { await onDelete(remove); setRemove(null); } catch (error) { setError(error.message); } finally { setBusy(false); }
  }
  return <>
    <PageHeading title="Document vault" />
    <input ref={input} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" hidden onChange={(event) => {
      upload(event.target.files[0]); event.target.value = '';
    }} />
    <button className={'drop-zone' + (drag ? ' dragging' : '')} disabled={busy} onClick={() => input.current.click()}
        onDragOver={(event) => { event.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
        onDrop={(event) => { event.preventDefault(); setDrag(false); upload(event.dataTransfer.files[0]); }}>
        <span className="upload-icon"><CloudUpload size={26} /></span>
        <span><strong>{busy ? <Busy>Saving your document…</Busy> : 'Upload document'}</strong>
          <small>PDF, PNG, JPG or WebP · Up to 12 MB</small></span>
    </button>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="card document-card">
      <div className="section-heading"><h2>Saved documents</h2><span className="count">{documents.length}</span></div>
      {documents.length ? <ul className="file-list">
        {documents.map((file) => {
          const linked = reminders.some((reminder) => reminder.document_id === file.id);
          return <li key={file.id}>
            <span className="file-icon"><FileText size={21} /></span>
            <div className="file-copy"><strong>{file.filename}</strong><small>{sizeLabel(file.size)} · {DateTime.fromISO(file.uploaded_at).toFormat('MMM d, yyyy')}{linked ? ' · Linked to a trip' : ''}</small></div>
            <button className="subtle-icon" aria-label={documentActionLabel + ' ' + file.filename} title={documentActionLabel}
              onClick={() => {
                setError('');
                onExport(file).catch((error) => setError(error.message));
              }}><DocumentActionIcon size={19} aria-hidden="true" /></button>
            <button className="subtle-icon" onClick={() => setRemove(file)} aria-label={'Delete ' + file.filename} title="Delete"><Trash2 size={18} /></button>
          </li>;
        })}
      </ul> : <div className="empty">
        <img src={travel} alt="" className="planner" />
        <div className="empty-copy"><h3>No documents yet</h3>
          <p>Keep your tickets, visas, IDs and travel insurance here.</p></div>
      </div>}
    </section>
    {remove && <Modal title="Delete document?" busy={busy} onClose={() => setRemove(null)}
      footer={<><button className="secondary" disabled={busy} onClick={() => setRemove(null)}>Cancel</button>
        <button className="danger" onClick={deleteFile} disabled={busy}>{busy ? <Busy>Deleting…</Busy> : 'Delete document'}</button></>}>
      <p className="muted">This removes <strong>{remove.filename}</strong> from your vault. Any linked journey reminder will still ring.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>}
  </>;
}

export function Settings({ permission, exact, enable, enableExact, testAlarm, timezone, locationZone, changeLocationZone, theme, setTheme }) {
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  async function useLocation() {
    setLocationError('');
    setLocating(true);
    try {
      const zone = await timeZoneAtCurrentLocation();
      if (zone) changeLocationZone(zone);
      else setLocationError('Your device does not support the time zone found for this location.');
    } catch {
      setLocationError('Daymark couldn’t get your location. Check your location permissions and try again.');
    } finally {
      setLocating(false);
    }
  }

  return <>
    <PageHeading title="Settings" />
    <section className="card settings-card">
      <div className="section-heading"><h2>General</h2></div>
      <div className="setting-row timezone-row">
        <span className="setting-icon"><Globe2 size={19} /></span>
        <div><strong>Time zone</strong><small>{timezone.replaceAll('_', ' ')} · {locationZone ? 'Current location' : 'Device setting'}</small>
          {locationError && <p className="error" role="alert">{locationError}</p>}</div>
        <div className="timezone-actions">
          <button className="secondary" onClick={useLocation} disabled={locating}>{locating ? <Busy>Finding…</Busy> : 'Use location'}</button>
          {locationZone && <button className="text-button" disabled={locating} onClick={() => {
            changeLocationZone(null);
            setLocationError('');
          }}>Use device setting</button>}
        </div>
      </div>
    </section>
    <section className="card settings-card">
      <div className="section-heading"><h2>Appearance</h2></div>
      <div className="setting-row appearance-row">
        <span className="setting-icon"><Moon size={19} /></span>
        <div><strong><label htmlFor="appearance-theme">Theme</label></strong><small>System follows your device.</small></div>
        <select id="appearance-theme" value={theme} onChange={(event) => setTheme(event.target.value)}>
          <option value="light">Light</option><option value="dark">Dark</option><option value="system">System</option>
        </select>
      </div>
    </section>
    <section className="card settings-card">
      <div className="section-heading"><h2>Notifications</h2></div>
      <div className="setting-row"><span className="setting-icon"><BellRing size={19} /></span><div><strong>Device alerts</strong>
        <small>{permission === 'granted' ? 'Enabled' : permission === 'denied' ? 'Blocked in device or browser settings' : permission === 'unavailable' ? 'Unavailable in this browser' : 'Permission needed'}</small></div>
        {!['granted', 'unavailable', 'denied'].includes(permission) && <button className="secondary" onClick={enable}>Enable</button>}</div>
      {exact && exact !== 'granted' && <div className="setting-row"><span className="setting-icon"><CalendarClock size={19} /></span><div><strong>Precise alarms</strong>
        <small>Allow exact alarms in Android settings for alerts at your chosen time.</small></div><button className="secondary" onClick={enableExact}>Open settings</button></div>}
      {!android && <div className="setting-row"><span className="setting-icon"><Volume2 size={19} /></span><div><strong>Alarm sound</strong>
        <small>Play the tone and enable sound for this tab.</small></div><button className="secondary" onClick={testAlarm}>Test alarm</button></div>}
      {android && <div className="setting-row"><span className="setting-icon"><Volume2 size={19} /></span><div><strong>Alarm sound</strong>
        <small>Follows your device’s default alarm sound.</small></div></div>}
      <div className="setting-row"><span className="setting-icon"><CircleHelp size={19} /></span><div><strong>How alerts work</strong>
        <small>{android ? 'Daymark rings at the scheduled time, subject to your device settings. Use Task done on the alert or in the inbox.' : 'Keep Daymark open for scheduled browser alerts. Use Task done on the notification where supported, or in the app.'}</small></div></div>
    </section>
    <section className="card settings-card"><div className="section-heading"><h2>Device storage</h2></div>
      <div className="setting-row"><span className="setting-icon"><LockKeyhole size={19} /></span><div><strong>Stored on this device</strong>
        <small>Reminders and documents stay in this app or browser profile. Clearing app or site data removes them.</small></div>
      </div>
    </section>
  </>;
}
