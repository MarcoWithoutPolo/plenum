import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleX,
  Download,
  FileBarChart,
  GitBranch,
  GitMerge,
  Pencil,
  RotateCcw,
  ScanSearch,
  Square,
  Trash2,
  MoreHorizontal,
  Repeat,
} from 'lucide-react';
import type {
  Attachment,
  Project,
  ProviderId,
  RelayMessage,
  RelayNote,
  RelayStep,
  Seat,
} from '@plenum/shared';
import type { ProjectDetail } from '../../../shared/api';
import { api } from '@/lib/api';
import { useProjects } from '@/lib/projects';
import { useRelayMessages } from '@/lib/relay';
import { errorText, providerName, readyProviders, useApp } from '@/lib/store';
import { settle } from '@/lib/settle';
import { Button, ProviderDot, Thinking } from '@/components/bits';
import { Composer } from '@/components/Composer';
import { Dialog } from '@/components/Dialog';
import { Markdown } from '@/components/Markdown';
import { Popover } from '@/components/Popover';
import { ApprovalCard } from '@/components/ApprovalCard';
import { ReportPanel } from '@/components/ReportPanel';
import { LEVELS } from '@/components/form';

/**
 * A relay (1.5): a conversation in a folder. One AI works at a time; when it runs out, the next
 * carries on from where it stopped. The bar under the message box says who works, the order, the
 * outside checker and tests.
 */
export function RelayView({ projectId }: { projectId: string }) {
  const load = useProjects((s) => s.load);
  const detail = useProjects((s) => s.details[projectId]);
  const open = useApp((s) => s.open);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    load(projectId)
      .then((d) => {
        if (!d) open({ name: 'projects' });
      })
      .catch((err: unknown) => setError(errorText(err)));
  }, [projectId, load, open]);
  if (!detail) {
    return (
      <div className="grid flex-1 place-items-center text-muted">
        {error ? <p role="alert">{error}</p> : 'Loading…'}
      </div>
    );
  }
  return <Relay detail={detail} />;
}

