import { AgentOrchestrator, type Engine } from '../src/agent/orchestrator';
import { routeIntent } from '../src/agent/intent';
import { MODELS } from '../src/models';
import { normalizeAgenda, wallTimeChoices } from '../src/services/agenda';
import { calculate, convertUnit } from '../src/services/calculator';
import { parseChatCommand, proposeAgendaFields } from '../src/services/chatCommands';
import { CommandRegistry, type AgendaOperation, type CommandOrigin } from '../src/services/commands';
import { createSession } from '../src/services/chatStore';
import { initializeDatabase, type Database, type SqlRow } from '../src/services/database';
import { ReminderService, type NotificationAdapter, type ReminderTrigger } from '../src/services/reminders';

const { DatabaseSync } = process.getBuiltinModule('node:sqlite') as typeof import('node:sqlite');
const manual = { kind: 'manual' } as const;
const start = Date.parse('2026-01-15T10:00:00Z');
let sqlite: InstanceType<typeof DatabaseSync>;
let db: Database;
let now: number;
let commands: CommandRegistry;

beforeEach(() => {
  sqlite = new DatabaseSync(':memory:');
  db = { execute: (sql, parameters = []) => sqlite.prepare(sql).all(...parameters) as SqlRow[] };
  initializeDatabase(db);
  now = start;
  commands = new CommandRegistry(db, () => now);
});
afterEach(() => sqlite.close());

function prepare(operation: AgendaOperation, args: unknown, origin: CommandOrigin = manual) {
  const proposal = commands.propose({ ...operation, arguments: args }, origin);
  if (proposal.status !== 'needs confirmation') throw new Error('Expected an agenda preview');
  return { ...operation, revision: proposal.revision };
}

function fakeNotifications() {
  const pending = new Map<string, ReminderTrigger>();
  let allowed = true;
  const adapter = {
    allowed: jest.fn(async () => allowed),
    request: jest.fn(async () => allowed),
    pending: jest.fn(async () => [...pending.values()]),
    schedule: jest.fn(async (item: ReminderTrigger) => { pending.set(item.id, item); }),
    cancel: jest.fn(async (id: string) => { pending.delete(id); }),
  } satisfies NotificationAdapter;
  return { adapter, pending, setAllowed: (value: boolean) => { allowed = value; } };
}

it('uses bounded arithmetic with precedence, unary signs, and deterministic conversion', () => {
  expect(calculate('-(3 + 2) × 4 + 2^3^2')).toBe(492);
  expect(calculate('2^-2 + 0.1 + .2')).toBe(0.55);
  expect(calculate('11%4')).toBe(3);
  for (const expression of ['1 / 0', '1+2 garbage', '(1 + 2', '2^1001', '('.repeat(25) + '1' + ')'.repeat(25)]) {
    expect(() => calculate(expression)).toThrow();
  }
  expect(convertUnit(10, 'km', 'm')).toBe(10000);
  expect(convertUnit(32, '°F', 'C')).toBe(0);
  expect(() => convertUnit(10, 'kg', 'm')).toThrow();
});

it.each(MODELS.map(model => model.id))('routes clear commands on %s without a model completion', async () => {
  const agent = new AgentOrchestrator();
  const engine = { completion: jest.fn(), stopCompletion: jest.fn() } as Engine;
  agent.attachEngine(engine);
  const origin = { kind: 'chat', sessionId: createSession(db) } as const;
  const arithmetic = parseChatCommand('What is (7+3) × 4?');
  if (arithmetic?.command !== 'calculator') throw new Error('Calculator route expected');
  await agent.send('What is (7+3) × 4?', { localReply: () => {
    const result = commands.execute(arithmetic, origin);
    return result.status === 'result' ? String(result.value) : 'error';
  } });
  const today = parseChatCommand('What is on my agenda today?');
  expect(today).toEqual({ command: 'agenda.list', range: 'today' });
  expect(commands.execute(arithmetic, manual)).toEqual({ status: 'result', value: 40 });
  expect(agent.snapshot().at(-1)?.text).toBe('40');
  expect(engine.completion).not.toHaveBeenCalled();
});

