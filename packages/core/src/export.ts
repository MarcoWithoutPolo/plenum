import type { Message, RelayNote } from '@plenum/shared';
import { seatLabel } from './chat/transcript.js';
import { targetsLine } from './preview/targets.js';
import type { Store } from './store/store.js';
import { projectReport, reportMarkdown } from './report.js';

/**
 * Chats, councils and projects as Markdown (1.3): everything said, who said it, and for a
 * project its goal, targets, decisions and tasks. Nothing is sent anywhere; the app saves it.
 */

const when = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
const quoteLines = (text: string) =>
  text
    .split('\n')
    .map((l) => `> ${l}`)
    .join('\n');

function speaker(m: Message): string {
  if (m.role === 'user') return 'You';
  const who = m.provider
    ? seatLabel({ provider: m.provider, ...(m.model && { model: m.model }) })
    : 'Assistant';
  if (m.kind === 'council_merged') return `Merged answer (${who})`;
  return who;
}

export function threadMarkdown(store: Store, threadId: string): string {
  const thread = store.getThread(threadId);
  if (!thread) throw new Error(`No such chat: ${threadId}`);
  const lines = [
    `# ${thread.title}`,
    '',
    `${thread.mode === 'council' ? 'Council' : 'Chat'} · started ${when(thread.createdAt)} · exported from Plenum`,
    '',
  ];
  for (const m of store.listMessages(thread.id)) {
    lines.push(`## ${speaker(m)}`, '');
    if (m.outcome && m.outcome !== 'answered') lines.push(`_${m.outcome}_`, '');
    if (m.content.trim()) lines.push(m.role === 'user' ? quoteLines(m.content) : m.content, '');
    if (!m.ok && m.error) lines.push(`_No answer: ${m.error}_`, '');
    if (m.attachments.length)
      lines.push(`Attached: ${m.attachments.map((a) => a.name).join(', ')}`, '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export function projectMarkdown(store: Store, projectId: string): string {
  const project = store.projects.get(projectId);
  if (!project) throw new Error(`No such project: ${projectId}`);
  const tasks = store.projects.listTasks(project.id).filter((t) => t.status !== 'replaced');
  const decisions = store.decisions.list(project.id, { status: 'active' });
  const lines = [
    `# ${project.name}`,
    '',
    `Exported from Plenum · status: ${project.status}${project.statusReason ? ` (${project.statusReason})` : ''}`,
    '',
    '## Goal',
    '',
    project.goal,
    '',
  ];
  if (project.doneWhen) lines.push('## Done when', '', project.doneWhen, '');
  if (project.targets)
    lines.push('## Made for', '', `${targetsLine(project.targets)} (${project.targets.why})`, '');
  if (project.outOfScope.length)
    lines.push('## Out of scope', '', ...project.outOfScope.map((o) => `- ${o}`), '');
  if (decisions.length) {
    lines.push('## Decisions', '');
    for (const d of decisions)
      lines.push(`- **${d.question}** ${d.answer}${d.kind === 'assumption' ? ' _(assumed)_' : ''}`);
    lines.push('');
  }
  lines.push(...reportMarkdown(projectReport(store, project.id)));
  if (project.mode === 'relay') {
    // 1.5: a relay is its thread, not a task list.
    lines.push('## Thread', '');
    for (const m of store.relay.list(project.id)) {
      if (m.rewound) continue;
      const who = m.provider ? seatLabel({ provider: m.provider }) : '';
      if (m.kind === 'you') lines.push(`**You:** ${m.text}`, '');
      else if (m.kind === 'ai') lines.push(`**${who}:** ${m.text}`, '');
      else if (m.kind === 'handover') lines.push(`_${m.text}_`, '');
      else if (m.kind === 'tests' || m.kind === 'error') lines.push(`> ${m.text}`, '');
      else if (m.kind === 'checker') {
        const notes = ((m.data as { notes?: RelayNote[] } | null)?.notes ?? []).map(
          (n) => `- ${n.severity}${n.where ? ` (${n.where})` : ''}: ${n.text} _[${n.state}]_`,
        );
        lines.push(`**Checker${who ? ` (${who})` : ''}:** ${m.text}`, ...notes, '');
      }
    }
    return `${lines.join('\n').trimEnd()}\n`;
  }
  lines.push('## Tasks', '');
  for (const t of tasks) {
    const who = [
      t.builtBy && `built by ${t.builtBy}`,
      t.reviewedBy && `reviewed by ${t.reviewedBy}`,
    ]
      .filter(Boolean)
      .join(', ');
    lines.push(
      `- [${t.status === 'merged' ? 'x' : ' '}] ${t.title} — ${t.status}${who ? ` (${who})` : ''}`,
    );
  }
  return `${lines.join('\n').trimEnd()}\n`;
}
