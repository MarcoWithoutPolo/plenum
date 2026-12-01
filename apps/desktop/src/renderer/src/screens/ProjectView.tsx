import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  Download,
  FileBarChart,
  ExternalLink,
  Eye,
  FlaskConical,
  GitMerge,
  GitBranch,
  Hourglass,
  MoreHorizontal,
  Pin,
  Play,
  RotateCcw,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import {
  PRESET_NAMES,
  taskProgress,
  type BrainEvent,
  type Project,
  type ProjectDecision,
  type Task,
} from '@plenum/shared';
import { ApprovalCard, SyncLine, useSync } from '@/components/ApprovalCard';
import { Dialog } from '@/components/Dialog';
import { Popover } from '@/components/Popover';
import { AddTask, SteeringPanel, TaskMenu } from '@/components/Steering';
import { Button, GitHubMark, ProviderDot } from '@/components/bits';
import { ASK_POLICIES, LEVEL_NAMES } from '@/components/form';
import {
  DecisionsPanel,
  DraftBanner,
  PreviewAskBanner,
  LimitBanner,
  NeedsYou,
  ProblemBanner,
  ProjectSettingsDialog,
  PublishDialog,
  PullRequestCard,
} from '@/components/project-panels';
import {
  ACTIVE,
  EventIcon,
  RoleLine,
  StatusPill,
  TaskStatusIcon,
  clock,
  elapsed,
  eventLooksBad,
  folderName,
  taskVerb,
} from '@/components/project-bits';
import { relative } from '@/components/PlanUsage';
import { api } from '@/lib/api';
import { QUESTION_KINDS, useProjects } from '@/lib/projects';
import { errorText, providerName, useApp } from '@/lib/store';
import { PreviewPane } from '@/components/Preview';
import { REVIEW_EFFORTS } from '@/components/presets';
import { targetsText } from '@/components/targets';
import { ReportPanel, durationText } from '@/components/ReportPanel';
import { StartCheckNote } from '@/components/StartCheck';
import type { StartCheck } from '@plenum/core';
import { TaskDrawer } from './TaskDrawer';
import { settle } from '@/lib/settle';

export function useNow(active: boolean, every = 1000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(t);
  }, [active, every]);
  return now;
}

