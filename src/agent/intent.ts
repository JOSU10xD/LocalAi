import { chatThemeColor } from '../services/appearance';
import { parseChatCommand } from '../services/chatCommands';
import { documentQuestion } from '../services/documents';

export function routeIntent(text: string) {
  const color = chatThemeColor(text);
  if (color) return { kind: 'command', request: { command: 'theme.accent', ...color } } as const;
  if (/^undo (?:the |my )?(?:chat )?(?:accent|appearance)(?: change)?[.!]?$/i.test(text.trim())) {
    return { kind: 'command', request: { command: 'theme.undo' } } as const;
  }
  const request = parseChatCommand(text);
  if (request) return { kind: 'command', request } as const;
  const evidence = documentQuestion(text);
  return evidence ? { kind: 'documents', ...evidence } as const : { kind: 'chat' } as const;
}
