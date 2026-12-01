import { useEffect, useState } from 'react';
import { ArrowRight, FolderKanban, GitBranch, Plus } from 'lucide-react';
import type { ProjectSummary } from '../../../shared/api';
import { Button } from '@/components/bits';
import { EventIcon, StatusPill, folderName } from '@/components/project-bits';
import { relative } from '@/components/PlanUsage';
import { useProjects } from '@/lib/projects';
import { providerName, readyProviders, useApp } from '@/lib/store';
import { NewProjectWizard } from './NewProjectWizard';
import { NewRelayDialog } from '@/components/NewRelayDialog';
import { ProjectView } from './ProjectView';
import { RelayView } from './RelayView';
import { ConnectPrompt } from './ChatScreen';

export function ProjectsScreen({ projectId }: { projectId?: string }) {
  const init = useProjects((s) => s.init);
  useEffect(() => init(), [init]);
  const summaries = useProjects((s) => s.summaries);
  const loaded = useProjects((s) => s.loaded);
  if (!projectId) return <ProjectList />;
  // 1.5: a relay opens its conversation; a lanes project its task board.
  const mode = summaries.find((s) => s.project.id === projectId)?.project.mode;
  if (!mode && !loaded)
    return <div className="grid flex-1 place-items-center text-muted">Loading…</div>;
  return mode === 'relay' ? (
    <RelayView key={projectId} projectId={projectId} />
  ) : (
    <ProjectView key={projectId} projectId={projectId} />
  );
}

