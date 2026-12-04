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

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

export function parseTimeToken(raw: string): string | undefined {
  const clean = raw.trim().toLowerCase();
  if (clean === 'noon') return '12:00';
  if (clean === 'midnight') return '00:00';
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(clean);
  if (!m) return;
  let hour = Number(m[1]);
  const minute = m[2] ? Number(m[2]) : 0;
  const meridiem = m[3]?.toLowerCase();
  if (minute < 0 || minute > 59) return;
  if (meridiem) {
    if (hour < 1 || hour > 12) return;
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
  } else if (hour < 0 || hour > 23 || !m[2]) {
    return;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function parseDateToken(raw: string, now = Date.now()): string | undefined {
  const clean = raw.trim().toLowerCase();
  const today = dayAt(now);
  if (clean === 'today' || clean === 'tonight') return today;
  if (clean === 'tomorrow') return addDays(today, 1);
  if (validDate(clean)) return clean;
  const inDays = /^in\s+(\d+)\s+days?$/i.exec(clean);
  if (inDays) return addDays(today, Number(inDays[1]));
  const nextDay = /^(?:next\s+|on\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/i.exec(clean);
  if (nextDay) {
    const targetDow = WEEKDAYS.indexOf(nextDay[1].toLowerCase());
    const currentDow = new Date(`${today}T12:00:00Z`).getUTCDay();
    const delta = ((targetDow - currentDow + 7) % 7) || 7;
    return addDays(today, delta);
  }
  return;
}

export function isAffirmativeReply(text: string): boolean {
  return /^(?:yes|yeah|yep|yup|confirm|confirmed|ok|okay|sure|save|save it|do it|add it|go ahead|sounds good|please do)[.!]*$/i.test(text.trim());
}

export function isCancellationReply(text: string): boolean {
  return /^(?:no|nope|nah|cancel|never ?mind|stop|discard|don't|do not|forget it)[.!]*$/i.test(text.trim());
}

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
  const cleanedEvent = question.replace(/^(?:please\s+|can you\s+|could you\s+|would you\s+)/i, '').trim();
  const event = /^(schedule|book|plan|add\s+(?:an?\s+)?(?:event|task|appointment|meeting)|(?:set\s+)?(?:an?\s+)?reminder(?:\s+(?:for|to))?|remind me(?:\s+to)?)\b\s*(.*)$/i.exec(cleanedEvent);
  if (!event || /^schedule\s+(?:ideas|example|template|suggestions)\b/i.test(cleanedEvent)) return;
  const reminder = /remind/i.test(event[1]);
  let body = event[2].trim();
  if (!body) return { command: 'agenda.create', reminder };

  let timezone = deviceZone();
  const tzMatch = /\b([A-Za-z]+\/[A-Za-z0-9_+-]+|UTC)\b$/.exec(body);
  if (tzMatch) {
    timezone = tzMatch[1];
    body = body.slice(0, tzMatch.index).trim();
  }

  let time = '';
  const timeMatch = /\b(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}:\d{2}|noon|midnight)\b/i.exec(body);
  if (timeMatch) {
    const parsedTime = parseTimeToken(timeMatch[1]);
    if (parsedTime) {
      time = parsedTime;
      body = `${body.slice(0, timeMatch.index)} ${body.slice(timeMatch.index + timeMatch[0].length)}`.replace(/\s+/g, ' ').trim();
    }
  }

  let date = '';
  const dateMatch = /\b(?:on\s+)?(\d{4}-\d\d-\d\d|today|tonight|tomorrow|in\s+\d+\s+days?|(?:next\s+)?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday))\b/i.exec(body);
  if (dateMatch) {
    const parsedDate = parseDateToken(dateMatch[1], now);
    if (parsedDate) {
      date = parsedDate;
      body = `${body.slice(0, dateMatch.index)} ${body.slice(dateMatch.index + dateMatch[0].length)}`.replace(/\s+/g, ' ').trim();
    }
  }

  const title = body.replace(/^(?:to|for|about)\s+/i, '').replace(/\s+(?:on|at)\s*$/i, '').trim();
  if (!title || (!date && !time)) return { command: 'agenda.create', reminder };
  return {
    command: 'agenda.create',
    reminder,
    fields: {
      title: title.slice(0, 120),
      date: date || dayAt(now),
      time,
      timezone,
      reminder,
    },
  };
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
