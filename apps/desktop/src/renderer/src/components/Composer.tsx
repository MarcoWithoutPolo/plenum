import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowUp, FileText, Image, Paperclip, Square, X } from 'lucide-react';
import type { Attachment } from '@plenum/shared';
import { api } from '@/lib/api';
import { errorText, useApp } from '@/lib/store';
import { settle } from '@/lib/settle';

/** At most this many files with one message. */
const MAX_FILES = 8;

export function Composer({
  onSend,
  onStop,
  running,
  disabled,
  placeholder,
  toolbar,
  autoFocus = true,
}: {
  /** 1.3: with the files and images attached (saved already, in Plenum's data folder). */
  onSend: (text: string, attachments: Attachment[]) => void;
  onStop?: () => void;
  running: boolean;
  disabled?: boolean;
  placeholder: string;
  toolbar?: ReactNode;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const toast = useApp((s) => s.showToast);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus && !running) ref.current?.focus();
  }, [autoFocus, running]);

  /** Save what was picked, dropped or pasted; each one that can't be attached says why. */
  const attach = async (list: File[]) => {
    if (!list.length) return;
    setSaving(true);
    try {
      for (const file of list.slice(0, MAX_FILES - files.length)) {
        try {
          // A pasted screenshot has no useful name.
          const name =
            file.name && file.name !== 'image.png' ? file.name : `pasted-${Date.now()}.png`;
          const saved = await api().attachments.save(
            name,
            new Uint8Array(await file.arrayBuffer()),
          );
          setFiles((f) => [...f, saved]);
        } catch (err) {
          toast('error', errorText(err));
        }
      }
      if (list.length > MAX_FILES - files.length)
        toast('error', `At most ${MAX_FILES} files with one message.`);
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    const value = text.trim();
    if ((!value && !files.length) || running || disabled || saving) return;
    onSend(value, files);
    setText('');
    setFiles([]);
  };

  return (
    <div
      onDragOver={(e) => {
        if (disabled || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (disabled) return;
        e.preventDefault();
        setDragging(false);
        settle(attach([...e.dataTransfer.files]));
      }}
      className={`rounded-2xl border bg-panel shadow-card focus-within:border-accent/60 ${dragging ? 'border-accent border-dashed' : 'border-line-strong'}`}
    >
      {files.length > 0 && (
        <ul aria-label="Attached" className="flex flex-wrap gap-1.5 px-3 pt-3">
          {files.map((f) => (
            <li
              key={f.path}
              className="inline-flex max-w-64 items-center gap-1.5 rounded-lg border border-line bg-sunken py-1 pr-1 pl-2 text-[12px]"
            >
              {f.kind === 'image' ? (
                <Image className="size-3.5 shrink-0 text-faint" aria-hidden />
              ) : (
                <FileText className="size-3.5 shrink-0 text-faint" aria-hidden />
              )}
              <span className="truncate" title={f.name}>
                {f.name}
              </span>
              <button
                type="button"
                aria-label={`Remove ${f.name}`}
                onClick={() => setFiles((list) => list.filter((x) => x.path !== f.path))}
                className="grid size-5 place-items-center rounded text-muted hover:bg-panel hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={ref}
        value={text}
        rows={1}
        disabled={disabled}
        placeholder={placeholder}
        aria-label="Message"
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const pasted = [...e.clipboardData.files];
          if (!pasted.length) return;
          e.preventDefault();
          settle(attach(pasted));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
        className="block max-h-[260px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[14.5px] leading-relaxed outline-none focus-visible:outline-none placeholder:text-faint disabled:opacity-60"
      />
      <div className="flex items-center gap-2 px-2.5 pb-2.5">
        <button
          type="button"
          aria-label="Attach files or images"
          title="Attach files or images (or drop or paste them here)"
          disabled={disabled || saving || files.length >= MAX_FILES}
          onClick={() => picker.current?.click()}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-sunken hover:text-ink disabled:opacity-40"
        >
          <Paperclip className="size-4" />
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          aria-hidden
          tabIndex={-1}
          onChange={(e) => {
            settle(attach([...(e.target.files ?? [])]));
            e.target.value = '';
          }}
        />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">{toolbar}</div>
        <span className="hidden text-[11.5px] text-faint sm:inline">
          Shift+Enter for a new line
        </span>
        {running ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop"
            title="Stop"
            className="grid size-8 place-items-center rounded-full bg-ink text-bg hover:opacity-85"
          >
            <Square className="size-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={submit}
            disabled={(!text.trim() && !files.length) || disabled || saving}
            aria-label="Send"
            title="Send (Enter)"
            className="grid size-8 place-items-center rounded-full bg-accent text-white transition hover:brightness-110 disabled:opacity-35"
          >
            <ArrowUp className="size-4" />
          </button>
        )}
      </div>
    </div>
  );
}

/** The files a sent message came with, as small chips. */
export function AttachedList({ files }: { files: Attachment[] }) {
  if (!files.length) return null;
  return (
    <ul aria-label="Attached" className="mt-1.5 flex flex-wrap justify-end gap-1.5">
      {files.map((f) => (
        <li
          key={f.path}
          className="inline-flex max-w-64 items-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-1 text-[12px] text-muted"
        >
          {f.kind === 'image' ? (
            <Image className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <FileText className="size-3.5 shrink-0" aria-hidden />
          )}
          <span className="truncate" title={f.name}>
            {f.name}
          </span>
        </li>
      ))}
    </ul>
  );
}
