import { newId } from './chatStore';
import { transaction, type Database, type SqlRow } from './database';
import { addDays, dayAt, deviceZone, validDate, zoneName, type AgendaItem } from './agenda';
import { calculate, convertUnit } from './calculator';
import { builtInAccents, changeAppearance, defaultAppearance, savedAppearance, undoAppearance, type AppearancePreference } from './appearance';

import type { AgendaDraft } from './agenda';
import { MemoryStore } from './memoryStore';

export type AgendaReceipt = AgendaItem;
export type CommandOrigin = { kind: 'manual' } | { kind: 'chat' | 'model'; sessionId: string };
export type CommandResult<T> =
  | { status: 'result'; value: T }
  | { status: 'needs clarification'; message: string }
  | { status: 'needs confirmation'; operationId: string; revision: string; preview: AgendaDraft }
  | { status: 'error'; message: string };

export type AgendaOperation = { command: 'agenda.create' | 'agenda.update' | 'agenda.delete'; operationId: string };

type ReadCommand =
  | { command: 'calculator'; expression: string }
  | { command: 'convert'; value: number; from: string; to: string }
  | { command: 'date.offset'; date: string; days: number }
  | { command: 'time.offset'; time: string; minutes: number }
  | { command: 'clock.now'; format: 'date' | 'time' }
  | { command: 'agenda.list'; range: 'today' | 'upcoming' };

export interface Checklist {
  id: string;
  title: string;
  items: Array<{ id: string; text: string; done: boolean }>;
}

type ChecklistWrite =
  | { command: 'checklist.save'; id?: string; title: string }
  | { command: 'checklist.delete'; id: string }
  | { command: 'checklist.item.save'; checklistId: string; id?: string; text: string; done: boolean }
  | { command: 'checklist.item.toggle'; checklistId: string; id: string; expected: boolean }
  | { command: 'checklist.item.delete'; checklistId: string; id: string };
type ChecklistCommand = { command: 'checklist.list' } | ChecklistWrite;
type ThemeCommand =
  | { command: 'theme.set'; value: AppearancePreference }
  | { command: 'theme.accent'; color: string; secondary?: boolean }
  | { command: 'theme.reset' }
  | { command: 'theme.undo' };
export interface ChartPoint { label: string; value: number }
type SaveCommand =
  | { command: 'note.create'; operationId: string; text: string }
  | { command: 'checklist.create'; operationId: string; title: string; items: string[] }
  | { command: 'chart.create'; operationId: string; points: ChartPoint[] };
type Command = ReadCommand | ChecklistCommand | ThemeCommand | SaveCommand;
type CommandValue<C extends Command> = C extends { command: 'calculator' | 'convert' } ? number
  : C extends { command: 'date.offset' | 'time.offset' | 'clock.now' } | SaveCommand ? string
  : C extends { command: 'agenda.list' } ? AgendaItem[]
    : C extends { command: 'checklist.list' } ? Checklist[]
      : C extends ThemeCommand ? AppearancePreference : null;

function validateAgenda(input: unknown): AgendaDraft | undefined {
  if (typeof input !== 'object' || input === null) return;
  const { title, localDate, instant, timezone, reminderAt } = input as Record<string, unknown>;
  if (typeof title !== 'string' || !title.trim() || title.trim().length > 120) return;
  if (reminderAt !== undefined
    && (typeof reminderAt !== 'number' || !Number.isSafeInteger(reminderAt) || Math.abs(reminderAt) >= 8.64e15)) return;
  const reminder = typeof reminderAt === 'number' ? { reminderAt } : {};
  if (validDate(localDate) && instant === undefined && timezone === undefined) {
    return { title: title.trim(), localDate, ...reminder };
  }
  if (localDate === undefined && typeof instant === 'number' && Number.isSafeInteger(instant)
    && Math.abs(instant) < 8.64e15 && typeof timezone === 'string') {
    try {
      return { title: title.trim(), instant, timezone: zoneName(timezone), ...reminder };
    } catch {
      return;
    }
  }
}

function sessionOf(origin: CommandOrigin): string | null {
  return origin.kind === 'manual' ? null : origin.sessionId;
}

function sameProposal(row: SqlRow, operation: AgendaOperation, origin: CommandOrigin) {
  return row.command === operation.command && row.session_id === sessionOf(origin)
    && (origin.kind === row.origin || (origin.kind === 'chat' && row.origin === 'model'));
}

