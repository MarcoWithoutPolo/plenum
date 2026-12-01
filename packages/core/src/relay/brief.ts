import type { Project, RelayMessage, RelayStep, Seat } from '@plenum/shared';
import { seatLabel } from '../chat/transcript.js';
import { PROGRESS_RULE, progressText } from './progress.js';

/** The most a relay prompt carries besides the request itself (about 4k tokens). */
export const MAX_BRIEF_CHARS = 16_000;
/** Each earlier message, at most. */
const MAX_MESSAGE_CHARS = 1_500;

export interface Handover {
  from: Seat;
  /** Why it stopped: "Claude hit its usage limit (resets 14:00)". */
  reason: string;
  /** What it did in the turn that was cut off, oldest first ("Edited src/a.ts", "Ran npm test"). */
  steps: string[];
}

export interface PromptInput {
  project: Pick<Project, 'outOfScope'>;
  /** The relay's thread so far, rewound entries included (they're skipped). */
  messages: RelayMessage[];
  progress: RelayStep[];
  /** What to do now: the latest request, or the notes you chose to send. */
  request: string;
  /** Files the relay's branch changed so far. */
  files: string[];
  /** This AI's own session is resumed: it already knows everything but the request. */
  resumed: boolean;
  /** Set when this AI takes over from another mid-work. */
  handover?: Handover;
  /** The last test run, when it failed and nobody has seen it since. */
  failedTests?: string;
}

/** The rules every relay turn carries. */
function rules(project: Pick<Project, 'outOfScope'>): string {
  return [
    'HOW TO WORK',
    '- Work in this folder. Make the changes yourself; keep your answer short: what you did and anything the person must know.',
    '- Do what was asked, nothing more. If something is unclear, make a sensible choice and say which.',
    ...(project.outOfScope.length
      ? [`- Out of scope (never build these): ${project.outOfScope.join('; ')}.`]
      : []),
    '',
    PROGRESS_RULE,
  ].join('\n');
}

/**
 * The prompt for one relay turn (1.5). A resumed session gets only the request and the rules;
 * anyone else gets the work so far (the brief): the conversation, the checklist, the files
 * changed and, after a handover, what was cut off and the instruction to check it first.
 */
export function relayPrompt(input: PromptInput): string {
  const { request } = input;
  const tail = [
    ...(input.failedTests ? ['THE LAST TEST RUN FAILED', clip(input.failedTests, 3000), ''] : []),
    'NOW',
    request.trim(),
    '',
    rules(input.project),
  ].join('\n');
  if (input.resumed && !input.handover) return tail;

  const parts: string[] = [];
  if (input.handover) {
    const h = input.handover;
    parts.push(
      `You are taking over work that ${seatLabel(h.from)} was doing in this folder. It stopped mid-work: ${h.reason}.`,
      'Carry on from exactly where it stopped, as if you had been doing it all along. Its changes so far are in the folder.',
      'FIRST: check what its last steps actually did (look at the files and their state). Finish anything half-done; never redo finished work.',
      '',
    );
  } else {
    parts.push('You are carrying on a piece of work in this folder. Here is where it stands.', '');
  }
  if (input.progress.length) parts.push('CHECKLIST SO FAR', progressText(input.progress), '');
  if (input.handover?.steps.length) {
    parts.push(
      `${seatLabel(input.handover.from).toUpperCase()}'S LAST STEPS BEFORE IT STOPPED`,
      ...input.handover.steps.slice(-15).map((s) => `- ${s}`),
      '',
    );
  }
  if (input.files.length) {
    const shown = input.files.slice(0, 60);
    parts.push(
      'FILES CHANGED SO FAR',
      ...shown.map((f) => `- ${f}`),
      ...(input.files.length > shown.length
        ? [`- …and ${input.files.length - shown.length} more`]
        : []),
      '',
    );
  }
  const head = parts.join('\n');
  const budget = Math.max(2_000, MAX_BRIEF_CHARS - head.length - tail.length);
  const conversation = conversationText(input.messages, request, budget);
  return [head, ...(conversation ? ['THE CONVERSATION SO FAR', conversation, ''] : []), tail].join(
    '\n',
  );
}

/**
 * Earlier messages, newest kept first until the budget is spent, then shown oldest first. The
 * first request always stays: it says what the whole piece of work is.
 */
export function conversationText(
  messages: RelayMessage[],
  request: string,
  budget: number,
): string {
  const live = messages.filter(
    (m) => !m.rewound && (m.kind === 'you' || m.kind === 'ai' || m.kind === 'checker'),
  );
  // The request itself is shown under NOW, not twice.
  const last = live.at(-1);
  if (last?.kind === 'you' && last.text.trim() === request.trim()) live.pop();
  const line = (m: RelayMessage) => {
    const who =
      m.kind === 'you'
        ? 'Person'
        : m.kind === 'checker'
          ? 'Checker'
          : m.provider
            ? seatLabel({ provider: m.provider })
            : 'AI';
    return `${who}: ${clip(m.text, MAX_MESSAGE_CHARS)}`;
  };
  const first = live.find((m) => m.kind === 'you');
  const kept: string[] = [];
  let used = first ? line(first).length : 0;
  for (let i = live.length - 1; i >= 0; i--) {
    const m = live[i]!;
    if (m === first) continue;
    const text = line(m);
    if (used + text.length > budget) break;
    kept.unshift(text);
    used += text.length;
  }
  const skipped = live.length - kept.length - (first ? 1 : 0);
  return [
    ...(first ? [line(first)] : []),
    ...(skipped > 0 ? [`(${skipped} earlier messages left out)`] : []),
    ...kept,
  ].join('\n\n');
}

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}