export function ProjectView({ projectId }: { projectId: string }) {
  const detail = useProjects((s) => s.details[projectId]);
  const load = useProjects((s) => s.load);
  const open = useApp((s) => s.open);
  const [selected, setSelected] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  // The preview pane: what's merged so far (true), or one task's change (its id).
  const [preview, setPreview] = useState<boolean | string>(false);
  // 1.4: the run report; open by itself once a project has finished.
  const [report, setReport] = useState<boolean | null>(null);

  // A project that can't load says why and offers Retry, never "Loading…" for good (U9).
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setLoadError(null);
    load(projectId)
      .then((d) => {
        if (!d) open({ name: 'projects' });
      })
      .catch((err: unknown) => setLoadError(errorText(err)));
  }, [projectId, load, open, attempt]);

  if (!detail) {
    return loadError ? (
      <div role="alert" className="grid flex-1 place-items-center px-8 text-center">
        <div className="max-w-md">
          <p className="text-[15px] font-semibold">This project couldn’t load</p>
          <p className="mt-1 text-[13px] text-muted">{loadError}</p>
          <Button className="mt-4" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </Button>
        </div>
      </div>
    ) : (
      <div className="grid flex-1 place-items-center text-muted">Loading…</div>
    );
  }
  const { project, tasks, events, approvals, running, decisions, problems, limits } = detail;
  const showReport = report ?? project.status === 'done';
  const pending = approvals.find((a) => a.status === 'pending' && !QUESTION_KINDS.has(a.kind));
  const questions = approvals
    .filter((a) => a.status === 'pending' && QUESTION_KINDS.has(a.kind))
    .sort((a, b) => a.createdAt - b.createdAt);
  const task = selected ? tasks.find((t) => t.id === selected) : undefined;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <header className="drag flex h-10 shrink-0 items-center px-6">
        <button
          type="button"
          onClick={() => open({ name: 'projects' })}
          className="no-drag -ml-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12.5px] font-medium text-muted hover:bg-sunken hover:text-ink"
        >
          <ChevronLeft className="size-3.5" /> Projects
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-6xl px-8 pt-2 pb-16">
          <Header
            project={project}
            running={running}
            onSettings={() => setSettings(true)}
            onPreview={detail.preview ? () => setPreview((v) => v !== true) : undefined}
            previewing={preview === true}
            onReport={() => setReport(!showReport)}
            reporting={showReport}
          />
          {showReport && (
            <ReportPanel
              projectId={project.id}
              version={`${project.updatedAt}:${tasks.length}:${project.status}`}
            />
          )}
          {preview && detail.preview && (
            <PreviewPane
              projectId={project.id}
              taskId={typeof preview === 'string' ? preview : undefined}
              title={
                typeof preview === 'string'
                  ? (tasks.find((t) => t.id === preview)?.title ?? 'this task')
                  : 'what’s merged so far'
              }
              onClose={() => setPreview(false)}
            />
          )}
          {project.status === 'draft' && <DraftBanner project={project} />}
          {detail.preview?.kind === 'command' && !detail.preview.allowed && !preview && (
            <PreviewAskBanner
              project={project}
              command={detail.preview.command}
              {...(detail.preview.installs && { installs: detail.preview.installs })}
            />
          )}
          <NeedsYou questions={questions} tasks={tasks} />
          {pending && (
            <ApprovalCard approval={pending} project={project} running={running} variant="banner" />
          )}
          <LimitBanner project={project} limits={limits} />
          <ProblemBanner
            project={project}
            problems={problems}
            onChangeTeam={() => setSettings(true)}
          />
          <PullRequestCard project={project} />
          <NowStrip project={project} running={running} tasks={tasks} events={events} />
          {/* Two columns while there's room; stacked (tasks first) on a narrow window (U17). */}
          <div className="@container">
            <div className="mt-6 grid grid-cols-[minmax(0,1.35fr)_minmax(320px,1fr)] items-start gap-5 @max-[56rem]:grid-cols-1">
              <TaskBoard
                projectId={project.id}
                tasks={tasks}
                onOpen={setSelected}
                selected={selected}
              />
              <SidePanel
                project={project}
                events={events}
                tasks={tasks}
                decisions={decisions}
                onOpenTask={setSelected}
              />
            </div>
          </div>
        </div>
      </div>
      {task && (
        <TaskDrawer
          task={task}
          project={project}
          events={events}
          tasks={tasks}
          approvals={approvals}
          onClose={() => setSelected(null)}
          onPreview={
            detail.preview
              ? () => {
                  setPreview(task.id);
                  setSelected(null);
                }
              : undefined
          }
        />
      )}
      <ProjectSettingsDialog
        project={project}
        web={detail.preview !== null}
        open={settings}
        onClose={() => setSettings(false)}
      />
    </div>
  );
}

/* ── Header ──────────────────────────────────────────────────────────── */

