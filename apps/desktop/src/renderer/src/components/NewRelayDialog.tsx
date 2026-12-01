import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, FolderGit2, X } from 'lucide-react';
import type { FolderState } from '@plenum/core';
import type { Seat } from '@plenum/shared';
import { api } from '@/lib/api';
import { useProjects } from '@/lib/projects';
import { errorText, providerName, readyProviders, useApp } from '@/lib/store';
import { settle } from '@/lib/settle';
import { FolderRow } from '@/screens/NewProjectWizard';
import { Button, ProviderDot } from './bits';
import { Dialog } from './Dialog';
import { Field, Segmented, defaultRouting, textareaClass } from './form';

/**
 * New relay (1.5): a folder, what you want done, and who works in what order. One AI at a time;
 * when it runs out the next carries on. Your branch is left alone until you apply the work.
 */
export function NewRelayDialog({
  open,
  onClose,
  onLanes,
}: {
  open: boolean;
  onClose: (createdId?: string) => void;
  /** The pipeline instead: the full setup with planning and parallel tasks. */
  onLanes: () => void;
}) {
  const providers = useApp((s) => s.providers);
  const toast = useApp((s) => s.showToast);
  const refresh = useProjects((s) => s.refresh);
  const ready = useMemo(() => readyProviders(providers), [providers]);
  const [folder, setFolder] = useState<FolderState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [order, setOrder] = useState<Seat[]>([]);
  const [checker, setChecker] = useState<'auto' | 'off'>('auto');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFolder(null);
    setMessage('');
    setTouched(false);
    setChecker('auto');
    setOrder(defaultRouting(ready).builder);
    // Only when the dialog opens; the order you set stays while it's open.
  }, [open]);

  const inspect = async (path: string) => {
    setBusy('inspect');
    try {
      setFolder(await api().projects.inspectFolder(path));
    } catch (err) {
      toast('error', errorText(err));
    } finally {
      setBusy(null);
    }
  };
  const choose = async () => {
    const path = await api().projects.pickRepo();
    if (path) await inspect(path);
  };
  const setUpGit = async () => {
    if (!folder || folder.kind === 'missing' || folder.kind === 'ready') return;
    setBusy('git');
    try {
      const done = await api().projects.setUpGit(
        folder.kind === 'nested' ? folder.root : folder.path,
      );
      await inspect(done.root);
    } catch (err) {
      toast('error', errorText(err));
    } finally {
      setBusy(null);
    }
  };
  const readyFolder = folder?.kind === 'ready' ? folder : null;
  const move = (i: number, by: number) =>
    setOrder((o) => {
      const next = o.slice();
      const [s] = next.splice(i, 1);
      next.splice(i + by, 0, s!);
      return next;
    });
  const unused = ready.filter((p) => !order.some((s) => s.provider === p.provider));

  const start = async () => {
    setTouched(true);
    if (!readyFolder || !message.trim() || !order.length) return;
    setBusy('create');
    try {
      const project = await api().relay.create({
        repoPath: readyFolder.root,
        message: message.trim(),
        order,
        checker: checker === 'auto' ? 'auto' : null,
      });
      await refresh();
      onClose(project.id);
    } catch (err) {
      toast('error', errorText(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => onClose()}
      title="New relay"
      description="One AI works at a time. When it runs out, the next carries on from where it stopped."
      width={620}
      footer={
        <>
          <button
            type="button"
            onClick={onLanes}
            className="mr-auto text-[12.5px] font-medium text-muted hover:text-ink"
          >
            Plan and build in parallel instead (lanes)…
          </button>
          <Button onClick={() => onClose()}>Cancel</Button>
          <Button variant="primary" disabled={busy !== null} onClick={() => settle(start())}>
            {busy === 'create' ? 'Starting…' : 'Start'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field
          label="Folder"
          error={touched && !readyFolder ? 'Choose a folder and set it up first' : undefined}
        >
          {folder ? (
            <FolderRow
              folder={folder}
              busy={busy}
              onChange={() => settle(choose())}
              onSetUp={() => settle(setUpGit())}
              onUseRoot={(root) => settle(inspect(root))}
            />
          ) : (
            <button
              type="button"
              onClick={() => settle(choose())}
              disabled={busy !== null}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-5 text-[13px] font-medium text-muted transition hover:border-accent/50 hover:bg-accent-soft/40 hover:text-accent-ink"
            >
              <FolderGit2 className="size-4" aria-hidden />
              {busy === 'inspect' ? 'Checking…' : 'Choose a folder'}
            </button>
          )}
        </Field>
        <Field
          label="What do you want done?"
          error={touched && !message.trim() ? 'Say what you want done' : undefined}
        >
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={4}
            aria-label="Message"
            placeholder="Make a landing page for the bakery with the menu and opening hours"
            className={textareaClass}
          />
        </Field>
        <Field label="Relay order" hint="The first works; when it runs out, the next carries on.">
          <ol aria-label="Relay order" className="flex flex-col gap-1">
            {order.map((s, i) => (
              <li
                key={s.provider}
                className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-[13px]"
              >
                <span className="w-3 text-[11px] text-faint">{i + 1}</span>
                <ProviderDot provider={s.provider} /> {providerName(s.provider)}
                <span className="ml-auto flex items-center gap-0.5">
                  <IconButton
                    label={`Move ${providerName(s.provider)} up`}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp className="size-3" />
                  </IconButton>
                  <IconButton
                    label={`Move ${providerName(s.provider)} down`}
                    disabled={i === order.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown className="size-3" />
                  </IconButton>
                  <IconButton
                    label={`Remove ${providerName(s.provider)}`}
                    disabled={order.length === 1}
                    onClick={() => setOrder((o) => o.filter((x) => x.provider !== s.provider))}
                  >
                    <X className="size-3" />
                  </IconButton>
                </span>
              </li>
            ))}
          </ol>
          {unused.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {unused.map((p) => (
                <button
                  key={p.provider}
                  type="button"
                  onClick={() => setOrder((o) => [...o, { provider: p.provider }])}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-[12px] text-muted hover:bg-sunken"
                >
                  + <ProviderDot provider={p.provider} /> {providerName(p.provider)}
                </button>
              ))}
            </div>
          )}
        </Field>
        <Field
          label="Outside checker"
          hint="When the work is done, an AI that didn't do it sweeps the whole change and gives you notes to send or not."
        >
          <Segmented
            label="Outside checker"
            value={checker}
            onChange={setChecker}
            options={[
              { value: 'auto', label: 'Another company' },
              { value: 'off', label: 'Off' },
            ]}
          />
        </Field>
      </div>
    </Dialog>
  );
}

function IconButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-6 place-items-center rounded-md text-faint hover:bg-sunken hover:text-ink disabled:opacity-30"
    >
      {children}
    </button>
  );
}
