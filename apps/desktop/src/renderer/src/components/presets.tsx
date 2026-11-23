import {
  PRESET_HINTS,
  PRESET_NAMES,
  PRESETS,
  Preset as PresetSchema,
  type Preset,
  type PresetSettings,
  type ReviewEffort,
} from '@plenum/shared';
import { ASK_POLICIES, Field, STRATEGIES, Segmented, Switch } from './form';

const PRESETS_IN_ORDER = PresetSchema.options;

export const REVIEW_EFFORTS: { value: ReviewEffort; label: string; hint: string }[] = [
  {
    value: 'same',
    label: 'Every task',
    hint: 'A different AI reviews every task, at the model and effort set in the team.',
  },
  {
    value: 'risk',
    label: 'By risk',
    hint: 'Small, low-risk tasks merge on their tests; others get a light review, and risky ones (security, migrations, dependencies, deploy settings, big changes) a full one.',
  },
  {
    value: 'light',
    label: 'Light',
    hint: 'Reviewers think at their lightest level, or use their fast model.',
  },
  {
    value: 'none',
    label: 'Tests only',
    hint: 'A task whose tests pass merges without a reviewer. The last task is still reviewed against the goal, and a project without tests is always reviewed.',
  },
];

/** Fast · Balanced · Thorough, with what the chosen one does. */
export function PresetPicker({
  value,
  changed,
  onChange,
  size,
}: {
  value: Preset;
  /** You changed some of its settings: shown as "Balanced (changed)". */
  changed?: boolean;
  onChange: (preset: Preset) => void;
  size?: 'sm';
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Segmented
        label="Preset"
        {...(size && { size })}
        value={value}
        onChange={onChange}
        options={PRESETS_IN_ORDER.map((p) => ({
          value: p,
          label: p === value && changed ? `${PRESET_NAMES[p]} (changed)` : PRESET_NAMES[p],
        }))}
      />
      <p className="text-[12px] text-faint">{PRESET_HINTS[value]}</p>
    </div>
  );
}

/**
 * The settings a preset decides, each changeable (Customize). `onChange` gets the key and value;
 * the caller keeps it as a change only when it differs from the preset.
 */
export function PresetDetails({
  values,
  onChange,
  web = true,
}: {
  values: PresetSettings;
  onChange: <K extends keyof PresetSettings>(key: K, value: PresetSettings[K]) => void;
  /** Visual review only matters for web projects; unknown before the folder is chosen. */
  web?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-4 @max-[40rem]:grid-cols-1">
      <Field
        label="Reviews"
        hintBelow
        hint={REVIEW_EFFORTS.find((r) => r.value === values.reviewEffort)?.hint}
      >
        <Segmented
          size="sm"
          label="Reviews"
          value={values.reviewEffort}
          onChange={(v) => onChange('reviewEffort', v)}
          options={REVIEW_EFFORTS.map((r) => ({ value: r.value, label: r.label }))}
        />
      </Field>
      <Field
        label="When agents need a decision"
        hintBelow
        hint={ASK_POLICIES.find((p) => p.value === values.askPolicy)?.hint}
      >
        <Segmented
          size="sm"
          label="When agents need a decision"
          value={values.askPolicy}
          onChange={(v) => onChange('askPolicy', v)}
          options={ASK_POLICIES.map((p) => ({ value: p.value, label: p.label }))}
        />
      </Field>
      <Field
        label="Parallel tasks"
        hintBelow
        hint="Independent tasks build at once. Merges stay one at a time and are re-tested."
      >
        <Segmented
          size="sm"
          label="Parallel tasks"
          value={values.maxParallel}
          onChange={(v) => onChange('maxParallel', v)}
          options={[1, 2, 3, 4].map((n) => ({ value: n, label: String(n) }))}
        />
      </Field>
      <Field
        label="Attempts per task"
        hintBelow
        hint="3 = first try + 2 retries. Usage limits don't use one up."
      >
        <Segmented
          size="sm"
          label="Attempts per task"
          value={values.maxAttempts}
          onChange={(v) => onChange('maxAttempts', v)}
          options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))}
        />
      </Field>
      <Field
        label="Retries"
        hintBelow
        hint={STRATEGIES.find((s) => s.value === values.retryStrategy)?.hint}
      >
        <Segmented
          size="sm"
          label="Retry strategy"
          value={values.retryStrategy}
          onChange={(v) => onChange('retryStrategy', v)}
          options={STRATEGIES.map((s) => ({ value: s.value, label: s.label }))}
        />
      </Field>
      {web && (
        <Field
          label="Visual review"
          hintBelow
          hint="For web pages: an AI that can see reviews the screenshots too. The free checks (errors, contrast, tap sizes) always run."
        >
          <span className="flex h-8 items-center">
            <Switch
              label="Visual review"
              checked={values.visualReview}
              onChange={(on) => onChange('visualReview', on)}
            />
          </span>
        </Field>
      )}
    </div>
  );
}

/** Keep a change only where it differs from the preset; an empty object is the preset itself. */
export function changeOf(
  preset: Preset,
  custom: Partial<PresetSettings>,
  key: keyof PresetSettings,
  value: unknown,
): Partial<PresetSettings> {
  const next: Record<string, unknown> = { ...custom, [key]: value };
  if (PRESETS[preset][key] === value) delete next[key];
  return next as Partial<PresetSettings>;
}