function readItem(row: SqlRow): AgendaItem {
  const common = {
    id: String(row.id), title: String(row.title),
    ...(typeof row.due_at === 'number' ? { reminderAt: row.due_at } : {}),
  };
  return row.local_date
    ? { ...common, localDate: String(row.local_date) }
    : { ...common, instant: Number(row.instant), timezone: String(row.timezone) };
}

const agendaRows = `SELECT a.*, r.due_at FROM agenda a
  LEFT JOIN reminders r ON r.event_id = a.id AND r.enabled = 1`;

function validAgendaCommand(command: string) {
  return command === 'agenda.create' || command === 'agenda.update' || command === 'agenda.delete';
}

export class CommandRegistry {
  private listeners = new Set<() => void>();
  private version = 0;
  constructor(private db: Database, private now = Date.now) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  getVersion = () => this.version;

  private changed() {
    this.version += 1;
    this.listeners.forEach(listener => listener());
  }

  event(id: string) {
    const row = this.db.execute(`${agendaRows} WHERE a.id = ?`, [id])[0];
    return row ? readItem(row) : undefined;
  }

  checklist(id: string): Checklist | undefined {
    const row = this.db.execute('SELECT title FROM checklists WHERE id = ?', [id])[0];
    return row ? {
      id,
      title: String(row.title),
      items: this.db.execute('SELECT id, text, done FROM checklist_items WHERE checklist_id = ? ORDER BY sequence', [id])
        .map(item => ({ id: String(item.id), text: String(item.text), done: item.done === 1 })),
    } : undefined;
  }

  chart(id: string): ChartPoint[] | undefined {
    const row = this.db.execute('SELECT points FROM charts WHERE id = ?', [id])[0];
    return row ? JSON.parse(String(row.points)) as ChartPoint[] : undefined;
  }

  execute<C extends Command>(request: C, origin: CommandOrigin): CommandResult<CommandValue<C>> {
    return this.executeCommand(request, origin) as CommandResult<CommandValue<C>>;
  }

  private executeCommand(request: Command, origin: CommandOrigin): CommandResult<number | string | AgendaItem[] | Checklist[] | AppearancePreference | null> {
    if (origin.kind === 'model') return { status: 'error', message: 'Open this command from Verdant.' };
    try {
      if (request.command === 'calculator') return { status: 'result', value: calculate(request.expression) };
      if (request.command === 'convert') {
        return { status: 'result', value: convertUnit(request.value, request.from, request.to) };
      }
      switch (request.command) {
        case 'theme.set':
          if (origin.kind !== 'manual') return { status: 'error', message: 'Open Appearance to change this setting.' };
          return { status: 'result', value: changeAppearance(this.db, request.value) };
        case 'theme.accent':
          if (!/^#[0-9a-f]{6}$/i.test(request.color)) return { status: 'needs clarification', message: 'Choose a color name or a six-digit hex color.' };
          const previous = savedAppearance(this.db);
          const accent = previous.palette === 'custom' ? previous.accent : builtInAccents[previous.palette];
          return { status: 'result', value: changeAppearance(this.db, {
            ...previous, palette: 'custom',
            ...(request.secondary ? { accent, secondary: request.color } : { accent: request.color }),
          }) };
        case 'date.offset': {
          if (!validDate(request.date) || !Number.isSafeInteger(request.days) || Math.abs(request.days) > 3650000) {
            return { status: 'needs clarification', message: 'Use a valid date in YYYY-MM-DD format and a whole number of days.' };
          }
          const result = addDays(request.date, request.days);
          if (!validDate(result)) return { status: 'error', message: 'The result is outside the supported date range.' };
          return { status: 'result', value: result };
        }
        case 'time.offset': {
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(request.time) || !Number.isSafeInteger(request.minutes)
            || Math.abs(request.minutes) > 100000000) {
            return { status: 'needs clarification', message: 'Use a 24-hour time in HH:MM format and a whole number of minutes.' };
          }
          const [hours, mins] = request.time.split(':').map(Number);
          const total = hours * 60 + mins + request.minutes;
          const day = Math.floor(total / 1440);
          const clock = total - day * 1440;
          const pad = (value: number) => String(value).padStart(2, '0');
          return { status: 'result', value: `${pad(Math.floor(clock / 60))}:${pad(clock % 60)}${day ? ` (${day > 0 ? '+' : ''}${day} day${Math.abs(day) === 1 ? '' : 's'})` : ''}` };
        }
        case 'clock.now':
          return { status: 'result', value: request.format === 'date' ? dayAt(this.now()) : new Intl.DateTimeFormat(
            undefined, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' },
          ).format(this.now()) };
        case 'chart.create':
        case 'checklist.create':
        case 'note.create':
          if (origin.kind !== 'chat') return { status: 'error', message: 'Open a saved chat for this action.' };
          return this.createFromChat(request, origin.sessionId);
        case 'theme.reset':
          return { status: 'result', value: changeAppearance(this.db, defaultAppearance) };
        case 'theme.undo':
          return { status: 'result', value: undoAppearance(this.db) };
        case 'checklist.list':
          return { status: 'result', value: this.readChecklists() };
        case 'checklist.save':
        case 'checklist.delete':
        case 'checklist.item.save':
        case 'checklist.item.toggle':
        case 'checklist.item.delete':
          if (origin.kind !== 'manual') return { status: 'error', message: 'Edit checklists from the checklist screen.' };
          this.writeChecklist(request);
          this.changed();
          return { status: 'result', value: null };
      }
      if (request.command !== 'agenda.list' || !['today', 'upcoming'].includes(request.range)) {
        return { status: 'error', message: 'Unknown command.' };
      }
      const zone = deviceZone();
      const today = dayAt(this.now(), zone);
      const items = this.db.execute(agendaRows).map(readItem)
        .map(item => ({ item, date: item.localDate ?? dayAt(item.instant!, zone) }))
        .filter(entry => request.range === 'today' ? entry.date === today : entry.date > today)
        .sort((a, b) => a.date.localeCompare(b.date) || (a.item.instant ?? 0) - (b.item.instant ?? 0)
          || a.item.title.localeCompare(b.item.title));
      return { status: 'result', value: items.map(entry => entry.item) };
    } catch (error) {
      return { status: 'error', message: error instanceof Error ? error.message : 'Could not run this command.' };
    }
  }

