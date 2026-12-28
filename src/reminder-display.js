// Use the same moment for the date label and the order of the list. A renewal
// can appear in today's list even when its billing date is later in the week.
export function displayMoment(row, now, day) {
  const event = { at: row.due, alert: false };
  if (row.completed || !row.alerts[0]?.lead) return event;
  const next = day
    ? row.alerts.find(({ at }) => at.toISODate() === day)
    : row.alerts.find(({ at }) => at > now) ||
      row.alerts.find(({ at }) => at.toISODate() === now.toISODate());
  return next ? { at: next.at, alert: true } : event;
}

export function byDisplayTime(rows, now, day) {
  return rows.map((row) => ({ row, at: displayMoment(row, now, day).at }))
    .sort((a, b) => a.at - b.at)
    .map(({ row }) => row);
}
