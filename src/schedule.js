import { DateTime } from 'luxon';

export const occurrenceKey = (id, date) => [id, date].join('/');
const atLocal = (date, time, zone) => DateTime.fromISO((date + 'T' + time), { zone });
const formatClock = (time) => DateTime.fromISO('2000-01-01T' + time).toFormat('h:mm a');

function alertTimes(reminder, due) {
  if (reminder.category === 'subscription' || reminder.category === 'travel') {
    const days = reminder.category === 'subscription' ? [2, 1] : [1];
    return days.map((lead) => ({
      lead,
      at: atLocal(due.minus({ days: lead }).toISODate(), reminder.alert_time, reminder.timezone),
    }));
  }
  return [{ lead: 0, at: due }];
}

export function occurrences(reminder, until) {
  const start = DateTime.fromISO(reminder.date, { zone: reminder.timezone });
  if (!start.isValid) return [];
  const unit = { daily: 'days', monthly: 'months', yearly: 'years' }[reminder.recurrence];
  if (!unit) return [start.toISODate()];
  const created = DateTime.fromISO(reminder.created_at || '', { zone: reminder.timezone }).startOf('day');
  const first = created.isValid && created > start ? created : start;
  const yearDifference = first.year - start.year;
  const initial = { days: first.diff(start, 'days').days, months: yearDifference * 12 + first.month - start.month, years: yearDifference }[unit] || 0;
  const dates = [];
  for (let index = initial; ; index++) {
    // Derive every date from the original anchor to preserve the 31st and leap day.
    const cursor = index ? start.plus({ [unit]: index }) : start;
    const date = cursor.toISODate();
    if (date > until) break;
    if (cursor >= first) dates.push(date);
  }
  return dates;
}

export function makeAgenda(reminders, completions, now) {
  const horizon = now.plus({ days: 400 }).toISODate();
  const done = new Map(completions.map((entry) => [occurrenceKey(entry.reminder_id, entry.occurrence), entry]));
  return reminders.flatMap((reminder) => {
    const until = reminder.date > horizon ? reminder.date : horizon;
    return occurrences(reminder, until).map((date) => {
      const key = occurrenceKey(reminder.id, date);
      const due = atLocal(date, reminder.time, reminder.timezone);
      return { key, date, reminder, completed: done.get(key), due, alerts: alertTimes(reminder, due) };
    });
  }).sort((a, b) => a.due.toMillis() - b.due.toMillis() || a.reminder.title.localeCompare(b.reminder.title));
}

export function nextPerReminder(agenda, today) {
  const selected = new Map();
  for (const row of agenda) {
    if (row.completed) continue;
    const previous = selected.get(row.reminder.id);
    if (!previous || previous.date < today) selected.set(row.reminder.id, row);
  }
  return [...selected.values()].sort((a, b) => a.due.toMillis() - b.due.toMillis());
}

export function alertMessage(row, lead) {
  if (row.reminder.category === 'subscription') return lead === 2 ? 'Renews in 2 days.' : 'Renews tomorrow.';
  if (row.reminder.category === 'travel') return 'Your journey is tomorrow at ' + formatClock(row.reminder.time) + '.';
  if (row.reminder.category === 'occasion') return 'Your special date is today.';
  return 'Your scheduled task is due.';
}

export function elapsedAlerts(agenda, now) {
  return agenda.flatMap((row) => {
    if (row.completed) return [];
    const elapsed = row.alerts.filter((alert) => alert.at <= now);
    return elapsed.length ? [{ row, alert: elapsed.at(-1) }] : [];
  }).sort((a, b) => b.alert.at.toMillis() - a.alert.at.toMillis());
}
