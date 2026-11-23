import type { TaskEstimate } from '@plenum/shared';

/**
 * Review by risk (1.1, the Balanced preset). When a task's tests pass, how much review it needs,
 * from what Plenum already knows: the planner's estimate, the real size of the change, and which
 * files it touched.
 */
export type Risk = 'low' | 'medium' | 'high';

/** Up to this many changed lines, a task with nothing sensitive in it is low risk. */
export const SMALL_LINES = 120;
/** Over this many, it's high risk whatever it touched (and too big to judge on tests alone). */
export const LARGE_LINES = 400;

/** Paths whose changes always get a full review. */
const SENSITIVE: { pattern: RegExp; why: string }[] = [
  {
    pattern: /(^|\/)(auth|login|session|password|oauth|token|crypto|payment|billing|checkout)/i,
    why: 'security or payment code',
  },
  { pattern: /(^|\/)\.env(\.|$)|secret|credential/i, why: 'secrets or credentials' },
  { pattern: /(^|\/)(migrations?|schema)(\/|\.)|\.sql$/i, why: 'a database migration or schema' },
  {
    pattern:
      /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|Cargo\.(toml|lock)|go\.(mod|sum)|Gemfile(\.lock)?|composer\.(json|lock))$/,
    why: 'dependencies',
  },
  {
    pattern:
      /(^|\/)(\.github\/workflows\/|\.gitlab-ci|Dockerfile|docker-compose|vercel\.json|netlify\.toml|fly\.toml|\.circleci\/)/i,
    why: 'CI or deploy settings',
  },
];

export interface RiskInput {
  estimate?: TaskEstimate | null;
  /** Lines added and removed, from the diff. */
  lines: number;
  /** The files the change touched. */
  files: string[];
}

/** A task's risk and the reason, in words for the log. */
export function taskRisk({ estimate, lines, files }: RiskInput): { risk: Risk; why: string } {
  const size = `${lines} line${lines === 1 ? '' : 's'}`;
  const sensitive = files
    .map((f) => SENSITIVE.find((s) => s.pattern.test(f.replace(/\\/g, '/'))))
    .find(Boolean);
  if (sensitive) return { risk: 'high', why: `it changes ${sensitive.why}` };
  if (estimate?.risk === 'high') return { risk: 'high', why: 'the planner rated it high risk' };
  if (lines > LARGE_LINES) return { risk: 'high', why: `a large change (${size})` };
  if (lines <= SMALL_LINES) return { risk: 'low', why: `${size}, no sensitive files` };
  return { risk: 'medium', why: `${size}, no sensitive files` };
}