function Relay({ detail }: { detail: ProjectDetail }) {
  const { project, running, approvals, events } = detail;
  const { messages, reload } = useRelayMessages(project.id);
  const open = useApp((s) => s.open);
  const toast = useApp((s) => s.showToast);
  const stop = useProjects((s) => s.stop);
  const [report, setReport] = useState(false);
  const [removing, setRemoving] = useState(false);
  const relay = project.relay;
  const pending = approvals.find((a) => a.status === 'pending' && a.kind === 'merge_base');
  const live = (messages ?? []).filter((m) => !m.rewound);
  const worked = live.some((m) => m.kind === 'ai');
  // What the AI is doing right now: the steps logged since the last entry in the thread.
  const since = messages?.at(-1)?.at ?? 0;
  const now = running ? events.filter((e) => e.at >= since && e.kind === 'agent').slice(-6) : [];
  const working = running && relay?.current ? relay.current : null;

  const send = async (text: string, files: Attachment[]) => {
    const body = files.length
      ? `${text}\n\n${files.map((f) => `(Attached file: ${f.path})`).join('\n')}`
      : text;
    try {
      await api().relay.send(project.id, body);
    } catch (err) {
      toast('error', errorText(err));
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <header className="drag flex h-10 shrink-0 items-center px-6">
        <button
          type="button"
          onClick={() => open({ name: 'projects' })}
          className="no-drag -ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-muted hover:bg-sunken hover:text-ink"
        >
          <ChevronLeft className="size-3.5" /> Relay
        </button>
      </header>
      <div className="mx-auto flex w-full max-w-4xl items-center gap-3 px-8 pt-1">
        <h1
          className="min-w-0 truncate text-[20px] font-semibold tracking-tight"
          title={project.name}
        >
          {project.name}
        </h1>
        <RelayStatus project={project} running={running} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {running ? (
            <Button onClick={() => settle(stop(project.id))}>
              <Square className="size-3 fill-current" /> Stop
            </Button>
          ) : (
            <>
              <Button
                onClick={() =>
                  settle(
                    api()
                      .relay.check(project.id)
                      .catch((e: unknown) => toast('error', errorText(e))),
                  )
                }
                disabled={!worked}
              >
                <ScanSearch className="size-3.5" /> Check now
              </Button>
              <Button
                variant="primary"
                disabled={!worked || Boolean(pending)}
                onClick={() =>
                  settle(
                    api()
                      .relay.apply(project.id)
                      .catch((e: unknown) => toast('error', errorText(e))),
                  )
                }
              >
                <GitMerge className="size-3.5" /> Apply
              </Button>
            </>
          )}
          <Popover
            label="Relay actions"
            align="right"
            width={220}
            trigger={({ ref, toggle, ...aria }) => (
              <button
                ref={ref}
                type="button"
                onClick={toggle}
                {...aria}
                aria-label="Relay actions"
                className="grid size-8.5 place-items-center rounded-lg border border-line-strong bg-panel text-muted hover:bg-sunken hover:text-ink"
              >
                <MoreHorizontal className="size-4" />
              </button>
            )}
          >
            {(close) => (
              <div className="p-1.5">
                <MenuItem
                  icon={<FileBarChart className="size-3.5" />}
                  label={report ? 'Hide the report' : 'Report'}
                  onClick={() => {
                    close();
                    setReport((r) => !r);
                  }}
                />
                <MenuItem
                  icon={<Download className="size-3.5" />}
                  label="Export as Markdown…"
                  onClick={() => {
                    close();
                    settle(
                      api()
                        .projects.exportMarkdown(project.id)
                        .then((r) => r && toast('info', `Saved to ${r.path}`)),
                    );
                  }}
                />
                <div className="my-1 h-px bg-line" />
                <MenuItem
                  icon={<Trash2 className="size-3.5" />}
                  label="Remove relay"
                  danger
                  onClick={() => {
                    close();
                    setRemoving(true);
                  }}
                />
              </div>
            )}
          </Popover>
        </div>
      </div>
      <p className="mx-auto mt-0.5 flex w-full max-w-4xl items-center gap-1.5 px-8 text-[12px] text-faint">
        <GitBranch className="size-3" aria-hidden />
        <span className="font-mono">{project.integrationBranch}</span> · your {project.baseBranch}{' '}
        branch is untouched until you apply
      </p>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-8 pt-4 pb-6">
          {pending && (
            <ApprovalCard approval={pending} project={project} running={running} variant="banner" />
          )}
          {report && (
            <ReportPanel projectId={project.id} version={`${project.updatedAt}:${live.length}`} />
          )}
          {relay && relay.progress.length > 0 && <Checklist steps={relay.progress} />}
          <ol aria-label="Relay thread" className="mt-4 flex flex-col gap-4">
            {(messages ?? []).map((m) => (
              <Entry
                key={m.id}
                message={m}
                project={project}
                running={running}
                onRewound={reload}
              />
            ))}
            {working && (
              <li className="flex flex-col gap-1.5" aria-live="polite">
                <div className="flex items-center gap-2 text-[12.5px] font-medium">
                  <ProviderDot provider={working.provider} /> {providerName(working.provider)}
                  <Thinking label="Working" />
                </div>
                {now.length > 0 && (
                  <ul className="ml-4 flex flex-col gap-0.5 text-[12px] text-muted">
                    {now.map((e) => (
                      <li key={e.id}>{e.message}</li>
                    ))}
                  </ul>
                )}
              </li>
            )}
          </ol>
        </div>
      </div>

      <div className="mx-auto w-full max-w-4xl px-8 pb-5">
        <Composer
          running={running}
          onStop={() => settle(stop(project.id))}
          onSend={(text, files) => settle(send(text, files))}
          placeholder={
            running ? 'Add to the request… (picked up after this turn)' : 'What should it do next?'
          }
          toolbar={<OptionsBar project={project} running={running} />}
        />
      </div>
      <RemoveRelay project={project} open={removing} onClose={() => setRemoving(false)} />
    </div>
  );
}

function MenuItem({
  icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium ${danger ? 'text-danger hover:bg-danger-soft' : 'hover:bg-sunken'}`}
    >
      {icon} {label}
    </button>
  );
}

function RelayStatus({ project, running }: { project: Project; running: boolean }) {
  const s = running
    ? { label: 'Working', tone: 'bg-accent-soft text-accent-ink', dot: 'var(--accent)' }
    : project.status === 'waiting'
      ? { label: 'Waiting for usage', tone: 'bg-warn-soft text-warn', dot: 'var(--warn)' }
      : project.status === 'stopped'
        ? { label: 'Stopped', tone: 'bg-sunken text-muted', dot: 'var(--faint)' }
        : { label: 'Your turn', tone: 'bg-sunken text-muted', dot: 'var(--faint)' };
  return (
    <span
      className={`inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap ${s.tone}`}
      title={project.statusReason ?? undefined}
    >
      <span
        className={`size-1.5 rounded-full ${running ? 'live-dot' : ''}`}
        style={{ background: s.dot }}
        aria-hidden
      />
      {s.label}
    </span>
  );
}

function Checklist({ steps }: { steps: RelayStep[] }) {
  const [openList, setOpen] = useState(false);
  const done = steps.filter((s) => s.done).length;
  return (
    <section
      aria-label="Checklist"
      className="mt-3 rounded-2xl border border-line bg-panel px-4 py-2.5"
    >
      <button
        type="button"
        aria-expanded={openList}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 text-left text-[12.5px] font-medium"
      >
        {openList ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        Checklist{' '}
        <span className="text-faint">
          · {done} of {steps.length} done
        </span>
      </button>
      {openList && (
        <ul className="mt-2 flex flex-col gap-1 text-[12.5px]">
          {steps.map((s, i) => (
            <li key={i} className={`flex items-start gap-2 ${s.done ? 'text-muted' : ''}`}>
              {s.done ? (
                <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-ok" aria-label="done" />
              ) : (
                <span
                  className="mt-1 size-2.5 shrink-0 rounded-full border border-line-strong"
                  aria-label="to do"
                />
              )}
              {s.text}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ── The thread ────────────────────────────────────────────────────────── */

function Entry({
  message: m,
  project,
  running,
  onRewound,
}: {
  message: RelayMessage;
  project: Project;
  running: boolean;
  onRewound: () => void;
}) {
  const toast = useApp((s) => s.showToast);
  const [confirm, setConfirm] = useState(false);
  const rewind = !m.rewound && (m.kind === 'ai' || m.kind === 'you') && (
    <button
      type="button"
      onClick={() => setConfirm(true)}
      disabled={running}
      title={running ? 'Stop the relay to rewind' : 'Rewind to here'}
      aria-label="Rewind to here"
      className="invisible inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] text-faint group-hover:visible hover:bg-sunken hover:text-ink focus-visible:visible disabled:opacity-40"
    >
      <RotateCcw className="size-3" /> Rewind to here
    </button>
  );
  const body = (() => {
    switch (m.kind) {
      case 'you':
        return (
          <div className="flex flex-col items-end gap-1">
            <div className="selectable max-w-[82%] rounded-2xl rounded-br-md bg-sunken px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap">
              {m.text}
            </div>
            {rewind}
          </div>
        );
      case 'ai':
        return <AiEntry message={m} rewind={rewind} />;
      case 'handover':
        return (
          <div className="flex items-center gap-3 text-[12px] text-muted" role="note">
            <span className="h-px flex-1 bg-line" aria-hidden />
            <span className="inline-flex items-center gap-1.5">
              <Repeat className="size-3" aria-hidden />
              {m.text}
            </span>
            <span className="h-px flex-1 bg-line" aria-hidden />
          </div>
        );
      case 'tests':
        return <TestsEntry message={m} />;
      case 'checker':
        return <CheckerCard message={m} project={project} running={running} />;
      case 'error':
        return (
          <p
            className="flex items-start gap-2 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger"
            role="alert"
          >
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {m.text}
          </p>
        );
    }
  })();
  return (
    <li className={`group ${m.rewound ? 'opacity-45' : ''}`}>
      {m.rewound && <p className="mb-1 text-[11px] text-faint">Undone by a rewind</p>}
      {body}
      <Dialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Rewind to here?"
        width={440}
        footer={
          <>
            <Button onClick={() => setConfirm(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                setConfirm(false);
                try {
                  await api().relay.rewind(project.id, m.id);
                  onRewound();
                  toast('info', 'Rewound. Everything after this step is undone.');
                } catch (err) {
                  toast('error', errorText(err));
                }
              }}
            >
              Rewind
            </Button>
          </>
        }
      >
        <p className="text-[13px] text-muted">
          The relay&apos;s branch goes back to how it was at this step, and later steps are marked
          undone. Your own branch isn&apos;t touched.
        </p>
      </Dialog>
    </li>
  );
}

function AiEntry({ message: m, rewind }: { message: RelayMessage; rewind: React.ReactNode }) {
  const [openSteps, setOpenSteps] = useState(false);
  const steps = ((m.data as { steps?: string[] } | null)?.steps ?? []).slice(0, 60);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2 text-[12.5px] font-medium">
        {m.provider && <ProviderDot provider={m.provider} />}
        {m.provider ? providerName(m.provider) : 'AI'}
        {m.model && <span className="font-normal text-faint">{m.model}</span>}
      </div>
      {steps.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={openSteps}
            onClick={() => setOpenSteps((v) => !v)}
            className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-ink"
          >
            {openSteps ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
            {steps.length} {steps.length === 1 ? 'step' : 'steps'}
          </button>
          {openSteps && (
            <ul className="mt-1 ml-4 flex flex-col gap-0.5 text-[12px] text-muted">
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="selectable text-[14px]">
        <Markdown text={m.text} />
      </div>
      <div>{rewind}</div>
    </div>
  );
}

function TestsEntry({ message: m }: { message: RelayMessage }) {
  const [openOut, setOpen] = useState(false);
  const d = (m.data ?? {}) as { ok?: boolean; output?: string };
  return (
    <div className="text-[12.5px]">
      <button
        type="button"
        aria-expanded={openOut}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 ${d.ok ? 'text-ok' : 'text-danger'}`}
      >
        {d.ok ? (
          <CircleCheck className="size-3.5" aria-hidden />
        ) : (
          <CircleX className="size-3.5" aria-hidden />
        )}
        {m.text}
      </button>
      {openOut && d.output && (
        <pre className="selectable mt-1.5 max-h-60 overflow-auto rounded-lg bg-sunken p-2.5 font-mono text-[11.5px] whitespace-pre-wrap">
          {d.output}
        </pre>
      )}
    </div>
  );
}

