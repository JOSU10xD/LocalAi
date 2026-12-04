export type AgendaDraft = { title: string; reminderAt?: number } & (
  { localDate: string; instant?: never; timezone?: never }
  | { localDate?: never; instant: number; timezone: string }
);

export type AgendaItem = AgendaDraft & { id: string };

export interface AgendaFields {
  title: string;
  date: string;
  time: string;
  timezone: string;
  choice?: number;
  reminder: boolean;
}

export function zoneName(timezone: string) {
  if (!/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(timezone)) throw new Error('Enter an IANA time zone, such as Asia/Kolkata.');
  return new Intl.DateTimeFormat('en', { timeZone: timezone }).resolvedOptions().timeZone;
}

export function deviceZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function validDate(date: unknown): date is string {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date.startsWith('0000')) return false;
  const instant = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === date;
}

const wallFormat = new Map<string, Intl.DateTimeFormat>();
function wallTime(instant: number, zone: string) {
  let format = wallFormat.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, calendar: 'gregory', numberingSystem: 'latn',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    if (wallFormat.size >= 30) wallFormat.clear();
    wallFormat.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]));
  return { date: `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function dayAt(instant: number, zone = deviceZone()) {
  return wallTime(instant, zone).date;
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

export function wallTimeChoices(date: string, time: string, zone: string) {
  if (!validDate(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return [];
  const utc = Date.parse(`${date}T${time}:00Z`);
  const offsets = new Set<number>();
  for (let hours = -36; hours <= 36; hours += 6) {
    const sample = utc + hours * 3600000;
    const local = wallTime(sample, zone);
    offsets.add(Date.parse(`${local.date}T${local.time}:00Z`) - sample);
  }
  return [...offsets].map(offset => utc - offset).filter(candidate => {
    const local = wallTime(candidate, zone);
    return local.date === date && local.time === time;
  }).sort((a, b) => a - b);
}

export function normalizeAgenda(fields: AgendaFields): { draft?: AgendaDraft; message?: string; choices?: number[] } {
  const title = fields.title.trim();
  if (!title || title.length > 120 || !validDate(fields.date)) {
    return { message: 'Enter a title and a date in YYYY-MM-DD format.' };
  }
  if (!fields.time && !fields.reminder) return { draft: { title, localDate: fields.date } };
  try {
    const timezone = zoneName(fields.timezone);
    const choices = wallTimeChoices(fields.date, fields.time || '09:00', timezone);
    if (!choices.length) return { message: 'That local time does not exist. Choose another time using HH:MM.' };
    if (choices.length > 1 && !choices.includes(fields.choice ?? NaN)) {
      return { choices, message: 'This local time occurs twice. Choose which occurrence to use.' };
    }
    const instant = choices.length > 1 ? fields.choice! : choices[0];
    const reminder = fields.reminder ? { reminderAt: instant } : {};
    const draft = fields.time ? { title, instant, timezone, ...reminder } : { title, localDate: fields.date, ...reminder };
    return { draft };
  } catch {
    return { message: 'Enter a valid IANA time zone, such as Asia/Kolkata.' };
  }
}

export function fieldsFor(item?: AgendaItem, now = Date.now()): AgendaFields {
  const timezone = item?.timezone ?? deviceZone();
  const wall = item?.instant === undefined ? { date: item?.localDate ?? dayAt(now, timezone), time: '' }
    : wallTime(item.instant, timezone);
  return { title: item?.title ?? '', ...wall, timezone, choice: item?.instant, reminder: item?.reminderAt !== undefined };
}

export function displayAgenda(item: AgendaDraft) {
  if (item.localDate) return `${item.localDate} · All day`;
  const { instant, timezone } = item as { instant: number; timezone: string };
  const text = new Intl.DateTimeFormat(undefined, {
    timeZone: timezone, year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(instant);
  return `${text} · ${timezone}`;
}