function ProjectList() {
  const summaries = useProjects((s) => s.summaries);
  const loaded = useProjects((s) => s.loaded);
  const providers = useApp((s) => s.providers);
  const open = useApp((s) => s.open);
  const [creating, setCreating] = useState(false);
  const [relaying, setRelaying] = useState(false);
  const canCreate = readyProviders(providers).length > 0;

  const close = (createdId?: string) => {
    setCreating(false);
    setRelaying(false);
    if (createdId) open({ name: 'projects', projectId: createdId });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="drag flex h-10 shrink-0 items-center px-6" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-8 pt-4 pb-16">
          <div className="flex items-end gap-4">
            <div className="flex-1">
              <h1 className="text-[22px] font-semibold tracking-tight">Relay</h1>
              <p className="mt-1 text-[13.5px] text-muted">
                Work with your AIs in a folder. When one runs out, the next carries on from where it
                stopped, and an outside checker goes over the result.
              </p>
            </div>
            <Button onClick={() => setCreating(true)} disabled={!canCreate}>
              New with lanes
            </Button>
            <Button variant="primary" onClick={() => setRelaying(true)} disabled={!canCreate}>
              <Plus className="size-4" /> New relay
            </Button>
          </div>

          {!canCreate && (
            <div className="mt-6">
              <ConnectPrompt onOpen={() => open({ name: 'accounts' })} />
            </div>
          )}

          {loaded && summaries.length === 0 ? (
            <EmptyState onCreate={() => setRelaying(true)} disabled={!canCreate} />
          ) : (
            <div className="mt-6 grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
              {summaries.map((s) => (
                <ProjectCard
                  key={s.project.id}
                  summary={s}
                  onOpen={() => open({ name: 'projects', projectId: s.project.id })}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      <NewProjectWizard open={creating} onClose={close} />
      <NewRelayDialog
        open={relaying}
        onClose={close}
        onLanes={() => {
          setRelaying(false);
          setCreating(true);
        }}
      />
    </div>
  );
}

function EmptyState({ onCreate, disabled }: { onCreate: () => void; disabled: boolean }) {
  const steps = [
    ['Ask', 'Say what you want done in a folder, like a chat'],
    ['Work', 'One AI works on its own branch; your tests run after each turn'],
    ['Carry on', 'When it runs out, the next AI picks up from where it stopped'],
    ['Check', 'An AI that didn\u2019t do the work sweeps it and gives you notes'],
  ];
  return (
    <div className="mt-10 rounded-3xl border border-line bg-panel px-10 py-12 text-center shadow-card">
      <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent">
        <FolderKanban className="size-6" aria-hidden />
      </div>
      <h2 className="mt-4 text-[19px] font-semibold tracking-tight">Start your first relay</h2>
      <p className="mx-auto mt-1.5 max-w-md text-[13.5px] text-muted">
        Point Plenum at a git repository and say what you want done. Nothing reaches your branch
        until you apply it.
      </p>
      <ol className="mx-auto mt-7 grid max-w-3xl grid-cols-4 gap-3 text-left">
        {steps.map(([title, body], i) => (
          <li key={title} className="rounded-2xl border border-line bg-sunken/60 p-3.5">
            <div className="flex items-center gap-2 text-[12px] font-semibold text-accent-ink">
              <span className="grid size-5 place-items-center rounded-full bg-accent text-[11px] text-white">
                {i + 1}
              </span>
              {title}
            </div>
            <p className="mt-1.5 text-[12px] leading-snug text-muted">{body}</p>
          </li>
        ))}
      </ol>
      <Button variant="primary" className="mt-7" onClick={onCreate} disabled={disabled}>
        <Plus className="size-4" /> New relay
      </Button>
    </div>
  );
}

function ProjectCard({ summary, onOpen }: { summary: ProjectSummary; onOpen: () => void }) {
  const { project, counts, running, waiting, lastEvent } = summary;
  // What's waiting on you, most urgent first (U6).
  const needs = waiting.questions
    ? `${waiting.questions} question${waiting.questions === 1 ? '' : 's'} for you`
    : waiting.requests
      ? 'Asks your permission'
      : waiting.merges
        ? 'Ready to merge'
        : null;
  const pct = counts.total ? Math.round((counts.merged / counts.total) * 100) : 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex flex-col rounded-2xl border border-line bg-panel p-4.5 text-left shadow-card transition hover:-translate-y-px hover:border-line-strong"
    >
      <div className="flex items-center gap-2">
        <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold" title={project.name}>
          {project.name}
        </h3>
        {project.mode === 'lanes' && (
          <span className="shrink-0 rounded-full bg-sunken px-2 py-0.5 text-[11px] font-medium text-muted">
            Lanes
          </span>
        )}
        {project.mode === 'relay' ? (
          <span className="shrink-0 rounded-full bg-sunken px-2.5 py-0.5 text-[12px] font-medium text-muted">
            {running ? 'Working' : project.status === 'waiting' ? 'Waiting for usage' : 'Your turn'}
          </span>
        ) : (
          <StatusPill status={project.status} running={running} reason={project.statusReason} />
        )}
      </div>
      <p className="mt-1.5 line-clamp-2 min-h-[2.6em] text-[13px] leading-snug text-muted">
        {project.goal}
      </p>

      {project.mode === 'relay' && project.relay ? (
        <div className="mt-4 text-[12px] text-muted">
          <p className="truncate">
            {project.relay.order.map((s) => providerName(s.provider)).join(' → ')}
          </p>
          {project.relay.progress.length > 0 && (
            <p className="mt-0.5">
              Checklist: {project.relay.progress.filter((x) => x.done).length} of{' '}
              {project.relay.progress.length} done
            </p>
          )}
        </div>
      ) : (
        <div className="mt-4">
          <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
            <span className="text-muted">
              {counts.total
                ? `${counts.merged} of ${counts.total} tasks merged`
                : 'Not planned yet'}
            </span>
            {counts.failed > 0 && (
              <span className="font-medium text-danger">{counts.failed} failed</span>
            )}
          </div>
          <div className="flex h-1.5 overflow-hidden rounded-full bg-sunken" aria-hidden>
            <span
              className="h-full bg-ok transition-[width] duration-700"
              style={{ width: `${pct}%` }}
            />
            {counts.active > 0 && (
              <span
                className="h-full bg-accent/60"
                style={{ width: `${(counts.active / Math.max(1, counts.total)) * 100}%` }}
              />
            )}
          </div>
        </div>
      )}

      <div className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-[12px] text-faint">
        <GitBranch className="size-3.5 shrink-0" aria-hidden />
        <span className="truncate" title={project.repoPath}>
          {folderName(project.repoPath)}
        </span>
        {needs ? (
          <span className="ml-auto shrink-0 rounded-full bg-warn-soft px-2 py-0.5 font-medium whitespace-nowrap text-warn">
            {needs}
          </span>
        ) : lastEvent ? (
          <span className="ml-auto flex min-w-0 shrink items-center gap-1.5">
            <EventIcon event={lastEvent} />
            <span className="truncate">{relative(lastEvent.at, 'past')}</span>
          </span>
        ) : null}
        <ArrowRight
          className="size-3.5 shrink-0 opacity-0 transition group-hover:opacity-100"
          aria-hidden
        />
      </div>
    </button>
  );
}