  private createFromChat(request: SaveCommand, sessionId: string): CommandResult<string> {
    const id = request.operationId;
    if (!/^[\w-]{1,120}$/.test(id)) throw new Error('Invalid operation ID.');
    const value = transaction(this.db, () => {
      if (!this.db.execute('SELECT id FROM sessions WHERE id = ?', [sessionId]).length) throw new Error('This chat is unavailable.');
      const receipt = this.db.execute('SELECT session_id, command, result FROM receipts WHERE id = ?', [id])[0];
      if (receipt) {
        if (receipt.session_id !== sessionId || receipt.command !== request.command) {
          throw new Error('This operation belongs to another request.');
        }
        return String(receipt.result);
      }
      if (request.command === 'note.create') {
        new MemoryStore(this.db).save(request.text, undefined, id);
      } else if (request.command === 'checklist.create') {
        const title = request.title.trim();
        const items = [...new Set(request.items.map(item => item.trim()))];
        if (!title || title.length > 120 || items.length > 24 || items.some(item => !item || item.length > 160)) {
          throw new Error('Use a checklist title and up to 24 short items.');
        }
        const duplicate = this.db.execute('SELECT title FROM checklists')
          .some(item => String(item.title).toLowerCase() === title.toLowerCase());
        if (duplicate) throw new Error('A checklist with this name exists. Open it in Agenda.');
        this.db.execute('INSERT INTO checklists(id, title) VALUES (?, ?)', [id, title]);
        items.forEach(text => this.writeChecklist({ command: 'checklist.item.save', checklistId: id, text, done: false }));
      } else {
        const points = request.points;
        if (!Array.isArray(points) || points.length < 2 || points.length > 24
          || points.some(point => typeof point.label !== 'string' || !point.label.trim() || point.label.length > 32
            || !Number.isFinite(point.value) || Math.abs(point.value) > 1e9)) {
          throw new Error('Use 2 to 24 labeled numbers, for example Chart: Jan=3, Feb=5.');
        }
        this.db.execute('INSERT INTO charts(id, session_id, points) VALUES (?, ?, ?)', [id, sessionId, JSON.stringify(points)]);
      }
      this.db.execute('INSERT INTO receipts(id, command, result, origin, session_id, revision) VALUES (?, ?, ?, ?, ?, ?)',
        [id, request.command, id, 'chat', sessionId, id]);
      return id;
    });
    this.changed();
    return { status: 'result', value };
  }