function Header({
  project,
  running,
  onSettings,
  onPreview,
  previewing,
  onReport,
  reporting,
}: {
  project: Project;
  running: boolean;
  onSettings: () => void;
  /** Set when the project can be previewed (a web page, or a dev server). */
  onPreview?: () => void;
  previewing: boolean;
  /** 1.4: show or hide the run report. */
  onReport: () => void;
  reporting: boolean;
}) {
  const start = useProjects((s) => s.start);
  const stop = useProjects((s) => s.stop);
  const load = useProjects((s) => s.load);
  const toast = useApp((s) => s.showToast);
  const busy = useProjects((s) => s.busy[project.id] ?? false);
  // 1.4: how long it should take, from your own finished projects (only with enough of them).
  const [estimate, setEstimate] = useState<{ low: number; high: number; basis: number } | null>(
    null,
  );
  const waiting = !running && !['done', 'draft'].includes(project.status);
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    api()
      .projects.estimate(project.id)
      .then((e) => live && setEstimate(e))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [project.id, waiting]);
  const [expanded, setExpanded] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // The start-up check: shown instead of starting when an AI on the team can't work right now.
  const [check, setCheck] = useState<StartCheck | null>(null);
  // Busy from the first click: the start-up check takes a moment, and a second click mustn't
  // start the project twice (U11).
  const [checking, setChecking] = useState(false);
  const begin = async () => {
    if (checking) return;
    setChecking(true);
    try {
      let found: StartCheck | null = null;
      try {
        found = await api().projects.startCheck(project.id);
      } catch {
        // The check is advice; if it can't run, start as before.
      }
      if (found?.notes.length) setCheck(found);
      else await start(project.id);
    } finally {
      setChecking(false);
    }
  };

  // An idle project that stopped for a reason says "Ready to resume", so its button says so too.
  const startLabel =
    project.status === 'idle' && !project.statusReason
      ? 'Start'
      : project.status === 'done'
        ? 'Keep improving'
        : 'Resume';
  const level = project.permissions.level;

  return (
    <section>
      <div className="flex items-center gap-3">
        <h1
          className="min-w-0 truncate text-[24px] font-semibold tracking-tight"
          title={project.name}
        >
          {project.name}
        </h1>
        <StatusPill status={project.status} running={running} reason={project.statusReason} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {onPreview && (
            <Button onClick={onPreview} aria-pressed={previewing}>
              <Eye className="size-3.5" /> Preview
            </Button>
          )}
          {project.status !== 'draft' && (
            <Button onClick={onReport} aria-pressed={reporting}>
              <FileBarChart className="size-3.5" /> Report
            </Button>
          )}
          {running ? (
            <Button onClick={() => settle(stop(project.id))} disabled={busy}>
              <Square className="size-3 fill-current" /> {busy ? 'Stopping…' : 'Stop'}
            </Button>
          ) : (
            <Button
              // Answering resumes a project that stopped for you; this is only a fallback.
              variant={project.status === 'needs_you' ? 'secondary' : 'primary'}
              onClick={() => settle(begin())}
              disabled={busy || checking || project.status === 'draft'}
            >
              {project.status === 'done' ? (
                <RotateCcw className="size-3.5" />
              ) : (
                <Play className="size-3.5 fill-current" />
              )}
              {busy || checking ? 'Starting…' : startLabel}
            </Button>
          )}
          <Popover
            label="Project actions"
            align="right"
            width={220}
            trigger={({ ref, toggle, ...aria }) => (
              <button
                ref={ref}
                type="button"
                onClick={toggle}
                {...aria}
                aria-label="Project actions"
                className="grid size-8.5 place-items-center rounded-lg border border-line-strong bg-panel text-muted hover:bg-sunken hover:text-ink"
              >
                <MoreHorizontal className="size-4" />
              </button>
            )}
          >
            {(close) => (
              <div className="p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onSettings();
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium hover:bg-sunken"
                >
                  <Settings2 className="size-3.5" /> Team and settings…
                </button>
                {project.github?.prUrl ? (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      settle(api().openExternal(project.github!.prUrl!));
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium hover:bg-sunken"
                  >
                    <ExternalLink className="size-3.5" /> Pull request on GitHub
                  </button>
                ) : (
                  !project.github && (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        setPublishing(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium hover:bg-sunken"
                    >
                      <GitHubMark className="size-3.5" /> Publish to GitHub…
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    close();
                    settle(
                      api()
                        .projects.exportMarkdown(project.id)
                        .then((r) => r && toast('info', `Saved to ${r.path}`)),
                    );
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium hover:bg-sunken"
                >
                  <Download className="size-3.5" /> Export as Markdown…
                </button>
                <div className="my-1 h-px bg-line" />
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setConfirmRemove(true);
                  }}
                  className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-[13px] font-medium text-danger hover:bg-danger-soft"
                >
                  <Trash2 className="size-3.5" /> Remove project
                </button>
              </div>
            )}
          </Popover>
        </div>
      </div>

      {check && !running && (
        <StartCheckNote
          check={check}
          label={startLabel}
          busy={busy}
          onStart={async (at) => {
            setCheck(null);
            await start(project.id, at);
          }}
          onEditTeam={() => {
            setCheck(null);
            onSettings();
          }}
          onClose={() => setCheck(null)}
          estimate={
            estimate &&
            `About ${durationText(estimate.low)}–${durationText(estimate.high)} for the tasks left`
          }
        />
      )}
      {project.statusReason && !['running', 'needs_you', 'idle'].includes(project.status) && (
        <p className="mt-1 text-[12.5px] text-muted">
          <span className="font-medium text-ink">
            {project.status === 'done'
              ? 'Goal met'
              : project.status === 'waiting'
                ? 'Waiting'
                : 'Why it stopped'}
            :
          </span>{' '}
          {project.statusReason}
        </p>
      )}
      {project.quick && !running && ['needs_you', 'done'].includes(project.status) && (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-[12.5px] text-muted">
            A quick task never plans. Bigger than it looked? The planner can take over.
          </p>
          <Button
            size="sm"
            onClick={() =>
              settle(
                api()
                  .projects.makeFull(project.id)
                  .then(() => load(project.id)),
              )
            }
          >
            Make it a full project
          </Button>
        </div>
      )}
      {waiting && estimate && !check && (
        <p className="mt-1 text-[12.5px] text-muted">
          About {durationText(estimate.low)}–{durationText(estimate.high)} for the tasks left
          <span className="text-faint">
            {' '}
            · an estimate from your last {estimate.basis} finished projects
          </span>
        </p>
      )}
      {!running && project.status !== 'draft' && <FinishedSync project={project} />}

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className={`selectable mt-3 block max-w-4xl text-left text-[14px] leading-relaxed whitespace-pre-line ${expanded ? '' : 'line-clamp-2'}`}
      >
        {project.goal}
      </button>

      <div className="mt-4 flex flex-wrap items-start gap-x-8 gap-y-3 rounded-2xl border border-line bg-panel px-4 py-3.5 shadow-card">
        <div className="flex flex-col gap-2">
          <RoleLine label="Plans" seats={project.routing.planner} />
          <RoleLine label="Builds" seats={project.routing.builder} />
          <RoleLine label="Reviews" seats={project.routing.reviewer} />
        </div>
        <dl className="ml-auto grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
          <dt className="text-faint">Runs as</dt>
          <dd>
            {project.preset ? PRESET_NAMES[project.preset] : 'Custom'}
            <span className="text-faint">
              {' '}
              · {REVIEW_EFFORTS.find(
                (r) => r.value === project.reviewEffort,
              )?.label.toLowerCase()}{' '}
              reviews
              {project.quick ? ' · quick task' : ''}
            </span>
          </dd>
          {project.targets && (
            <>
              <dt className="text-faint">Made for</dt>
              <dd title={project.targets.why}>{targetsText(project.targets)}</dd>
            </>
          )}
          {project.outOfScope.length > 0 && (
            <>
              <dt className="text-faint">Out of scope</dt>
              <dd className="max-w-72 [overflow-wrap:anywhere]">
                {project.outOfScope.join(' · ')}
              </dd>
            </>
          )}
          <dt className="text-faint">Repository</dt>
          <dd className="selectable truncate font-medium" title={project.repoPath}>
            {folderName(project.repoPath)}
          </dd>
          <dt className="text-faint">Branches</dt>
          <dd className="flex items-center gap-1.5 font-mono text-[12px]">
            <GitBranch className="size-3 text-faint" aria-hidden />
            {project.integrationBranch}
            <span className="font-sans text-faint">→</span>
            {project.baseBranch}
          </dd>
          <dt className="text-faint">Tests</dt>
          <dd className="font-mono text-[12px]">
            {project.testCommand ??
              (project.proposedTestCommand ? (
                <span title="Adopted once it passes">
                  {project.proposedTestCommand}{' '}
                  <span className="font-sans text-faint">(proposed)</span>
                </span>
              ) : (
                <span className="font-sans text-faint">review only</span>
              ))}
          </dd>
          <dt className="text-faint">Lanes</dt>
          <dd>
            {project.maxParallel === 1 ? 'One task at a time' : `${project.maxParallel} at once`}
          </dd>
          <dt className="text-faint">Attempts</dt>
          <dd>
            {project.maxAttempts} per task
            <span className="text-faint">
              {' '}
              · {project.retryStrategy === 'escalate' ? 'escalating' : 'same team'}
            </span>
          </dd>
          <dt className="text-faint">Permissions</dt>
          <dd
            className={`inline-flex items-center gap-1 ${level === 5 ? 'font-medium text-danger' : ''}`}
          >
            {level === 5 ? (
              <ShieldAlert className="size-3" aria-hidden />
            ) : (
              <ShieldCheck className="size-3 text-ok" aria-hidden />
            )}
            {level} · {LEVEL_NAMES[level]}
            {level === 5 && project.permissions.expiresAt && (
              <span className="font-normal text-faint">
                {' '}
                until{' '}
                {new Date(project.permissions.expiresAt).toLocaleTimeString([], {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </span>
            )}
          </dd>
          <dt className="text-faint">Questions</dt>
          <dd>{ASK_POLICIES.find((p) => p.value === project.askPolicy)?.label}</dd>
        </dl>
      </div>
      <PublishDialog project={project} open={publishing} onClose={() => setPublishing(false)} />

      <RemoveDialog
        project={project}
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
      />
    </section>
  );
}

/** Your branch here against GitHub while the project is idle, with Push when it's ahead. */
function FinishedSync({ project }: { project: Project }) {
  const [round, setRound] = useState(0);
  const sync = useSync(project.id, round);
  const showToast = useApp((s) => s.showToast);
  if (!sync?.remote) return null;
  return (
    <SyncLine
      sync={sync}
      branch={project.baseBranch}
      onPush={async () => {
        const result = await api().projects.pushBase(project.id);
        if (result.cancelled) return;
        if (result.ok) showToast('info', `Pushed ${project.baseBranch} to GitHub.`);
        else showToast('error', result.error ?? "The push didn't go through.");
        setRound((r) => r + 1);
      }}
    />
  );
}

function RemoveDialog({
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
            onClick={() => {
              onClose();
              go({ name: 'projects' });
              settle(remove(project.id));
            }}
          >
            Remove project
          </Button>
        </>
      }
    >
      <p className="text-[13.5px] leading-relaxed text-muted">
        Plenum forgets this project's tasks and activity and deletes its worktrees. The{' '}
        <code className="rounded bg-sunken px-1 font-mono text-[12px]">
          {project.integrationBranch}
        </code>{' '}
        branch and your repository stay exactly as they are.
      </p>
    </Dialog>
  );
}

/* ── What's happening now ────────────────────────────────────────────── */

function NowStrip({
  project,
  running,
  tasks,
  events,
}: {
  project: Project;
  running: boolean;
  tasks: Task[];
  events: BrainEvent[];
}) {
  const now = useNow(running);
  const active = tasks.find((t) => ACTIVE.includes(t.status));
  const last = events.at(-1);
  const inFlight = tasks.filter((t) => ACTIVE.includes(t.status));
  if (running && project.maxParallel > 1 && project.status !== 'waiting' && inFlight.length > 0) {
    return <LanesStrip lanes={project.maxParallel} tasks={inFlight} events={events} now={now} />;
  }

  let line: React.ReactNode = null;
  let icon: React.ReactNode = null;
  let since: number | undefined;
  let title: string | undefined;

  if (project.status === 'needs_you' && !running) {
    // The Needs you cards above say it all.
    return null;
  } else if (project.status === 'waiting') {
    icon = <Hourglass className="size-4 text-warn" aria-hidden />;
    const data = last?.data as { until?: number | null; scheduled?: boolean } | null;
    const until = data?.until;
    line = data?.scheduled ? (
      <>
        <span className="font-medium">{project.statusReason}.</span>{' '}
        <span className="text-muted">
          {until ? `That's ${relative(until, 'future')}. ` : ''}Stop cancels it.
        </span>
      </>
    ) : (
      <>
        <span className="font-medium">Waiting for usage to free up.</span>{' '}
        <span className="text-muted">
          {until ? `Resumes ${relative(until, 'future')}.` : 'Checks again shortly.'}
        </span>
      </>
    );
  } else if (running && active) {
    ({ icon, line, since, title } = laneLine(active, events));
  } else if (running) {
    icon = <span className="live-dot size-2 rounded-full bg-ok" aria-hidden />;
    since = last?.at;
    line = (
      <span className="font-medium">
        {last?.kind === 'plan' ? last.message : 'Working out what to do next…'}
      </span>
    );
  }
  if (!line) return null;

  return (
    <div
      role="status"
      className={`relative mt-5 flex items-center gap-3 overflow-hidden rounded-2xl border border-line bg-panel px-4 py-3 text-[13.5px] shadow-card ${running ? 'sheen' : ''}`}
    >
      <span className="grid size-6 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1 truncate" title={title}>
        {line}
      </span>
      {since && running && (
        <span className="shrink-0 text-[12px] text-faint tabular-nums">{elapsed(now - since)}</span>
      )}
    </div>
  );
}

/** 2nd, 3rd, 4th: places in the merge queue. */
const ordinal = (n: number) =>
  `${n}${n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : n % 10 === 1 && n % 100 !== 11 ? 'st' : 'th'}`;

/** Who is doing what on one task in flight, and since when. */
function laneLine(task: Task, events: BrainEvent[], queue: Task[] = []) {
  if (task.status === 'merging') {
    // Merges go one at a time, oldest approval first.
    const place = queue
      .filter((t) => t.status === 'merging')
      .sort((a, b) => a.updatedAt - b.updatedAt)
      .findIndex((t) => t.id === task.id);
    const icon = <GitMerge className="size-4 text-accent" aria-hidden />;
    const line = (
      <>
        <span className="font-medium">
          {place > 0 ? `Waiting to merge (${ordinal(place + 1)} in line)` : 'Merging'}
        </span>{' '}
        <span className="text-muted">“{task.title}”</span>
      </>
    );
    return { icon, line, since: task.updatedAt, title: task.title };
  }
  const who =
    task.status === 'reviewing' ? (task.reviewedBy ?? lastProvider(events, task.id)) : task.builtBy;
  const since = [...events]
    .reverse()
    .find((e) => e.taskId === task.id && ['task', 'verify', 'review'].includes(e.kind))?.at;
  const icon = who ? (
    <ProviderDot provider={who} size={9} />
  ) : (
    <FlaskConical className="size-4 text-accent" aria-hidden />
  );
  const verb =
    task.status === 'verifying'
      ? 'Running tests for'
      : task.status === 'reviewing'
        ? 'reviewing'
        : 'building';
  const line = (
    <>
      <span className="font-medium">
        {task.status === 'verifying' ? verb : `${who ? providerName(who) : 'An agent'} is ${verb}`}
      </span>{' '}
      <span className="text-muted">“{task.title}”</span>
    </>
  );
  return { icon, line, since, title: task.title };
}

/** Lanes: one live card per task in flight, and a dashed slot for each free lane. */
function LanesStrip({
  lanes,
  tasks,
  events,
  now,
}: {
  lanes: number;
  tasks: Task[];
  events: BrainEvent[];
  now: number;
}) {
  const free = Math.max(0, lanes - tasks.length);
  return (
    <section aria-label={`Lanes: ${tasks.length} of ${lanes} busy`} className="mt-5">
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[12px] font-medium tracking-wide text-faint uppercase">Lanes</h2>
        <span className="text-[12px] text-faint tabular-nums">
          {tasks.length} of {lanes} busy
        </span>
      </div>
      <ul className="flex flex-col gap-2">
        {tasks.map((task) => {
          const { icon, line, since, title } = laneLine(task, events, tasks);
          return (
            <li
              key={task.id}
              role="status"
              className="sheen relative flex items-center gap-3 overflow-hidden rounded-2xl border border-line bg-panel px-4 py-3 text-[13.5px] shadow-card"
            >
              <span className="grid size-6 shrink-0 place-items-center">{icon}</span>
              <span className="min-w-0 flex-1 truncate" title={title}>
                {line}
              </span>
              {since && (
                <span className="shrink-0 text-[12px] text-faint tabular-nums">
                  {elapsed(now - since)}
                </span>
              )}
            </li>
          );
        })}
        {Array.from({ length: free }, (_, i) => (
          <li
            key={`free-${i}`}
            className="flex items-center gap-3 rounded-2xl border border-dashed border-line px-4 py-3 text-[13px] text-faint"
          >
            <span className="grid size-6 shrink-0 place-items-center">
              <span className="size-2 rounded-full border border-line" aria-hidden />
            </span>
            Free lane: starts the next task that's ready and doesn't touch the same files
          </li>
        ))}
      </ul>
    </section>
  );
}

function lastProvider(events: BrainEvent[], taskId: string) {
  return [...events].reverse().find((e) => e.taskId === taskId && e.provider)?.provider ?? null;
}

/* ── Tasks ───────────────────────────────────────────────────────────── */

const GROUPS: { title: string; match: (t: Task) => boolean; empty?: string }[] = [
  { title: 'In progress', match: (t) => ACTIVE.includes(t.status) && t.status !== 'merging' },
  { title: 'Waiting to merge', match: (t) => t.status === 'merging' },
  { title: 'Up next', match: (t) => t.status === 'queued' },
  { title: 'Merged', match: (t) => t.status === 'merged' },
  { title: 'Needs you', match: (t) => t.status === 'blocked' },
  { title: 'Failed', match: (t) => t.status === 'failed' },
  { title: 'Skipped', match: (t) => t.status === 'skipped' },
];

function TaskBoard({
  projectId,
  tasks,
  onOpen,
  selected,
}: {
  projectId: string;
  tasks: Task[];
  onOpen: (id: string) => void;
  selected: string | null;
}) {
  const { merged, total } = taskProgress(tasks);
  return (
    <section aria-label="Tasks" className="rounded-2xl border border-line bg-panel shadow-card">
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <h2 className="text-[13.5px] font-semibold">Tasks</h2>
        {tasks.length > 0 && (
          <>
            <span className="text-[12px] text-faint">
              {merged} of {total} merged
            </span>
            <span
              className="ml-auto flex h-1.5 w-32 overflow-hidden rounded-full bg-sunken"
              aria-hidden
            >
              <span
                className="h-full bg-ok transition-[width] duration-700"
                style={{ width: `${total ? (merged / total) * 100 : 0}%` }}
              />
            </span>
          </>
        )}
      </header>
      {tasks.length === 0 ? (
        <p className="px-4 py-10 text-center text-[13px] text-muted">
          No tasks yet. When the project starts, the planner breaks the goal into tasks here.
        </p>
      ) : (
        <div className="flex flex-col gap-4 p-3">
          {GROUPS.map((g) => {
            const items = tasks.filter(g.match);
            if (!items.length) return null;
            return (
              <div key={g.title}>
                <h3 className="px-1.5 pb-1.5 text-[11.5px] font-semibold tracking-wide text-faint uppercase">
                  {g.title} <span className="font-normal">· {items.length}</span>
                </h3>
                <ul className="flex flex-col gap-1">
                  {items.map((t) => (
                    <li key={t.id} className="group flex items-start gap-1">
                      <TaskRow task={t} selected={selected === t.id} onOpen={() => onOpen(t.id)} />
                      <span className="pt-2">
                        <TaskMenu task={t} tasks={tasks} projectId={projectId} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      <div className="border-t border-line p-2">
        <AddTask projectId={projectId} tasks={tasks} />
      </div>
    </section>
  );
}

function TaskRow({
  task,
  selected,
  onOpen,
}: {
  task: Task;
  selected: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full items-start gap-3 rounded-xl px-2.5 py-2.5 text-left transition ${
        selected ? 'bg-accent-soft' : 'hover:bg-sunken'
      }`}
    >
      <span className="mt-0.5">
        <TaskStatusIcon task={task} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium" title={task.title}>
          {task.title}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-faint">
          <span className={ACTIVE.includes(task.status) ? 'font-medium text-accent-ink' : ''}>
            {taskVerb(task)}
          </span>
          {task.builtBy && (
            <span className="inline-flex items-center gap-1">
              · <ProviderDot provider={task.builtBy} size={6} /> {providerName(task.builtBy)} built
            </span>
          )}
          {task.reviewedBy && (
            <span className="inline-flex items-center gap-1">
              · <ProviderDot provider={task.reviewedBy} size={6} /> {providerName(task.reviewedBy)}{' '}
              reviewed
            </span>
          )}
          {task.attempts > 0 && task.status !== 'failed' && task.status !== 'merged' && (
            <span className="text-warn">· attempt {task.attempts + 1}</span>
          )}
          {task.status === 'failed' && task.lastFailure && (
            <span className="truncate text-danger" title={task.lastFailure.summary}>
              · {task.lastFailure.summary}
            </span>
          )}
          {task.pinnedSeat && task.status !== 'merged' && (
            <span className="inline-flex items-center gap-1">
              · <Pin className="size-3" aria-hidden /> {providerName(task.pinnedSeat.provider)}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

/* ── Activity and decisions ──────────────────────────────────────────── */

function SidePanel({
  project,
  events,
  tasks,
  decisions,
  onOpenTask,
}: {
  project: Project;
  events: BrainEvent[];
  tasks: Task[];
  decisions: ProjectDecision[];
  onOpenTask: (id: string) => void;
}) {
  const [tab, setTab] = useState<'activity' | 'decisions' | 'chat'>('activity');
  const [steps, setSteps] = useState(false);
  const active = decisions.filter((d) => d.status === 'active').length;
  const tabClass = (on: boolean) =>
    `relative h-10 text-[13.5px] font-semibold transition ${on ? 'text-ink after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-accent' : 'text-faint hover:text-muted'}`;
  return (
    <section
      aria-label={tab === 'activity' ? 'Activity' : tab === 'decisions' ? 'Decisions' : 'Chat'}
      className="sticky top-4 flex max-h-[calc(100vh-140px)] flex-col rounded-2xl border border-line bg-panel shadow-card"
    >
      <header className="flex items-center gap-4 border-b border-line px-4">
        <div role="tablist" aria-label="Project panels" className="flex gap-4">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'activity'}
            onClick={() => setTab('activity')}
            className={tabClass(tab === 'activity')}
          >
            Activity
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'decisions'}
            onClick={() => setTab('decisions')}
            className={tabClass(tab === 'decisions')}
          >
            Decisions
            {active > 0 && <span className="ml-1 font-normal text-faint">{active}</span>}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'chat'}
            onClick={() => setTab('chat')}
            className={tabClass(tab === 'chat')}
          >
            Chat
          </button>
        </div>
        {tab === 'activity' && (
          <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-[12px] text-muted select-none">
            <input
              type="checkbox"
              checked={steps}
              onChange={(e) => setSteps(e.target.checked)}
              className="peer sr-only"
            />
            <span className="relative h-4 w-7 rounded-full bg-line-strong transition peer-checked:bg-accent peer-focus-visible:ring-2 peer-focus-visible:ring-accent after:absolute after:top-0.5 after:left-0.5 after:size-3 after:rounded-full after:bg-white after:transition peer-checked:after:translate-x-3" />
            Agent steps
          </label>
        )}
      </header>
      {tab === 'activity' ? (
        <Activity events={events} tasks={tasks} onOpenTask={onOpenTask} steps={steps} />
      ) : tab === 'chat' ? (
        <SteeringPanel project={project} tasks={tasks} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <DecisionsPanel project={project} decisions={decisions} />
        </div>
      )}
    </section>
  );
}

function Activity({
  events,
  tasks,
  onOpenTask,
  steps,
}: {
  events: BrainEvent[];
  tasks: Task[];
  onOpenTask: (id: string) => void;
  steps: boolean;
}) {
  const list = useMemo(
    () => (steps ? events : events.filter((e) => e.kind !== 'agent')),
    [events, steps],
  );
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [list.length]);
  const titles = useMemo(() => new Map(tasks.map((t) => [t.id, t.title])), [tasks]);

  return (
    <>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
        className="min-h-0 flex-1 overflow-y-auto px-2 py-2"
        aria-live="polite"
      >
        {list.length === 0 ? (
          <p className="px-2 py-8 text-center text-[13px] text-muted">Nothing has happened yet.</p>
        ) : (
          <ol>
            {list.map((e, i) => {
              const showTask = e.taskId && e.taskId !== list[i - 1]?.taskId && titles.has(e.taskId);
              return (
                <li key={e.id}>
                  {showTask && (
                    <button
                      type="button"
                      onClick={() => onOpenTask(e.taskId!)}
                      className="mt-2 mb-0.5 block w-full truncate px-2 text-left text-[11.5px] font-semibold text-faint hover:text-accent-ink"
                    >
                      {titles.get(e.taskId!)}
                    </button>
                  )}
                  <EventRow event={e} />
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </>
  );
}

export function EventRow({ event }: { event: BrainEvent }) {
  const minor = event.kind === 'agent';
  const bad = eventLooksBad(event) || event.kind === 'fail' || event.kind === 'error';
  return (
    <div
      className={`flex items-start gap-2.5 rounded-lg px-2 py-1.5 ${minor ? 'py-1' : ''} ${bad ? 'bg-danger-soft/40' : ''}`}
    >
      <span className="mt-0.5">
        <EventIcon event={event} />
      </span>
      <span
        className={`selectable min-w-0 flex-1 text-[12.5px] leading-snug ${minor ? 'font-mono text-[11.5px] text-muted' : ''}`}
      >
        <span className={minor ? 'break-all' : ''}>{event.message}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 pt-px text-[11px] text-faint tabular-nums">
        {event.provider && <ProviderDot provider={event.provider} size={6} />}
        {clock(event.at)}
      </span>
    </div>
  );
}
