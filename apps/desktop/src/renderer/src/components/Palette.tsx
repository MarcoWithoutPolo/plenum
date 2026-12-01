import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  FolderKanban,
  Inbox,
  Keyboard,
  MessageSquare,
  MessageSquarePlus,
  Pause,
  Play,
  Plug,
  Search,
  Settings,
  Users,
} from 'lucide-react';
import type { SearchHit } from '@plenum/core';
import { api } from '@/lib/api';
import { useProjects } from '@/lib/projects';
import { settle } from '@/lib/settle';
import { SHOW_SHORTCUTS } from '@/lib/events';
import { useApp, type Screen } from '@/lib/store';

interface Item {
  id: string;
  label: string;
  /** Shown after the label, dimmer: where it is, or what matched. */
  detail?: string;
  icon: React.ReactNode;
  run: () => void;
}

/**
 * Ctrl+K (1.3): go anywhere, do the common things, and search every chat, council, project, task
 * and decision. Type to filter; arrows move, Enter opens, Escape closes.
 */
export function Palette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const go = useApp((s) => s.open);
  const threads = useApp((s) => s.threads);
  const summaries = useProjects((s) => s.summaries);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState<boolean | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setHits([]);
    setActive(0);
    settle(
      api()
        .settings.get()
        .then((s) => setPaused(s.limits.pauseAll)),
    );
    requestAnimationFrame(() => input.current?.focus());
  }, [open]);

  // Full-text search, a moment after typing stops.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(() => settle(api().search(q).then(setHits)), 120);
    return () => clearTimeout(t);
  }, [query]);

  const items = useMemo(() => {
    const to = (screen: Screen) => () => go(screen);
    const commands: Item[] = [
      {
        id: 'c:chat',
        label: 'New chat',
        icon: <MessageSquarePlus className="size-4" />,
        run: to({ name: 'chat' }),
      },
      {
        id: 'c:council',
        label: 'Ask the council',
        icon: <Users className="size-4" />,
        run: to({ name: 'council' }),
      },
      {
        id: 'c:projects',
        label: 'Projects',
        detail: 'and New project',
        icon: <FolderKanban className="size-4" />,
        run: to({ name: 'projects' }),
      },
      {
        id: 'c:inbox',
        label: 'Inbox',
        icon: <Inbox className="size-4" />,
        run: to({ name: 'approvals' }),
      },
      {
        id: 'c:usage',
        label: 'Usage',
        icon: <BarChart3 className="size-4" />,
        run: to({ name: 'usage' }),
      },
      {
        id: 'c:accounts',
        label: 'Accounts',
        icon: <Plug className="size-4" />,
        run: to({ name: 'accounts' }),
      },
      {
        id: 'c:settings',
        label: 'Settings',
        icon: <Settings className="size-4" />,
        run: to({ name: 'settings' }),
      },
      {
        id: 'c:pause',
        label: paused ? 'Resume everything' : 'Pause everything',
        detail: paused ? 'projects start new steps again' : 'no project starts new steps',
        icon: paused ? <Play className="size-4" /> : <Pause className="size-4" />,
        run: () => settle(api().settings.update({ limits: { pauseAll: !paused } })),
      },
      {
        id: 'c:keys',
        label: 'Keyboard shortcuts',
        icon: <Keyboard className="size-4" />,
        run: () => window.dispatchEvent(new Event(SHOW_SHORTCUTS)),
      },
    ];
    const recent: Item[] = [
      ...threads.slice(0, 20).map((t) => ({
        id: `t:${t.id}`,
        label: t.title,
        detail: t.mode === 'council' ? 'council' : 'chat',
        icon:
          t.mode === 'council' ? (
            <Users className="size-4" />
          ) : (
            <MessageSquare className="size-4" />
          ),
        run: to({ name: t.mode === 'council' ? 'council' : 'chat', threadId: t.id }),
      })),
      ...summaries.slice(0, 20).map((s) => ({
        id: `p:${s.project.id}`,
        label: s.project.name,
        detail: 'project',
        icon: <FolderKanban className="size-4" />,
        run: to({ name: 'projects', projectId: s.project.id }),
      })),
    ];
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (i: Item) =>
      words.every((w) => `${i.label} ${i.detail ?? ''}`.toLowerCase().includes(w));
    const found: Item[] = hits.map((h) => ({
      id: `s:${h.kind}:${h.ref}`,
      label: h.title,
      detail: h.snippet,
      icon:
        h.where === 'project' ? (
          <FolderKanban className="size-4" />
        ) : h.where === 'council' ? (
          <Users className="size-4" />
        ) : (
          <MessageSquare className="size-4" />
        ),
      run: to(
        h.where === 'project'
          ? { name: 'projects', projectId: h.parent }
          : { name: h.where, threadId: h.parent },
      ),
    }));
    const shown = words.length ? [...commands, ...recent].filter(matches) : commands;
    const seen = new Set(shown.map((i) => i.id.slice(2)));
    return [...shown, ...found.filter((f) => !seen.has(f.id.split(':').at(-1)!))].slice(0, 40);
  }, [query, hits, threads, summaries, paused, go]);

  useEffect(() => setActive(0), [query, hits]);
  if (!open) return null;

  const choose = (item: Item | undefined) => {
    if (!item) return;
    onClose();
    item.run();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 pt-[12vh]"
      onMouseDown={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Go to or search"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-[min(640px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-line bg-elev shadow-[0_12px_40px_-8px_rgb(0_0_0/0.25)] pop-in"
      >
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Search className="size-4 shrink-0 text-faint" aria-hidden />
          <input
            ref={input}
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, items.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                choose(items[active]);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              }
            }}
            placeholder="Go to, or search chats, councils and projects…"
            aria-label="Go to or search"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${active}` : undefined}
            role="combobox"
            aria-expanded="true"
            className="h-12 min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-faint"
          />
          <kbd className="rounded border border-line px-1.5 text-[11px] text-faint">Esc</kbd>
        </div>
        <ul
          id="palette-list"
          role="listbox"
          aria-label="Results"
          className="max-h-[52vh] overflow-y-auto p-1.5"
        >
          {items.length === 0 && (
            <li className="px-3 py-6 text-center text-[13px] text-faint">Nothing found</li>
          )}
          {items.map((item, i) => (
            <li
              key={item.id}
              id={`palette-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setActive(i)}
              onClick={() => choose(item)}
              className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-[13px] ${
                i === active ? 'bg-sunken' : ''
              }`}
            >
              <span className="shrink-0 text-muted">{item.icon}</span>
              <span className="shrink-0 font-medium">{item.label}</span>
              {item.detail && (
                <span className="min-w-0 truncate text-[12px] text-faint">
                  {marked(item.detail)}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** The search snippet with its «matches» in bold. */
function marked(text: string): React.ReactNode {
  const parts = text.split(/«|»/);
  return parts.map((p, i) =>
    i % 2 ? (
      <b key={i} className="font-semibold text-ink">
        {p}
      </b>
    ) : (
      p
    ),
  );
}