  private readChecklists(): Checklist[] {
    const lists = new Map(this.db.execute('SELECT id, title FROM checklists ORDER BY title COLLATE NOCASE, id')
      .map(row => [String(row.id), { id: String(row.id), title: String(row.title), items: [] } as Checklist]));
    for (const row of this.db.execute('SELECT id, text, done, checklist_id FROM checklist_items ORDER BY sequence')) {
      lists.get(String(row.checklist_id))?.items.push({ id: String(row.id), text: String(row.text), done: row.done === 1 });
    }
    return [...lists.values()];
  }

  private writeChecklist(request: ChecklistWrite) {
    const db = this.db;
    switch (request.command) {
      case 'checklist.save': {
        const title = request.title.trim();
        if (!title || title.length > 120) throw new Error('Enter a checklist title of up to 120 characters.');
        if (request.id) db.execute('UPDATE checklists SET title = ? WHERE id = ?', [title, request.id]);
        else db.execute('INSERT INTO checklists(id, title) VALUES (?, ?)', [newId(), title]);
        break;
      }
      case 'checklist.delete':
        db.execute('DELETE FROM checklists WHERE id = ?', [request.id]);
        break;
      case 'checklist.item.save': {
        const text = request.text.trim();
        if (!text || text.length > 160 || typeof request.done !== 'boolean') throw new Error('Enter a checklist item of up to 160 characters.');
        if (request.id) {
          const changed = db.execute('UPDATE checklist_items SET text = ?, done = ? WHERE checklist_id = ? AND id = ? RETURNING id',
            [text, Number(request.done), request.checklistId, request.id]);
          if (!changed.length) throw new Error('This checklist item was removed.');
        } else {
          db.execute('INSERT INTO checklist_items(id, checklist_id, text, done) VALUES (?, ?, ?, ?)',
            [newId(), request.checklistId, text, Number(request.done)]);
        }
        break;
      }
      case 'checklist.item.delete':
        db.execute('DELETE FROM checklist_items WHERE checklist_id = ? AND id = ?', [request.checklistId, request.id]);
        break;
      case 'checklist.item.toggle': {
        if (typeof request.expected !== 'boolean') throw new Error('Invalid checklist state.');
        const changed = db.execute('UPDATE checklist_items SET done = ? WHERE checklist_id = ? AND id = ? AND done = ? RETURNING id',
          [Number(!request.expected), request.checklistId, request.id, Number(request.expected)]);
        if (!changed.length) throw new Error('This checklist item changed. Check its current state.');
        break;
      }
    }
  }

  propose(request: AgendaOperation & { arguments: unknown }, origin: CommandOrigin): CommandResult<AgendaReceipt> {
    if (!validAgendaCommand(request.command) || !/^[\w-]{1,120}$/.test(request.operationId)) {
      return { status: 'error', message: 'Unknown command or invalid operation ID.' };
    }
    const args = request.arguments as { id?: unknown; draft?: unknown } | null;
    const eventId = request.command !== 'agenda.create' && typeof args?.id === 'string' ? args.id : null;
    if (request.command !== 'agenda.create' && !eventId) return { status: 'error', message: 'Choose an agenda entry.' };
    if (origin.kind === 'model' && request.command !== 'agenda.create') {
      return { status: 'error', message: 'Open the agenda to change an existing entry.' };
    }
    const db = this.db;
    try {
      return transaction(db, () => {
        const sessionId = sessionOf(origin);
        if (sessionId !== null && !db.execute('SELECT id FROM sessions WHERE id = ?', [sessionId]).length) {
          return { status: 'error', message: 'This chat is unavailable.' };
        }
        if (db.execute('SELECT id FROM receipts WHERE id = ?', [request.operationId]).length) {
          return { status: 'error', message: 'This operation was already confirmed.' };
        }
        const previous = db.execute('SELECT * FROM proposals WHERE id = ?', [request.operationId])[0];
        if (previous && !sameProposal(previous, request, origin)) {
          return { status: 'error', message: 'This proposal belongs to another request.' };
        }
        const existing = eventId ? db.execute(`${agendaRows} WHERE a.id = ?`, [eventId])[0] : null;
        if (eventId && !existing) return { status: 'error', message: 'This agenda entry was removed.' };
        const preview = request.command === 'agenda.delete' && existing ? readItem(existing)
          : validateAgenda(request.command === 'agenda.create' ? request.arguments : args?.draft);
        if (!preview) return { status: 'needs clarification', message: 'Enter a title and a valid date or time and time zone.' };
        if (request.command !== 'agenda.delete' && preview.reminderAt !== undefined && preview.reminderAt <= this.now()) {
          return { status: 'needs clarification', message: 'Choose a future time for this reminder.' };
        }
        const revision = newId();
        db.execute(`INSERT INTO proposals(id, session_id, command, origin, arguments, revision)
          VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET origin = excluded.origin,
            arguments = excluded.arguments, revision = excluded.revision`,
          [request.operationId, sessionId, request.command, origin.kind,
            JSON.stringify({ preview, eventId, before: existing ? readItem(existing) : null }), revision]);
        return { status: 'needs confirmation', operationId: request.operationId, revision, preview };
      });
    } catch {
      return { status: 'error', message: 'Could not prepare the agenda preview.' };
    }
  }

