import { useState } from 'react';
import {
  BarChart3,
  FolderKanban,
  Inbox,
  MessageSquarePlus,
  MessagesSquare,
  Plug,
  Search,
  Settings,
  Trash2,
  Users,
} from 'lucide-react';
import type { Thread } from '@plenum/shared';
import { pendingApprovalCount, useProjects } from '@/lib/projects';
import { useApp } from '@/lib/store';
import { api } from '@/lib/api';
import { settle } from '@/lib/settle';
import { SHOW_PALETTE } from '@/lib/events';
import { ProviderDot, timeAgo } from './bits';

export function Sidebar() {
  const threads = useApp((s) => s.threads);
  const screen = useApp((s) => s.screen);
  const providers = useApp((s) => s.providers);
  const open = useApp((s) => s.open);
  const platform = window.plenum?.platform;

  const summaries = useProjects((s) => s.summaries);
  const approvals = useProjects((s) => s.approvals);
  const activeId = 'threadId' in screen ? screen.threadId : undefined;
  const runningCount = summaries.filter((s) => s.running).length;
  const pending = pendingApprovalCount(approvals);
  const ready = providers.filter((p) => p.auth === 'signed_in').length;

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col border-r border-line bg-sidebar">
      <div
        className={`drag flex h-10 shrink-0 items-center gap-2 px-4 ${platform === 'darwin' ? 'pl-20' : ''}`}
      >
        <Logo />
        <span className="text-[13.5px] font-semibold tracking-tight">Plenum</span>
      </div>

      <div className="px-2.5 pt-2">
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event(SHOW_PALETTE))}
          className="flex h-8 w-full items-center gap-2 rounded-lg border border-line bg-panel px-2.5 text-left text-[12.5px] text-faint hover:text-ink"
        >
          <Search className="size-3.5" aria-hidden />
          <span className="flex-1">Search</span>
          <kbd className="text-[11px]">{api().platform === 'darwin' ? '⌘K' : 'Ctrl+K'}</kbd>
        </button>
      </div>

      <div className="flex flex-col gap-0.5 px-2.5 pt-2">
        <NavButton
          icon={<MessageSquarePlus className="size-4" />}
          label="New chat"
          active={screen.name === 'chat' && !activeId}
          onClick={() => open({ name: 'chat' })}
          shortcut={api().platform === 'darwin' ? '⌘N' : 'Ctrl+N'}
        />
        <NavButton
          icon={<Users className="size-4" />}
          label="Ask the council"
          active={screen.name === 'council' && !activeId}
          onClick={() => open({ name: 'council' })}
        />
        <NavButton
          icon={<FolderKanban className="size-4" />}
          label="Projects"
          active={screen.name === 'projects'}
          onClick={() => open({ name: 'projects' })}
          trailing={
            runningCount > 0 ? (
              <span className="ml-auto inline-flex items-center gap-1.5 text-[11.5px] font-medium text-ok">
                <span className="live-dot size-1.5 rounded-full bg-ok" aria-hidden />
                {runningCount} running
              </span>
            ) : undefined
          }
        />
      </div>

      <div className="mt-4 flex items-center px-5 pb-1.5 text-[11.5px] font-semibold tracking-wide text-faint uppercase">
        Recent
      </div>
      <nav aria-label="Recent chats" className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
        {threads.length === 0 ? (
          <p className="px-2.5 py-2 text-[12.5px] text-faint">
            Your chats and councils show up here.
          </p>
        ) : (
          threads.map((t) => (
            <ThreadRow
              key={t.id}
              thread={t}
              active={t.id === activeId}
              onOpen={() =>
                open({ name: t.mode === 'council' ? 'council' : 'chat', threadId: t.id })
              }
            />
          ))
        )}
      </nav>

      <div className="flex flex-col gap-0.5 border-t border-line p-2.5">
        <NavButton
          icon={<Inbox className="size-4" />}
          label="Inbox"
          active={screen.name === 'approvals'}
          onClick={() => open({ name: 'approvals' })}
          trailing={
            pending > 0 ? (
              <span
                className="ml-auto grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white"
                aria-label={`${pending} waiting`}
              >
                {pending}
              </span>
            ) : undefined
          }
        />
        <NavButton
          icon={<BarChart3 className="size-4" />}
          label="Usage"
          active={screen.name === 'usage'}
          onClick={() => open({ name: 'usage' })}
        />
        <NavButton
          icon={<Plug className="size-4" />}
          label="Accounts"
          active={screen.name === 'accounts'}
          onClick={() => open({ name: 'accounts' })}
          trailing={
            <span className="ml-auto flex items-center gap-1" aria-label={`${ready} connected`}>
              {providers.map((p) => (
                <span key={p.provider} className={p.auth === 'signed_in' ? '' : 'opacity-25'}>
                  <ProviderDot provider={p.provider} size={7} />
                </span>
              ))}
            </span>
          }
        />
        <NavButton
          icon={<Settings className="size-4" />}
          label="Settings"
          active={screen.name === 'settings'}
          onClick={() => open({ name: 'settings' })}
        />
      </div>
    </aside>
  );
}

