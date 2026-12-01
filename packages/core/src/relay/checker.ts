import type { Project, RelayMessage, RelayNote, Seat } from '@plenum/shared';
import { extractJson } from '../brain/json.js';
import { scopeSection } from '../brain/prompts.js';

/**
 * The outside checker (1.5): one read-only sweep of everything the relay changed, by an AI that
 * didn't do the work, ending in notes. You choose which notes, if any, go back to the AI.
 */
export interface CheckerInput {
  project: Pick<Project, 'targets' | 'outOfScope'>;
  /** What you asked for, oldest first. */
  requests: string[];
  diff: string;
  stat: string;
  truncated: boolean;
  /** The last test run, if any. */
  tests?: { ok: boolean; output: string };
}

export function checkerPrompt(input: CheckerInput): string {
  return `You are the outside checker for a piece of work another AI did in this folder. You only read: change nothing.
Check the whole change against what was asked. Look for bugs, things asked for but missing, broken behaviour, security problems, and anything that would surprise the person. Read the files around the change when you need to.
Don't ask for things nobody asked for, and nothing out of scope. Style preferences are "small" at most.

WHAT WAS ASKED (oldest first)
${input.requests.map((r) => `- ${r.trim().slice(0, 1500)}`).join('\n')}
${scopeSection(input.project, true)}
${input.tests ? `THE LAST TEST RUN: ${input.tests.ok ? 'passed' : 'FAILED'}\n${input.tests.ok ? '' : `${input.tests.output.slice(-2500)}\n`}` : ''}
THE CHANGE (${input.stat.trim().split('\n').at(-1)?.trim() || 'no files'})${input.truncated ? ' (cut to fit: read the files for the rest)' : ''}
${input.diff || '(no changes)'}

Reply with JSON only, exactly this shape:
{"verdict": "one sentence on the whole change", "notes": [{"severity": "must" | "should" | "small", "where": "path/to/file.ts:40 (or empty)", "text": "what is wrong, in one or two sentences", "fix": "how to fix it, in one sentence"}]}
"must": broken, wrong, unsafe or missing what was asked. "should": a real improvement. "small": minor.
At most 15 notes, most important first. No notes at all is a fine answer when the work is right.`;
}

const SEVERITIES = ['must', 'should', 'small'] as const;

/** The checker's reply as notes (all open), or undefined when it isn't the JSON asked for. */
export function parseNotes(text: string): { verdict: string; notes: RelayNote[] } | undefined {
  const json = extractJson(text);
  if (!json || typeof json !== 'object' || Array.isArray(json)) return undefined;
  const o = json as Record<string, unknown>;
  if (!Array.isArray(o.notes)) return undefined;
  const notes: RelayNote[] = [];
  for (const raw of o.notes.slice(0, 15)) {
    if (!raw || typeof raw !== 'object') continue;
    const n = raw as Record<string, unknown>;
    const said = typeof n.text === 'string' ? n.text.trim() : '';
    if (!said) continue;
    const severity = SEVERITIES.includes(n.severity as 'must')
      ? (n.severity as RelayNote['severity'])
      : 'should';
    notes.push({
      id: `n${notes.length + 1}`,
      severity,
      where: typeof n.where === 'string' ? n.where.trim().slice(0, 200) : '',
      text: said.slice(0, 1000),
      fix: typeof n.fix === 'string' ? n.fix.trim().slice(0, 600) : '',
      state: 'open',
    });
  }
  const order = (n: RelayNote) => SEVERITIES.indexOf(n.severity);
  notes.sort((a, b) => order(a) - order(b));
  return {
    verdict: typeof o.verdict === 'string' ? o.verdict.trim().slice(0, 400) : '',
    notes,
  };
}

/** The notes you chose, as the message the working AI gets. Edited text wins. */
export function notesMessage(
  notes: Pick<RelayNote, 'severity' | 'where' | 'text' | 'fix'>[],
): string {
  const label = { must: 'Must fix', should: 'Should fix', small: 'Small' } as const;
  return [
    `The outside checker went over the work. Please fix ${notes.length === 1 ? 'this note' : `these ${notes.length} notes`}:`,
    '',
    ...notes.map(
      (n, i) =>
        `${i + 1}. ${label[n.severity]}${n.where ? ` (${n.where})` : ''}: ${n.text}${n.fix ? `\n   Suggested fix: ${n.fix}` : ''}`,
    ),
  ].join('\n');
}

/**
 * Who checks: the seat you chose, or (auto) the first signed-in AI from a different company
 * than whoever did most of the work, else anyone but the last builder, else the last builder.
 */
export function chooseChecker(
  choice: 'auto' | Seat,
  ready: Seat[],
  messages: RelayMessage[],
): Seat[] {
  if (choice !== 'auto') return [choice];
  const counts = new Map<string, number>();
  for (const m of messages) {
    if (m.kind === 'ai' && m.provider && !m.rewound)
      counts.set(m.provider, (counts.get(m.provider) ?? 0) + 1);
  }
  const worked = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p);
  const others = ready.filter((s) => !worked.includes(s.provider));
  const rest = ready.filter((s) => worked.includes(s.provider));
  // Of those who did work, the one who did least checks first.
  rest.sort((a, b) => worked.indexOf(b.provider) - worked.indexOf(a.provider));
  return [...others, ...rest];
}