it('keeps an ambiguous model proposal editable and falls back to a blank date on invalid output', async () => {
  const engine: Engine = {
    completion: jest.fn().mockResolvedValueOnce({ text: '{"title":"Gym","date":"2026-01-16","time":"18:30","timezone":"Asia/Kolkata"}' })
      .mockResolvedValueOnce({ text: 'Saving to your calendar now' }),
    stopCompletion: jest.fn(),
  };
  expect(parseChatCommand('Schedule gym next afternoon', now)).toEqual({ command: 'agenda.create', reminder: false });
  const typed = await proposeAgendaFields('Remind me to go to gym tomorrow afternoon', engine, true, now);
  expect(typed).toMatchObject({ title: 'Gym', date: '2026-01-16', time: '18:30', timezone: 'Asia/Kolkata', reminder: true });
  expect((await proposeAgendaFields('Schedule lunch next week', engine, false, now)).date).toBe('');
  expect(db.execute('SELECT * FROM agenda')).toEqual([]);
  expect(parseChatCommand('Schedule lunch tomorrow at 9:15 Asia/Kolkata', now)).toMatchObject({
    command: 'agenda.create', fields: { title: 'lunch', time: '09:15', timezone: 'Asia/Kolkata' },
  });
  expect(parseChatCommand('2026-01-16', now)).toBeUndefined();
});

it('clarifies DST gaps and repeated local times before a write', () => {
  const base = { title: 'Meeting', timezone: 'America/New_York', reminder: true };
  expect(normalizeAgenda({ ...base, date: '2026-03-08', time: '02:30' }).message).toContain('does not exist');
  const date = '2026-11-01';
  const time = '01:30';
  const choices = wallTimeChoices(date, time, base.timezone);
  expect(choices).toEqual([Date.parse('2026-11-01T05:30Z'), Date.parse('2026-11-01T06:30Z')]);
  expect(normalizeAgenda({ ...base, date, time }).choices).toEqual(choices);
  expect(normalizeAgenda({ ...base, date, time, choice: choices[1] }).draft)
    .toEqual({ title: 'Meeting', instant: choices[1], timezone: 'America/New_York', reminderAt: choices[1] });
});

it('updates one stable reminder after confirmed edits and cancels it after deletion', async () => {
  const fake = fakeNotifications();
  const reminders = new ReminderService(db, fake.adapter, () => now);
  const create = prepare({ command: 'agenda.create', operationId: 'meeting' }, {
    title: 'Review', instant: now + 60000, timezone: 'UTC', reminderAt: now + 60000,
  });
  expect(fake.pending.size).toBe(0);
  const receipt = commands.confirm(create, manual);
  expect(commands.confirm(create, manual)).toEqual(receipt);
  await reminders.reconcile();
  expect(fake.pending.get('agenda-meeting')?.at).toBe(now + 60000);
  await reminders.reconcile();
  expect(fake.adapter.schedule).toHaveBeenCalledTimes(1);
  const edit = prepare({ command: 'agenda.update', operationId: 'change' }, {
    id: 'meeting', draft: { title: 'Updated review', instant: now + 120000, timezone: 'UTC', reminderAt: now + 120000 },
  });
  expect(commands.confirm(edit, manual).status).toBe('result');
  await reminders.reconcile();
  expect(fake.pending.size).toBe(1);
  expect(fake.pending.get('agenda-meeting')).toMatchObject({ at: now + 120000, title: 'Updated review' });
  const deletion = prepare({ command: 'agenda.delete', operationId: 'remove' }, { id: 'meeting' });
  expect(commands.confirm(deletion, manual).status).toBe('result');
  await reminders.reconcile();
  expect(fake.adapter.cancel).toHaveBeenCalledWith('agenda-meeting');
  expect(fake.pending.size).toBe(0);
});

