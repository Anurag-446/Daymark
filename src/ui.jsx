import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { IonModal, IonSpinner } from '@ionic/react';
import {
  Bell, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleCheck,
  CreditCard, FolderClosed, Gift, House, ListChecks, Plane, Plus, Settings,
  SquareCheckBig, Ticket, X,
} from 'lucide-react';
import { DateTime } from 'luxon';
import { displayMoment } from './reminder-display.js';
import planner from './art/planner.webp';

export const categories = {
  task: { title: 'Tasks', single: 'Task', icon: SquareCheckBig },
  subscription: { title: 'Subscriptions', single: 'Renewal', icon: CreditCard },
  occasion: { title: 'Occasions', single: 'Occasion', icon: Gift },
  travel: { title: 'Travel', single: 'Travel', icon: Plane },
};

export const navigation = [
  { id: 'overview', title: 'Overview', icon: House },
  { id: 'reminders', title: 'Reminders', icon: ListChecks },
  { id: 'vault', title: 'Vault', icon: FolderClosed },
  { id: 'settings', title: 'Settings', icon: Settings },
];

export function Brand() {
  return <span className="brand"><img src="/daymark.svg" alt="" />Daymark</span>;
}

export function CategoryIcon({ category, size = 20 }) {
  const Icon = categories[category]?.icon || Ticket;
  return <span className={'category-icon ' + category}><Icon size={size} aria-hidden="true" /></span>;
}

export function Nav({ page, go, drawer = false }) {
  return <nav className={drawer ? 'drawer-nav' : 'side-nav'} aria-label="Main navigation">
    {navigation.map(({ id, title, icon: Icon }) => <button
      key={id} className={page === id ? 'nav-link active' : 'nav-link'}
      aria-current={page === id ? 'page' : undefined} onClick={() => go(id)}>
      <Icon size={21} aria-hidden="true" /><span>{title}</span>
    </button>)}
  </nav>;
}

export function NavigationDrawer({ page, go, onClose }) {
  return <IonModal isOpen className="nav-drawer" onDidDismiss={onClose} aria-label="Navigation">
    <div className="drawer-sheet">
      <div className="drawer-heading"><Brand />
        <button className="icon-button" onClick={onClose} aria-label="Close navigation"><X size={20} /></button>
      </div>
      <Nav page={page} drawer go={(destination) => { go(destination); onClose(); }} />
    </div>
  </IonModal>;
}

export function DayHeader({ now, onAdd }) {
  const greeting = now.hour < 12 ? 'Good morning' : now.hour < 18 ? 'Good afternoon' : 'Good evening';
  return <header className="day-header">
    <time dateTime={now.toISODate()}><CalendarDays size={17} />{now.toFormat('EEEE, MMMM d, yyyy')}</time>
    <h1>{greeting}</h1>
    <button className="primary" onClick={onAdd}><Plus size={20} />Add reminder</button>
  </header>;
}

export function Categories({ rows, onOpen }) {
  return <section className="categories card" aria-label="Reminder categories">
    {Object.entries(categories).map(([id, config]) => {
      const count = rows.filter((row) => row.reminder.category === id).length;
      const unit = count === 1 ? 'reminder' : 'reminders';
      return <button key={id} className="category" onClick={() => onOpen(id)}
        aria-label={config.title + ', ' + count + ' ' + unit}>
        <CategoryIcon category={id} size={23} />
        <span className="category-copy"><strong>{config.title}</strong>
          <small><span className="category-count" data-zero={count === 0}>{count}</span> <span className="count-unit">{unit}</span></small>
        </span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>;
    })}
  </section>;
}

function relativeDate(date, today) {
  const day = DateTime.fromISO(date);
  if (day.hasSame(today, 'day')) return 'Today';
  if (day.hasSame(today.plus({ days: 1 }), 'day')) return 'Tomorrow';
  if (day.hasSame(today.minus({ days: 1 }), 'day')) return 'Yesterday';
  return day.toFormat(day.year === today.year ? 'MMM d' : 'MMM d, yyyy');
}

export function EmptySchedule({ title = 'Your schedule is clear', children, done = false }) {
  return <div className="empty">
    {done ? <CircleCheck size={38} /> : <img className="planner" src={planner} alt="" />}
    <div className="empty-copy"><h3>{title}</h3>{children}</div>
  </div>;
}

export function ReminderList({ rows, now, onEdit, onDone, empty, forDay }) {
  if (!rows.length) return empty || <EmptySchedule><p>New reminders will appear here.</p></EmptySchedule>;
  return <ul>
    {rows.map((row) => {
      const { reminder } = row;
      const { at, alert: isAlertDate } = displayMoment(row, now, forDay);
      const date = at.toISODate();
      const special = reminder.category === 'subscription' || reminder.category === 'travel';
      const detail = special ?
        (reminder.category === 'subscription' ? 'Renews ' : 'Departs ') + DateTime.fromISO(row.date).toFormat('MMM d') :
        categories[reminder.category].single + (reminder.recurrence === 'daily' ? ' · Every day' : reminder.recurrence === 'yearly' ? ' · Every year' : '');
      const time = !isAlertDate && reminder.category === 'subscription' ? null : at.toFormat('h:mm a');
      return <li key={row.key} className={'reminder-row' + (row.completed ? ' completed' : '')}>
        <button className="reminder-main" onClick={() => onEdit(reminder)}>
          <CategoryIcon category={reminder.category} />
          <span className="reminder-copy"><strong>{reminder.title}</strong><small>{detail}</small></span>
          <span className={'row-date' + (date === now.toISODate() && !row.completed ? ' is-today' : '')}>
            {relativeDate(date, now)}
            {time && <small>{isAlertDate && <Bell size={12} />}{time}</small>}
          </span>
        </button>
        <button className={'check-button' + (row.completed ? ' checked' : '')} onClick={() => onDone(row, !row.completed)}
          aria-label={(row.completed ? 'Reopen ' : 'Task done: ') + reminder.title} title={row.completed ? 'Reopen reminder' : 'Task done'}>
          <Check size={15} strokeWidth={2.6} />
        </button>
      </li>;
    })}
  </ul>;
}

