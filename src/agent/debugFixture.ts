import type { Engine, UIMessage } from './orchestrator';
import { dayAt, deviceZone, wallTimeChoices } from '../services/agenda';
import { newId } from '../services/chatStore';
import type { CommandRegistry } from '../services/commands';
import type { DocumentLibrary } from '../services/documents';

export function createDebugEngine(): Engine {
  let stopped = false;
  return {
    async completion(_params, onText) {
      stopped = false;
      const words = ['Verdant', ' is', ' ready', ' offline.'];
      let text = '';
      let tokensPredicted = 0;
      for (const word of words) {
        await new Promise<void>(resolve => setTimeout(resolve, 150));
        if (stopped) break;
        text += word;
        tokensPredicted += 1;
        onText(text);
      }
      return { text, tokensPredicted };
    },
    stopCompletion() { stopped = true; },
  };
}

export async function seedDaybook(commands: CommandRegistry, library: DocumentLibrary) {
  const now = Date.now();
  const zone = deviceZone();
  const date = dayAt(now, zone);
  const origin = { kind: 'manual' } as const;
  const daily = commands.execute({ command: 'agenda.list', range: 'today' }, origin);
  if (daily.status !== 'result') throw new Error('Could not read the sample agenda.');

  for (const [time, title] of [['09:00', 'Review project notes'], ['11:30', 'Studio check-in'], ['16:00', 'Read field guide']]) {
    if (daily.value.some(item => item.title === title)) continue;
    const instant = wallTimeChoices(date, time, zone)[0];
    const operation = { command: 'agenda.create', operationId: newId() } as const;
    const proposal = commands.propose({ ...operation, arguments: instant === undefined
      ? { title, localDate: date } : { title, instant, timezone: zone } }, origin);
    if (proposal.status !== 'needs confirmation'
      || commands.confirm({ ...operation, revision: proposal.revision }, origin).status !== 'result') {
      throw new Error('Could not save a sample event.');
    }
  }

  const readChecklists = () => commands.execute({ command: 'checklist.list' }, origin);
  const checklists = readChecklists();
  const title = 'Studio checklist';
  if (checklists.status === 'result' && !checklists.value.some(item => item.title === title)) {
    commands.execute({ command: 'checklist.save', title }, origin);
    const created = readChecklists();
    const list = created.status === 'result' ? created.value.find(item => item.title === title) : undefined;
    if (list) ['Review notes', 'Send the draft'].forEach(text => commands.execute({
      command: 'checklist.item.save', checklistId: list.id, text, done: false,
    }, origin));
  }

  if (!library.list().some(source => source.title === 'Field guide')) {
    await library.paste('Keep planning simple. Review your notes, select one priority, and leave time for a break.', 'Field guide', date);
  }
}

export function longDaybookChat(): UIMessage[] {
  const first = Date.now() - 18 * 60 * 1000;
  return Array.from({ length: 60 }, (_, index) => ({
    id: `${(first + index * 18000).toString(36)}-daybook-preview`,
    role: index % 2 === 0 ? 'user' : 'assistant',
    text: index % 2 === 0 ? 'Help me make room for the important work.' : [
      '## Start with the essentials',
      'Give one priority your full attention. Leave the rest of the hour open for whatever comes next.',
      '',
      '- Review the notes.',
      '- Set one clear next step.',
    ].join('\n'),
  }));
}