const SEVERITY: Record<RelayNote['severity'], { label: string; tone: string }> = {
  must: { label: 'Must fix', tone: 'bg-danger-soft text-danger' },
  should: { label: 'Should fix', tone: 'bg-warn-soft text-warn' },
  small: { label: 'Small', tone: 'bg-sunken text-muted' },
};

/** The outside checker's notes: tick the ones to send (must-fix are ticked), edit any, send or dismiss. */
function CheckerCard({
  message: m,
  project,
  running,
}: {
  message: RelayMessage;
  project: Project;
  running: boolean;
}) {
  const toast = useApp((s) => s.showToast);
  const d = (m.data ?? {}) as { notes?: RelayNote[]; verdict?: string };
  const notes = d.notes ?? [];
  const open = notes.filter((n) => n.state === 'open');
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(open.filter((n) => n.severity === 'must').map((n) => n.id)),
  );
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const to = project.relay?.current;
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <section
      aria-label="Checker notes"
      className="rounded-2xl border border-line bg-panel px-4 py-3 shadow-card"
    >
      <div className="flex items-center gap-2 text-[12.5px] font-semibold">
        <ScanSearch className="size-3.5 text-accent" aria-hidden />
        Checker
        {m.provider && (
          <span className="inline-flex items-center gap-1 font-normal text-muted">
            <ProviderDot provider={m.provider} /> {providerName(m.provider)}
          </span>
        )}
        <span className="font-normal text-faint">· {m.text}</span>
      </div>
      {d.verdict && <p className="mt-1 text-[13px] text-muted">{d.verdict}</p>}
      {notes.length > 0 && (
        <ul className="mt-2.5 flex flex-col gap-2">
          {notes.map((n) => {
            const sev = SEVERITY[n.severity];
            const isOpen = n.state === 'open';
            return (
              <li key={n.id} className={`flex items-start gap-2.5 ${isOpen ? '' : 'opacity-60'}`}>
                {isOpen ? (
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={picked.has(n.id)}
                    onChange={() => toggle(n.id)}
                    aria-label={`Send: ${n.text}`}
                  />
                ) : (
                  <Check className="mt-1 size-3.5 text-faint" aria-hidden />
                )}
                <div className="min-w-0 flex-1 text-[13px]">
                  <span
                    className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-medium ${sev.tone}`}
                  >
                    {sev.label}
                  </span>
                  {n.where && (
                    <span className="mr-1.5 font-mono text-[11.5px] text-faint">{n.where}</span>
                  )}
                  {editing === n.id ? (
                    <textarea
                      autoFocus
                      aria-label="Edit the note"
                      value={edits[n.id] ?? n.text}
                      onChange={(e) => setEdits((x) => ({ ...x, [n.id]: e.target.value }))}
                      onBlur={() => setEditing(null)}
                      rows={2}
                      className="mt-1 w-full rounded-lg border border-line bg-panel px-2 py-1 text-[13px]"
                    />
                  ) : (
                    <span className="selectable">{edits[n.id] ?? n.text}</span>
                  )}
                  {n.fix && editing !== n.id && (
                    <p className="text-[12px] text-faint">Suggested fix: {n.fix}</p>
                  )}
                  {!isOpen && (
                    <p className="text-[11.5px] text-faint">
                      {n.state === 'sent' ? 'Sent' : 'Dismissed'}
                    </p>
                  )}
                </div>
                {isOpen && editing !== n.id && (
                  <button
                    type="button"
                    aria-label="Edit note"
                    onClick={() => setEditing(n.id)}
                    className="grid size-6 shrink-0 place-items-center rounded-md text-faint hover:bg-sunken hover:text-ink"
                  >
                    <Pencil className="size-3" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {open.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            disabled={!picked.size || running}
            onClick={() =>
              settle(
                api()
                  .relay.sendNotes(
                    project.id,
                    m.id,
                    [...picked].map((id) => ({ id, ...(edits[id] && { text: edits[id] }) })),
                  )
                  .catch((e: unknown) => toast('error', errorText(e))),
              )
            }
          >
            Send {picked.size} {picked.size === 1 ? 'note' : 'notes'}
            {to ? ` to ${providerName(to.provider)}` : ''}
          </Button>
          <Button
            size="sm"
            onClick={() =>
              settle(
                api()
                  .relay.dismissNotes(project.id, m.id)
                  .catch((e: unknown) => toast('error', errorText(e))),
              )
            }
          >
            Dismiss all
          </Button>
        </div>
      )}
    </section>
  );
}

/* ── The bar under the message box ─────────────────────────────────────── */

function OptionsBar({ project, running }: { project: Project; running: boolean }) {
  const providers = useApp((s) => s.providers);
  const toast = useApp((s) => s.showToast);
  const ready = useMemo(() => readyProviders(providers).map((p) => p.provider), [providers]);
  const relay = project.relay;
  if (!relay) return null;
  const set = (patch: Parameters<ReturnType<typeof api>['relay']['options']>[1]) =>
    settle(
      api()
        .relay.options(project.id, patch)
        .catch((e: unknown) => toast('error', errorText(e))),
    );
  const order = relay.order;
  const current = relay.current ?? order[0];
  const extra = ready.filter((p) => !order.some((s) => s.provider === p));
  const move = (i: number, by: number) => {
    const next = order.slice();
    const [s] = next.splice(i, 1);
    next.splice(i + by, 0, s!);
    set({ order: next });
  };
  const checkerLabel =
    relay.checker === null
      ? 'Off'
      : relay.checker === 'auto'
        ? 'Another company'
        : providerName(relay.checker.provider);
  const test = project.testCommand ?? project.proposedTestCommand;
  const level = LEVELS.find((l) => l.level === project.permissions.level);
  const chip =
    'inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-muted hover:bg-sunken hover:text-ink';
  return (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="How it runs">
      <Popover
        label="Who works"
        width={290}
        trigger={({ ref, toggle, ...aria }) => (
          <button
            ref={ref}
            type="button"
            onClick={toggle}
            {...aria}
            className={chip}
            aria-label="Who works"
          >
            {current && <ProviderDot provider={current.provider} />}
            {current ? providerName(current.provider) : 'Choose an AI'}
            <ChevronDown className="size-3" />
          </button>
        )}
      >
        <div className="p-2">
          <p className="px-1.5 pb-1 text-[11.5px] font-medium text-faint">
            Relay order: when one runs out, the next carries on
          </p>
          <ul className="flex flex-col gap-0.5">
            {order.map((s, i) => (
              <li key={`${s.provider}-${s.model ?? ''}`} className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => set({ current: s })}
                  className={`flex flex-1 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-[13px] ${current && current.provider === s.provider ? 'bg-accent-soft/60 font-medium' : 'hover:bg-sunken'}`}
                  aria-label={`Work with ${providerName(s.provider)}`}
                >
                  <span className="w-3 text-[11px] text-faint">{i + 1}</span>
                  <ProviderDot provider={s.provider} /> {providerName(s.provider)}
                  {current && current.provider === s.provider && (
                    <span className="ml-auto text-[11px] text-accent-ink">
                      {running ? 'working' : 'next turn'}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  aria-label={`Move ${providerName(s.provider)} up`}
                  disabled={i === 0}
                  onClick={() => move(i, -1)}
                  className="grid size-6 place-items-center rounded-md text-faint hover:bg-sunken disabled:opacity-30"
                >
                  <ArrowUp className="size-3" />
                </button>
                <button
                  type="button"
                  aria-label={`Move ${providerName(s.provider)} down`}
                  disabled={i === order.length - 1}
                  onClick={() => move(i, 1)}
                  className="grid size-6 place-items-center rounded-md text-faint hover:bg-sunken disabled:opacity-30"
                >
                  <ArrowDown className="size-3" />
                </button>
              </li>
            ))}
          </ul>
          {extra.length > 0 && (
            <div className="mt-1 border-t border-line pt-1">
              {extra.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => set({ order: [...order, { provider: p }] })}
                  className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-left text-[12.5px] text-muted hover:bg-sunken"
                >
                  + <ProviderDot provider={p as ProviderId} /> Add {providerName(p as ProviderId)}
                </button>
              ))}
            </div>
          )}
          <label className="mt-1.5 flex cursor-pointer items-start gap-2 border-t border-line px-1.5 pt-2 text-[12.5px]">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={relay.goBack}
              onChange={(e) => set({ goBack: e.target.checked })}
            />
            When the one working runs out, go back to the first in the order if it can work again
          </label>
        </div>
      </Popover>

      <Popover
        label="Checker"
        width={250}
        trigger={({ ref, toggle, ...aria }) => (
          <button
            ref={ref}
            type="button"
            onClick={toggle}
            {...aria}
            className={chip}
            aria-label="Checker"
          >
            <ScanSearch className="size-3.5" /> Checker: {checkerLabel}
            <ChevronDown className="size-3" />
          </button>
        )}
      >
        {(close) => {
          const options: { label: string; value: 'auto' | Seat | null; hint?: string }[] = [
            {
              label: 'Another company',
              value: 'auto',
              hint: 'the best AI that did not do the work',
            },
            ...ready.map((p) => ({ label: providerName(p), value: { provider: p } as Seat })),
            { label: 'Off', value: null },
          ];
          return (
            <div className="p-1.5" role="radiogroup" aria-label="Checker">
              <p className="px-2 pb-1 text-[11.5px] text-faint">
                Sweeps the whole change when the checklist is done, then gives you notes
              </p>
              {options.map((o) => {
                const on =
                  o.value === null
                    ? relay.checker === null
                    : o.value === 'auto'
                      ? relay.checker === 'auto'
                      : typeof relay.checker === 'object' &&
                        relay.checker?.provider === (o.value as Seat).provider;
                return (
                  <button
                    key={o.label}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => {
                      close();
                      set({ checker: o.value });
                    }}
                    className={`flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left text-[13px] ${on ? 'bg-accent-soft/60 font-medium' : 'hover:bg-sunken'}`}
                  >
                    {o.label}
                    {o.hint && (
                      <span className="text-[11.5px] font-normal text-faint">{o.hint}</span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        }}
      </Popover>

      <button
        type="button"
        className={chip}
        role="switch"
        aria-checked={relay.tests && Boolean(test)}
        disabled={!test}
        title={
          test
            ? `Runs ${test} after every turn that changed something`
            : 'No test command found in this folder'
        }
        onClick={() => set({ tests: !relay.tests })}
      >
        {relay.tests && test ? (
          <CircleCheck className="size-3.5 text-ok" />
        ) : (
          <CircleX className="size-3.5" />
        )}
        Tests: {test ? (relay.tests ? 'on' : 'off') : 'none'}
      </button>

      <Popover
        label="Permissions"
        width={290}
        trigger={({ ref, toggle, ...aria }) => (
          <button
            ref={ref}
            type="button"
            onClick={toggle}
            {...aria}
            className={chip}
            aria-label="Permissions"
          >
            {level?.label ?? 'Permissions'}
            <ChevronDown className="size-3" />
          </button>
        )}
      >
        {(close) => (
          <div className="p-1.5" role="radiogroup" aria-label="Permissions">
            {LEVELS.filter((l) => l.level <= 4).map((l) => (
              <button
                key={l.level}
                type="button"
                role="radio"
                aria-checked={project.permissions.level === l.level}
                onClick={() => {
                  close();
                  settle(
                    api()
                      .projects.update(project.id, {
                        permissions: { ...project.permissions, level: l.level, expiresAt: null },
                      })
                      .then(() => useProjects.getState().load(project.id))
                      .catch((e: unknown) => toast('error', errorText(e))),
                  );
                }}
                className={`flex w-full flex-col items-start rounded-lg px-2 py-1.5 text-left text-[13px] ${project.permissions.level === l.level ? 'bg-accent-soft/60 font-medium' : 'hover:bg-sunken'}`}
              >
                {l.label}
                <span className="text-[11.5px] font-normal text-faint">{l.text}</span>
              </button>
            ))}
          </div>
        )}
      </Popover>
    </div>
  );
}

function RemoveRelay({
  project,
  open,
  onClose,
}: {
  project: Project;
  open: boolean;
  onClose: () => void;
}) {
  const remove = useProjects((s) => s.remove);
  const go = useApp((s) => s.open);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Remove ${project.name}?`}
      width={460}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="danger"
            onClick={async () => {
              onClose();
              await remove(project.id);
              go({ name: 'projects' });
            }}
          >
            Remove
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-muted">
        The relay and its thread go. Its branch ({project.integrationBranch}) stays in your
        repository, and your own branch is never touched.
      </p>
    </Dialog>
  );
}