function NavButton({
  icon,
  label,
  active,
  onClick,
  disabled,
  hint,
  shortcut,
  trailing,
}: {
  icon: React.ReactNode;
  label: string;
  active?: boolean;
  onClick: () => void;
  disabled?: boolean;
  hint?: string;
  shortcut?: string;
  trailing?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-current={active ? 'page' : undefined}
      className={`flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13.5px] transition ${
        active
          ? 'bg-panel font-medium text-ink shadow-card'
          : 'text-muted hover:bg-panel/60 hover:text-ink'
      } disabled:cursor-default disabled:opacity-55 disabled:hover:bg-transparent disabled:hover:text-muted`}
    >
      {icon}
      <span>{label}</span>
      {hint && (
        <span className="ml-auto rounded bg-sunken px-1.5 text-[10.5px] font-medium text-faint">
          {hint}
        </span>
      )}
      {shortcut && !trailing && <span className="ml-auto text-[11px] text-faint">{shortcut}</span>}
      {trailing}
    </button>
  );
}

function ThreadRow({
  thread,
  active,
  onOpen,
}: {
  thread: Thread;
  active: boolean;
  onOpen: () => void;
}) {
  const remove = useApp((s) => s.removeThread);
  const [confirm, setConfirm] = useState(false);
  return (
    <div
      className={`group relative flex items-center rounded-lg ${active ? 'bg-panel shadow-card' : 'hover:bg-panel/60'}`}
      onMouseLeave={() => setConfirm(false)}
    >
      <button
        type="button"
        onClick={onOpen}
        aria-current={active ? 'page' : undefined}
        className="flex min-w-0 flex-1 items-center gap-2.5 py-1.5 pr-8 pl-2.5 text-left"
      >
        {thread.mode === 'council' ? (
          <Users className="size-3.5 shrink-0 text-faint" />
        ) : (
          <MessagesSquare className="size-3.5 shrink-0 text-faint" />
        )}
        <span className={`min-w-0 flex-1 truncate text-[13px] ${active ? 'font-medium' : ''}`}>
          {thread.title}
        </span>
        <span className="shrink-0 text-[11px] text-faint group-focus-within:invisible group-hover:invisible">
          {timeAgo(thread.updatedAt)}
        </span>
      </button>
      <button
        type="button"
        aria-label={confirm ? 'Confirm delete' : `Delete ${thread.title}`}
        title={confirm ? 'Click again to delete' : 'Delete'}
        onClick={() => (confirm ? settle(remove(thread.id)) : setConfirm(true))}
        // Shown on hover and on keyboard focus, so Tab reaches it too (U22).
        className={`absolute right-1 rounded-md p-1 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100 ${
          confirm ? 'bg-danger-soft text-danger' : 'text-faint hover:bg-sunken hover:text-ink'
        }`}
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  );
}

function Logo() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" aria-hidden>
      <circle cx="12" cy="6.5" r="3.2" fill="var(--claude)" />
      <circle cx="6.5" cy="16" r="3.2" fill="var(--codex)" />
      <circle cx="17.5" cy="16" r="3.2" fill="var(--antigravity)" />
      <circle cx="12" cy="13" r="2.2" fill="var(--accent)" />
    </svg>
  );
}