export function Calendar({ now, agenda, day, onSelect }) {
  const today = now.toISODate();
  const [pivot, setPivot] = useState(null);
  const [compact, setCompact] = useState(() => matchMedia('(max-width: 760px)').matches);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const media = matchMedia('(max-width: 760px)');
    const update = () => setCompact(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const weekly = compact && !expanded;
  const focus = DateTime.fromISO(pivot || day || today);
  const month = focus.startOf('month');
  const start = weekly ? focus : month;
  const first = start.minus({ days: start.weekday % 7 });
  const count = weekly ? 7 : 7 * Math.ceil((month.daysInMonth + month.weekday % 7) / 7);
  const days = Array.from({ length: count }, (_, index) => first.plus({ days: index }));
  const dates = new Set();
  for (const row of agenda) {
    if (row.completed) continue;
    dates.add(row.date);
    for (const alert of row.alerts) dates.add(alert.at.toISODate());
  }
  const move = (delta) => setPivot(focus.plus(weekly ? { weeks: delta } : { months: delta }).toISODate());
  const period = weekly ? 'week' : 'month';
  const outsideToday = !days.some((item) => item.toISODate() === today && (weekly || item.month === month.month));
  const monthName = weekly && days[0].month !== days[6].month
    ? days[0].toFormat(days[0].year === days[6].year ? 'MMM' : 'MMM yyyy') + ' – ' + days[6].toFormat('MMM yyyy')
    : month.toFormat('MMMM yyyy');
  return <section className="calendar card" aria-label="Calendar">
    <div className="section-heading">
      <h2>{compact ? <button className="calendar-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
        {monthName}{expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button> : monthName}</h2>
      <div className="month-controls">
        {outsideToday && <button className="text-button" onClick={() => { setPivot(null); onSelect(null); }}>Today</button>}
        <button className="subtle-icon" aria-label={'Previous ' + period} onClick={() => move(-1)}><ChevronLeft size={19} /></button>
        <button className="subtle-icon" aria-label={'Next ' + period} onClick={() => move(1)}><ChevronRight size={19} /></button>
      </div>
    </div>
    <div className="calendar-grid">
      {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((label) => <span className="weekday" key={label}>{label}</span>)}
      {days.map((item) => {
        const date = item.toISODate();
        const selected = date === day;
        return <button key={date} onClick={() => { setPivot(date); onSelect(selected ? null : date); setExpanded(false); }}
          className={'calendar-day' + (!weekly && item.month !== month.month ? ' other-month' : '') + (date === today ? ' today' : '') + (date === (day || today) ? ' selected' : '')}
          aria-label={item.toLocaleString(DateTime.DATE_FULL)} aria-current={date === today ? 'date' : undefined}
          aria-pressed={selected} aria-describedby={dates.has(date) ? 'has-reminders' : undefined}>
          <span>{item.day}</span>{dates.has(date) && <i />}
        </button>;
      })}
    </div>
    <span className="sr-only" id="has-reminders">Has reminders</span>
  </section>;
}

function keepFieldVisible(panel, field) {
  if (!panel?.contains(field) || !field.matches('input, select, textarea')) return;
  const fieldBounds = field.getBoundingClientRect();
  const panelBounds = panel.getBoundingClientRect();
  if (fieldBounds.bottom + 10 > panelBounds.bottom) panel.scrollTop += fieldBounds.bottom + 10 - panelBounds.bottom;
  else if (fieldBounds.top - 10 < panelBounds.top) panel.scrollTop -= panelBounds.top - fieldBounds.top + 10;
}

export function Modal({ children, title, onClose, busy = false, toolbar, footer, className = '', backgrounded = false }) {
  const modal = useRef(null);
  const body = useRef(null);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const element = modal.current;
    if (!viewport || !element) return;
    const resize = () => {
      element.style.setProperty('--dialog-viewport', viewport.height + 'px');
      element.style.setProperty('--dialog-offset', viewport.offsetTop + 'px');
      keepFieldVisible(body.current, document.activeElement);
    };
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
    };
  }, []);
  return <IonModal ref={modal} isOpen canDismiss={!busy && !backgrounded} onDidDismiss={onClose}
    className={`day-dialog ${className}`} aria-label={title}>
    <section className="dialog-frame" inert={backgrounded ? '' : undefined}>
      <div className="dialog-heading"><h2>{title}</h2><button className="icon-button" onClick={onClose} disabled={busy} aria-label="Close"><X size={20} /></button></div>
      {toolbar}
      <div className="dialog-body" ref={body} onFocusCapture={({ target }) => {
        requestAnimationFrame(() => keepFieldVisible(body.current, target));
      }}>{children}</div>
      {footer && <footer className="dialog-actions">{footer}</footer>}
    </section>
  </IonModal>;
}

export function Busy({ children }) {
  return <span className="busy"><IonSpinner name="crescent" />{children}</span>;
}

export function PageHeading({ title, onAdd }) {
  return <div className="page-heading">
    <h1>{title}</h1>
    {onAdd && <button className="primary" onClick={onAdd}><Plus size={20} />Add reminder</button>}
  </div>;
}