it('retains agenda data when permission is denied, retries failure, and keeps one inactivity nudge', async () => {
  const fake = fakeNotifications();
  const reminders = new ReminderService(db, fake.adapter, () => now);
  const event = prepare({ command: 'agenda.create', operationId: 'future' }, {
    title: 'Future event', localDate: '2026-02-02', reminderAt: now + 10 * 3600000,
  });
  commands.confirm(event, manual);
  fake.setAllowed(false);
  expect(await reminders.reconcile()).toEqual({ allowed: false, failed: 0 });
  expect(fake.pending.size).toBe(0);
  const upcoming = commands.execute({ command: 'agenda.list', range: 'upcoming' }, manual);
  expect(upcoming.status === 'result' && upcoming.value.map(item => item.id)).toEqual(['future']);
  fake.setAllowed(true);
  fake.adapter.schedule.mockRejectedValueOnce(new Error('OS temporarily unavailable'));
  expect(await reminders.reconcile()).toEqual({ allowed: true, failed: 1 });
  expect(await reminders.reconcile()).toEqual({ allowed: true, failed: 0 });
  await reminders.setNudgeHours(24);
  expect(fake.pending.get('verdant-inactivity')?.at).toBe(now + 24 * 3600000);
  now += 3600000;
  await reminders.recordForegroundUse();
  await reminders.setNudgeHours(48);
  expect(fake.pending.get('verdant-inactivity')?.at).toBe(now + 48 * 3600000);
  expect(fake.pending.size).toBe(2);
  await reminders.setNudgeHours(0);
  expect(fake.pending.size).toBe(1);
  fake.setAllowed(false);
  await reminders.reconcile();
  expect(fake.pending.size).toBe(0);
  expect(db.execute('SELECT id FROM agenda')).toEqual([{ id: 'future' }]);
});

it('creates, edits, checks, and deletes user-owned checklists through the registry', () => {
  expect(commands.execute({ command: 'checklist.save', title: ' ' }, manual).status).toBe('error');
  expect(commands.execute({ command: 'checklist.save', title: 'Packing' }, manual).status).toBe('result');
  let response = commands.execute({ command: 'checklist.list' }, manual);
  if (response.status !== 'result') throw new Error('Checklists were unavailable');
  const [list] = response.value;
  commands.execute({ command: 'checklist.item.save', checklistId: list.id, text: 'Passport', done: false }, manual);
  response = commands.execute({ command: 'checklist.list' }, manual);
  if (response.status !== 'result') throw new Error('Checklists were unavailable');
  const [item] = response.value[0].items;
  commands.execute({
    command: 'checklist.item.save', checklistId: list.id, id: item.id, text: 'Passport and ID', done: true,
  }, manual);
  commands.execute({ command: 'checklist.save', id: list.id, title: 'Trip packing' }, manual);
  expect(commands.execute({ command: 'checklist.list' }, manual)).toEqual({
    status: 'result', value: [{ id: list.id, title: 'Trip packing', items: [{ id: item.id, text: 'Passport and ID', done: true }] }],
  });
  expect(commands.execute({ command: 'checklist.delete', id: list.id }, {
    kind: 'model', sessionId: 'untrusted',
  }).status).toBe('error');
  commands.execute({ command: 'checklist.delete', id: list.id }, manual);
  expect(db.execute('SELECT * FROM checklist_items')).toEqual([]);
});
it('runs local date and time arithmetic before attaching an inference engine', async () => {
  const agent = new AgentOrchestrator();
  const date = parseChatCommand('Add 2 days to 2024-02-28');
  const time = parseChatCommand('Subtract 35 minutes from 00:20');
  if (date?.command !== 'date.offset' || time?.command !== 'time.offset') throw new Error('Missing date or time command');
  expect(commands.execute(time, manual)).toEqual({ status: 'result', value: '23:45 (-1 day)' });
  await agent.send('Add 2 days to 2024-02-28', { localReply: engine => {
    expect(engine).toBeNull();
    const result = commands.execute(date, manual);
    return result.status === 'result' ? result.value : 'Failed';
  } });
  expect(agent.snapshot().at(-1)?.text).toBe('2024-03-01');
  expect(routeIntent('Save note: weather observations')).toMatchObject({
    kind: 'command', request: { command: 'note.create', text: 'weather observations' },
  });
});
