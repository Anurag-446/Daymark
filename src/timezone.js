import { FixedOffsetZone, IANAZone } from 'luxon';

const aliases = new Map([
  ['Asia/Calcutta', 'Asia/Kolkata'],
  ['Asia/Katmandu', 'Asia/Kathmandu'],
]);

export function supportedTimeZone(zone) {
  const value = zone?.trim();
  if (!value) return null;
  const offset = /^(?:UTC|GMT)?([+-])(\d{1,2})(?::?(\d{2}))?$/i.exec(value);
  if (offset) {
    const [, sign, hours, minutes = '00'] = offset;
    const total = Number(hours) * 60 + Number(minutes);
    if (Number(minutes) >= 60 || total > 14 * 60) return null;
    return FixedOffsetZone.instance(sign === '-' ? -total : total).name;
  }
  const preferred = aliases.get(value) || value;
  if (IANAZone.isValidZone(preferred)) return preferred;
  return IANAZone.isValidZone(value) ? value : null;
}

export function deviceTimeZone() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return supportedTimeZone(zone) || FixedOffsetZone.instance(-new Date().getTimezoneOffset()).name;
}

export async function timeZoneAtCurrentLocation() {
  const { Geolocation } = await import('@capacitor/geolocation');
  const { coords } = await Geolocation.getCurrentPosition({
    enableHighAccuracy: false, timeout: 12000, maximumAge: 60000,
  });
  const { default: lookup } = await import('@photostructure/tz-lookup');
  return supportedTimeZone(lookup(coords.latitude, coords.longitude));
}
