import type { RelayStep } from '@plenum/shared';

/**
 * The checklist every relay answer ends with (1.5). It is what a handover passes on as "done so
 * far", so the next AI never has to guess. An answer without one still works: the brief then
 * leans on the log.
 */
export const PROGRESS_RULE = [
  'End every answer with your checklist for the whole piece of work, exactly like this (nothing after it):',
  'PROGRESS',
  '- [x] a step that is done',
  '- [ ] a step still to do',
  'One line per step, at most 12. Mark a step done only when it really is.',
].join('\n');

const HEADING = /^\s*(?:#+\s*)?\**PROGRESS\**:?\s*$/im;
const ITEM = /^\s*[-*]\s*\[([ xX])\]\s*(.+?)\s*$/;

/** The answer without its PROGRESS block, and the checklist (null when there was none). */
export function splitProgress(text: string): { text: string; progress: RelayStep[] | null } {
  const lines = text.split('\n');
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (HEADING.test(lines[i]!)) {
      at = i;
      break;
    }
  }
  if (at < 0) return { text: text.trim(), progress: null };
  const progress: RelayStep[] = [];
  for (const line of lines.slice(at + 1)) {
    const m = ITEM.exec(line);
    if (m) progress.push({ text: m[2]!.slice(0, 200), done: m[1] !== ' ' });
  }
  if (!progress.length) return { text: text.trim(), progress: null };
  return { text: lines.slice(0, at).join('\n').trim(), progress: progress.slice(0, 12) };
}

/** "3 of 5 done", or "" without a checklist. */
export function progressLine(progress: RelayStep[]): string {
  if (!progress.length) return '';
  return `${progress.filter((s) => s.done).length} of ${progress.length} done`;
}

/** The checklist as the markdown lines an AI reads. */
export function progressText(progress: RelayStep[]): string {
  return progress.map((s) => `- [${s.done ? 'x' : ' '}] ${s.text}`).join('\n');
}
