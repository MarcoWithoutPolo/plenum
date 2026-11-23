import { z } from 'zod';
import type { AskPolicy, ReviewEffort, RetryStrategy } from './project.js';

/**
 * Presets (1.1): three ways to run a project, instead of a dozen settings. A preset is resolved
 * into the project's own settings when the project is made, so changing your defaults or a
 * preset later never changes a project that already exists.
 */
export const Preset = z.enum(['fast', 'balanced', 'thorough']);
export type Preset = z.infer<typeof Preset>;

export interface PresetSettings {
  reviewEffort: ReviewEffort;
  /** An AI that can see reviews the screenshots of web pages. */
  visualReview: boolean;
  askPolicy: AskPolicy;
  maxParallel: number;
  maxAttempts: number;
  retryStrategy: RetryStrategy;
  /** Questions and the draft plan before Start (Thorough), or inside the run (the others). */
  clarifyFirst: boolean;
}

export const PRESETS: Record<Preset, PresetSettings> = {
  fast: {
    reviewEffort: 'none',
    visualReview: false,
    askPolicy: 'decide',
    maxParallel: 3,
    maxAttempts: 2,
    retryStrategy: 'escalate',
    clarifyFirst: false,
  },
  balanced: {
    reviewEffort: 'risk',
    visualReview: true,
    askPolicy: 'ask',
    maxParallel: 2,
    maxAttempts: 3,
    retryStrategy: 'escalate',
    clarifyFirst: false,
  },
  thorough: {
    reviewEffort: 'same',
    visualReview: true,
    askPolicy: 'ask',
    maxParallel: 1,
    maxAttempts: 3,
    retryStrategy: 'escalate',
    clarifyFirst: true,
  },
};

export const PRESET_NAMES: Record<Preset, string> = {
  fast: 'Fast',
  balanced: 'Balanced',
  thorough: 'Thorough',
};

/** What each preset does, in one line (the measured comparison comes from the bench). */
export const PRESET_HINTS: Record<Preset, string> = {
  fast: 'Tests decide; agents decide and tell you; three tasks at once.',
  balanced: 'Reviews where the risk is: small safe tasks merge on their tests.',
  thorough: 'Every task reviewed by another AI; questions and the plan before it starts.',
};

const KEYS = [
  'reviewEffort',
  'visualReview',
  'askPolicy',
  'maxParallel',
  'maxAttempts',
  'retryStrategy',
] as const satisfies readonly (keyof PresetSettings)[];

/** Whether these settings are exactly a preset's (Clarify-first is a start-up choice, not kept). */
export function matchesPreset(
  preset: Preset,
  settings: Pick<PresetSettings, (typeof KEYS)[number]>,
): boolean {
  return KEYS.every((k) => PRESETS[preset][k] === settings[k]);
}

/** A preset with your own changes on top (Settings → New projects, or Customize). */
export function withChanges(
  preset: Preset,
  custom: Partial<PresetSettings> = {},
): PresetSettings & { changed: (keyof PresetSettings)[] } {
  const base = PRESETS[preset];
  const changed = (Object.keys(custom) as (keyof PresetSettings)[]).filter(
    (k) => custom[k] !== undefined && custom[k] !== base[k],
  );
  return { ...base, ...custom, changed };
}
