import type { Targets } from '@plenum/shared';
import { textareaClass } from './form';

type Screen = Targets['screens'][number];
type Theme = Targets['themes'][number];
const SCREENS: { value: Screen; label: string }[] = [
  { value: 'computer', label: 'Computer' },
  { value: 'tablet', label: 'Tablet' },
  { value: 'phone', label: 'Phone' },
];
const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** "Computer and phone · light". */
export function targetsText(t: Pick<Targets, 'screens' | 'themes'>): string {
  const list = (items: string[]) =>
    items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  const screens = list(t.screens);
  return `${screens.charAt(0).toUpperCase()}${screens.slice(1)} · ${list(t.themes)}`;
}

function Choices<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; label: string }[];
  value: T[];
  onChange: (value: T[]) => void;
}) {
  return (
    <fieldset className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      <legend className="sr-only">{label}</legend>
      <span aria-hidden className="w-16 text-[12.5px] text-faint">
        {label}
      </span>
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <label
            key={o.value}
            className="inline-flex cursor-pointer items-center gap-1.5 text-[13px]"
          >
            <input
              type="checkbox"
              checked={on}
              // At least one stays chosen.
              disabled={on && value.length === 1}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? options.map((x) => x.value).filter((v) => v === o.value || value.includes(v))
                    : value.filter((v) => v !== o.value),
                )
              }
              className="size-4 accent-[var(--accent)]"
            />
            {o.label}
          </label>
        );
      })}
    </fieldset>
  );
}

/** Screens and themes a project is made for (1.2). */
export function TargetsPicker({
  value,
  onChange,
}: {
  value: Pick<Targets, 'screens' | 'themes'>;
  onChange: (value: Pick<Targets, 'screens' | 'themes'>) => void;
}) {
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-line px-3.5 py-2.5">
      <Choices
        label="Screens"
        options={SCREENS}
        value={value.screens}
        onChange={(screens) => onChange({ ...value, screens })}
      />
      <Choices
        label="Themes"
        options={THEMES}
        value={value.themes}
        onChange={(themes) => onChange({ ...value, themes })}
      />
    </div>
  );
}

/** One item per line; every agent sees them, and reviewers never ask for them. */
export function ScopeField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={3}
      placeholder={'No login\nEnglish only\nNo backend'}
      aria-label="Out of scope"
      className={textareaClass}
    />
  );
}

export const scopeLines = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** What adding targets calls for: "Add a dark mode", "Make it work on phones". */
export function newTargetTasks(
  before: Pick<Targets, 'screens' | 'themes'> | null,
  after: Pick<Targets, 'screens' | 'themes'>,
): string[] {
  if (!before) return [];
  const tasks: string[] = [];
  if (after.themes.includes('dark') && !before.themes.includes('dark'))
    tasks.push('Add a dark mode');
  if (after.themes.includes('light') && !before.themes.includes('light'))
    tasks.push('Add a light mode');
  if (after.screens.includes('phone') && !before.screens.includes('phone'))
    tasks.push('Make it work on phones');
  if (after.screens.includes('tablet') && !before.screens.includes('tablet'))
    tasks.push('Make it work on tablets');
  if (after.screens.includes('computer') && !before.screens.includes('computer'))
    tasks.push('Make it work on computers');
  return tasks;
}
