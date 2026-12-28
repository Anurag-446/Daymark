import { useEffect, useId, useRef, useState } from 'react';
import { BellRing, CalendarDays, Clock3, Eye, FileText, Check, Trash2 } from 'lucide-react';
import { DateTime } from 'luxon';
import { Busy, Modal, categories } from './ui.jsx';
import { TicketPreview } from './ticket-preview.jsx';

const rule = {
  task: '',
  subscription: 'Daymark alerts you two days before renewal and again the day before.',
  occasion: 'Repeats every year on this date.',
  travel: 'Daymark alerts you the day before your journey.',
};
const recurrence = { task: 'once', subscription: 'monthly', occasion: 'yearly', travel: 'once' };

function initialValues(item, category, timezone, date) {
  if (item) return { ...item, document_id: item.document_id || '' };
  const selected = category || 'task';
  return {
    category: selected, recurrence: recurrence[selected], title: '',
    date: date || DateTime.now().setZone(timezone).toISODate(), time: '09:00', alert_time: '09:00',
    timezone, notes: '', document_id: '',
  };
}

export function Editor({ item, category, timezone, date, documents, onClose, onSave, onDelete }) {
  const formId = useId();
  const [values, setValues] = useState(() => initialValues(item, category, timezone, date));
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [ticket, setTicket] = useState(null);
  const errorMessage = useRef(null);
  const viewTicket = useRef(null);
  const selectedTicket = item && values.category === 'travel' && documents.find(({ id }) => id === values.document_id);
  function closeTicket() {
    setTicket(null);
    requestAnimationFrame(() => viewTicket.current?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    if (error) errorMessage.current?.scrollIntoView({ block: 'nearest' });
  }, [error]);
  const set = (event) => setValues({ ...values, [event.target.name]: event.target.value });
  const updateCategory = (event) => {
    const category = event.target.value;
    setValues({ ...values, category, recurrence: recurrence[category], document_id: '' });
  };
  async function run(action) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(error.message);
      setBusy(false);
    }
  }
  const save = (event) => {
    event.preventDefault();
    run(() => onSave(values));
  };
  if (confirm) return <Modal key="delete" title="Delete reminder?" onClose={() => { setConfirm(false); setError(''); }} busy={busy}
    footer={<>
      <button className="secondary" disabled={busy} onClick={() => { setConfirm(false); setError(''); }}>Cancel</button>
      <button className="danger" disabled={busy} onClick={() => run(onDelete)}>{busy ? <Busy>Deleting…</Busy> : 'Delete reminder'}</button>
    </>}>
    <p className="muted">Delete <strong>{item.title}</strong> and all of its scheduled occurrences?</p>
    {error && <p className="error" role="alert">{error}</p>}
  </Modal>;
  return <><Modal key="editor" title={item ? 'Edit reminder' : 'New reminder'} onClose={onClose} busy={busy} backgrounded={!!ticket}
    footer={<>
      {item ? <button className="text-danger" disabled={busy} onClick={() => { setError(''); setConfirm(true); }}><Trash2 size={17} />Delete</button> :
        <button className="secondary" disabled={busy} onClick={onClose}>Cancel</button>}
      <button type="submit" form={formId} className="primary" disabled={busy}>
        {busy ? <Busy>Saving…</Busy> : <><Check size={17} />{item ? 'Save changes' : 'Save reminder'}</>}
      </button>
    </>}>
    <form className="editor" id={formId} onSubmit={save}>
      <label>Title<input name="title" value={values.title} onChange={set} maxLength={120} required placeholder="What do you want to remember?" /></label>
      <label>Category<select name="category" value={values.category} onChange={updateCategory}>
        {Object.entries(categories).map(([id, value]) => <option key={id} value={id}>{value.single}</option>)}
      </select></label>
      <div className="field-grid">
        <label><span><CalendarDays size={15} />{values.category === 'subscription' ? 'Renewal date' : values.category === 'travel' ? 'Departure date' : 'Date'}</span>
          <input name="date" type="date" min="1900-01-01" max="2200-12-31" value={values.date} onChange={set} required />
        </label>
        <label><span><Clock3 size={15} />{values.category === 'travel' ? 'Departure time' : values.category === 'subscription' ? 'Alert time' : 'Time'}</span>
          <input name={values.category === 'subscription' ? 'alert_time' : 'time'} type="time"
            value={values.category === 'subscription' ? values.alert_time : values.time} onChange={set} required />
        </label>
      </div>
      {(values.category === 'task' || values.category === 'subscription') && <label>Repeat
        <select name="recurrence" value={values.recurrence} onChange={set}>
          <option value="once">Does not repeat</option>
          {values.category === 'task' ? <option value="daily">Every day</option> : <option value="monthly">Every month</option>}
        </select>
      </label>}
      {values.category === 'travel' && <div className="field-grid">
        <label><span><BellRing size={15} />Alert time</span><input name="alert_time" type="time" value={values.alert_time} onChange={set} required /></label>
        <div className="linked-ticket">
          <label><span><FileText size={15} />Linked ticket</span><select name="document_id" value={values.document_id} onChange={set}>
            <option value="">None</option>
            {documents.map((file) => <option key={file.id} value={file.id}>{file.filename}</option>)}
          </select></label>
          {selectedTicket && <button ref={viewTicket} type="button" className="text-button ticket-view-button"
            disabled={busy} aria-haspopup="dialog" onClick={() => setTicket(selectedTicket)}>
            <Eye size={16} aria-hidden="true" />View your ticket
          </button>}
        </div>
      </div>}
      <label>Notes <span className="optional">Optional</span><textarea name="notes" rows="2" maxLength={1000} placeholder="Add a note" value={values.notes} onChange={set} /></label>
      {rule[values.category] && <p className="form-rule"><BellRing size={15} />{rule[values.category]}</p>}
      {error && <p className="error" ref={errorMessage} role="alert">{error}</p>}
    </form>
  </Modal>
    {ticket && <TicketPreview file={ticket} onClose={closeTicket} />}
  </>;
}