  confirm(request: AgendaOperation & { revision: string }, origin: CommandOrigin): CommandResult<AgendaReceipt> {
    if (origin.kind === 'model' || !validAgendaCommand(request.command)) {
      return { status: 'error', message: 'An agenda write needs confirmation from the user.' };
    }
    const db = this.db;
    try {
      const result = transaction<CommandResult<AgendaReceipt>>(db, () => {
        const committed = db.execute('SELECT * FROM receipts WHERE id = ?', [request.operationId])[0];
        if (committed) {
          if (committed.command !== request.command || committed.revision !== request.revision
            || committed.origin !== origin.kind || committed.session_id !== sessionOf(origin)) {
            return { status: 'error', message: 'This confirmation belongs to another request.' };
          }
          return { status: 'result', value: JSON.parse(String(committed.result)) as AgendaReceipt };
        }
        const pending = db.execute('SELECT * FROM proposals WHERE id = ?', [request.operationId])[0];
        if (!pending || !sameProposal(pending, request, origin) || pending.revision !== request.revision) {
          return { status: 'error', message: 'Review the latest preview before confirming.' };
        }
        const proposal = JSON.parse(String(pending.arguments));
        const draft = validateAgenda(proposal.preview ?? proposal);
        if (!draft) return { status: 'needs clarification', message: 'Check the date and time zone.' };
        const value = { ...draft, id: request.command === 'agenda.create' ? request.operationId : String(proposal.eventId) };
        if (request.command !== 'agenda.create') {
          const existing = db.execute(`${agendaRows} WHERE a.id = ?`, [value.id])[0];
          if (!existing || JSON.stringify(readItem(existing)) !== JSON.stringify(proposal.before)) {
            return { status: 'error', message: 'This agenda entry changed. Open it again and review the latest details.' };
          }
        }
        if (request.command === 'agenda.delete') {
          db.execute('DELETE FROM agenda WHERE id = ?', [value.id]);
        } else {
          if (value.reminderAt !== undefined && value.reminderAt <= this.now()) {
            return { status: 'needs clarification', message: 'Choose a future time for this reminder.' };
          }
          const values = [value.title, value.instant ?? null, value.timezone ?? null, value.localDate ?? null];
          if (request.command === 'agenda.create') {
            db.execute(`INSERT INTO agenda(id, session_id, title, instant, timezone, local_date)
              VALUES (?, ?, ?, ?, ?, ?)`, [value.id, sessionOf(origin), ...values]);
          } else {
            db.execute('UPDATE agenda SET title = ?, instant = ?, timezone = ?, local_date = ? WHERE id = ?',
              [...values, value.id]);
          }
          if (value.reminderAt === undefined) db.execute('DELETE FROM reminders WHERE event_id = ?', [value.id]);
          else db.execute(`INSERT INTO reminders(id, event_id, due_at, enabled) VALUES (?, ?, ?, 1)
            ON CONFLICT(event_id) DO UPDATE SET due_at = excluded.due_at, enabled = 1`,
            [`agenda-${value.id}`, value.id, value.reminderAt]);
        }
        db.execute('INSERT INTO receipts(id, command, result, origin, session_id, revision) VALUES (?, ?, ?, ?, ?, ?)',
          [request.operationId, request.command, JSON.stringify(value), origin.kind, sessionOf(origin), request.revision]);
        db.execute('DELETE FROM proposals WHERE id = ?', [request.operationId]);
        return { status: 'result', value };
      });
      if (result.status === 'result') this.changed();
      return result;
    } catch {
      return { status: 'error', message: 'The agenda entry could not be saved.' };
    }
  }

  discard(operation: AgendaOperation, origin: CommandOrigin) {
    const row = this.db.execute('SELECT * FROM proposals WHERE id = ?', [operation.operationId])[0];
    if (row && sameProposal(row, operation, origin)) this.db.execute('DELETE FROM proposals WHERE id = ?', [operation.operationId]);
  }
}
