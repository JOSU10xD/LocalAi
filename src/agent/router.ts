import { routeIntent } from './intent';
import type { PersonaMode } from './personas';
import { solveHomework, type StudySolution } from '../services/homework';
import type { WebSearchMode } from '../services/webSearch';

type RoutedCommand = Extract<ReturnType<typeof routeIntent>, { kind: 'command' }>['request'];

export type RequestRoute =
  | { route: 'vision' }
  | { route: 'documents'; question: string; weather: boolean }
  | { route: 'command'; command: RoutedCommand }
  | { route: 'homework'; solution: StudySolution }
  | { route: 'weather'; mode: WebSearchMode }
  | { route: 'web_quick' }
  | { route: 'web_deep' }
  | { route: 'chat' };

export function classifyRequest(
  text: string,
  ctx: {
    hasDoc: boolean;
    hasPhoto: boolean;
    persona: PersonaMode;
    webSearchEnabled: boolean;
    webSearchMode: WebSearchMode;
  },
): RequestRoute {
  if (ctx.hasPhoto) return { route: 'vision' };
  if (ctx.hasDoc) return { route: 'documents', question: text, weather: false };

  const intent = routeIntent(text);
  if (intent.kind === 'command') return { route: 'command', command: intent.request };
  if (ctx.webSearchEnabled && /\b(?:weather|forecast|temperature|rain|humidity)\b/i.test(text)) {
    return { route: 'weather', mode: ctx.webSearchMode };
  }
  if (intent.kind === 'documents') return { route: 'documents', question: intent.question, weather: intent.weather };

  const solution = solveHomework(text);
  if (solution) return { route: 'homework', solution };

  if (ctx.webSearchEnabled) {
    if (/\b(?:weather|forecast|temperature|rain|humidity)\b/i.test(text)) {
      return { route: 'weather', mode: ctx.webSearchMode };
    }
    if (ctx.webSearchMode === 'deep' || /\b(?:compare|versus|vs\.?|pros and cons|analyze|research)\b/i.test(text)) {
      return { route: 'web_deep' };
    }
    return { route: 'web_quick' };
  }

  return { route: 'chat' };
}
