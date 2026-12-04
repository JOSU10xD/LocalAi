import type { Engine } from '../agent/orchestrator';
import type { ChartPoint } from './commands';
import { addDays, dayAt, deviceZone, fieldsFor, validDate, type AgendaFields } from './agenda';

export type ChatCommand =
  | { command: 'calculator'; expression: string }
  | { command: 'convert'; value: number; from: string; to: string }
  | { command: 'date.offset'; date: string; days: number }
  | { command: 'time.offset'; time: string; minutes: number }
  | { command: 'clock.now'; format: 'date' | 'time' }
  | { command: 'chart.create'; points: ChartPoint[] }
  | { command: 'note.create'; text: string }
  | { command: 'checklist.create'; title: string; items: string[] }
  | { command: 'checklist.show'; title: string }
  | { command: 'agenda.list'; range: 'today' | 'upcoming' }
  | { command: 'agenda.create'; fields?: AgendaFields; reminder: boolean };

export function parseChatCommand(text: string, now = Date.now()): ChatCommand | undefined {
  const raw = text.trim();
  const question = raw.replace(/[?!.]$/, '').trim();
  const note = /^(?:save|add) (?:a )?note\s*:\s*([\s\S]*)$/i.exec(raw);
  if (note) return { command: 'note.create', text: note[1] };
  const createChecklist = /^(?:create|new) (?:a )?checklist\s+([^:]+)(?::\s*(.*))?$/i.exec(raw);
  if (createChecklist) return { command: 'checklist.create', title: createChecklist[1],
    items: createChecklist[2] ? createChecklist[2].split(',') : [] };
  const chart = /^chart\s*:\s*(.*)$/i.exec(raw);
  if (chart) return { command: 'chart.create', points: chart[1].split(',').map(part => {
    const point = /^\s*(.+?)\s*=\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*$/.exec(part);
    return { label: point?.[1] ?? '', value: point ? Number(point[2]) : NaN };
  }) };
  if (/^(?:what(?:'s| is) )?(?:the )?(?:current |local )?time(?: now)?$/i.test(question)) return { command: 'clock.now', format: 'time' };
  if (/^(?:what(?:'s| is) )?(?:the )?(?:current |local )?date(?: today)?$/i.test(question)
    || /^(?:what(?:'s| is) )?today'?s date$/i.test(question)) return { command: 'clock.now', format: 'date' };
  const checklist = /^show\s+(?:my\s+)?checklist\s*:?\s+(.+)$/i.exec(question);
  if (checklist) return { command: 'checklist.show', title: checklist[1].trim() };
  const offset = /^(?:what is\s+)?(add|subtract)\s+(\d+)\s+(days?|hours?|minutes?)\s+(?:to|from)\s+(\d{4}-\d{2}-\d{2}|today|tomorrow|\d{2}:\d{2})$/i.exec(question);
  if (offset) {
    const [, verb, amount, unit, target] = offset;
    const count = Number(amount) * (verb.toLowerCase() === 'subtract' ? -1 : 1);
    if (/^days?/i.test(unit)) {
      const date = target.toLowerCase() === 'today' ? dayAt(now)
        : target.toLowerCase() === 'tomorrow' ? addDays(dayAt(now), 1) : target;
      return { command: 'date.offset', date, days: count };
    }
    return { command: 'time.offset', time: target, minutes: count * (/^hour/i.test(unit) ? 60 : 1) };
  }
  const conversion = /^(?:convert\s+)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(°?[a-z]{1,4})\s+(?:to|in)\s+(°?[a-z]{1,4})$/i.exec(question);
  if (conversion) return { command: 'convert', value: Number(conversion[1]), from: conversion[2], to: conversion[3] };

  const expression = question.replace(/^(?:calculate|calc|what is)\s*:?\s*/i, '').trim();
  if ((/\d/.test(expression) && /^[-+*/%^().×÷−\d\s=]+$/.test(expression) && !validDate(expression)
    && /[-+*/%^×÷−=]/.test(expression)) || /^(calculate|calc)\b/i.test(question)) {
    return { command: 'calculator', expression: expression.replace(/[=]\s*$/, '').trim() };
  }
  if (/^(?:show\s+(?:me\s+)?|what(?:'s| is)\s+(?:on\s+)?)?(?:my\s+)?(?:(?:agenda|events)(?:\s+(?:for\s+)?today)?|today'?s\s+(?:agenda|events))$/i.test(question)) {
    return { command: 'agenda.list', range: 'today' };
  }
  if (/^(?:show\s+(?:me\s+)?|what(?:'s| is)\s+)?(?:my\s+)?upcoming\s+(?:agenda|events)$/i.test(question)) {
    return { command: 'agenda.list', range: 'upcoming' };
  }
  const event = /^(schedule|add\s+(?:an?\s+)?event|(?:set\s+)?(?:an?\s+)?reminder(?:\s+(?:for|to))?|remind me(?:\s+to)?)\b\s*(.*)$/i.exec(question);
  if (!event || /^schedule\s+(?:ideas|example|template|suggestions)\b/i.test(question)) return;
  const reminder = /remind/i.test(event[1]);
  const parsed = /^(.+?)\s+(?:on\s+)?(\d{4}-\d\d-\d\d|today|tomorrow)(?:\s+(?:at\s+)?(\d{1,2}:\d\d)(?:\s+(\S+))?)?$/i.exec(event[2]);
  if (!parsed) return { command: 'agenda.create', reminder };
  const today = dayAt(now);
  const date = parsed[2].toLowerCase() === 'tomorrow' ? addDays(today, 1) : parsed[2].toLowerCase() === 'today' ? today : parsed[2];
  return { command: 'agenda.create', reminder, fields: {
    title: parsed[1].trim(), date, time: parsed[3]?.padStart(5, '0') ?? '',
    timezone: parsed[4] ?? deviceZone(), reminder,
  } };
}

export async function proposeAgendaFields(question: string, engine: Engine, reminder: boolean, now = Date.now()): Promise<AgendaFields> {
  const defaults = { ...fieldsFor(undefined, now), reminder, date: '' };
  try {
    const result = await engine.completion({
      messages: [
        { role: 'system', content: `Return a JSON object with title, date, time, timezone. Today is ${dayAt(now)} in ${defaults.timezone}. Use YYYY-MM-DD and 24-hour HH:MM. Leave ambiguous or absent fields empty. A calendar form will ask the user to confirm.` },
        { role: 'user', content: question.slice(0, 700) },
      ],
      response_format: { type: 'json_object' },
      n_predict: 150, temperature: 0, top_p: 1, repeat_penalty: 1,
    }, () => {});
    const value = JSON.parse(result.text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim());
    return {
      ...defaults,
      title: typeof value.title === 'string' ? value.title.trim().slice(0, 120) : '',
      date: validDate(value.date) ? value.date : '',
      time: typeof value.time === 'string' ? value.time.trim().slice(0, 5) : '',
      timezone: typeof value.timezone === 'string' ? value.timezone.trim().slice(0, 80) || defaults.timezone : defaults.timezone,
    };
  } catch {
    return defaults;
  }
}
