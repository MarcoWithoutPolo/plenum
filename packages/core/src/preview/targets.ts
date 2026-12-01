import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import type { Targets } from '@plenum/shared';

/**
 * What a web project is made for (1.2): the screens and themes it's built and checked for.
 * Screenshots, the free checks and the review follow them, so an office dashboard is never
 * checked on a phone, and a light-only site never in dark mode.
 */

export const DEFAULT_TARGETS: Targets = {
  screens: ['computer', 'phone'],
  themes: ['light'],
  source: 'default',
  why: 'the usual default for a new web page',
};

const SCREEN_NAMES = { computer: 'computer', tablet: 'tablet', phone: 'phone' } as const;

/** "Computer and phone · light". */
export function targetsLine(t: Pick<Targets, 'screens' | 'themes'>): string {
  const list = (items: string[]) =>
    items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
  const screens = list(t.screens.map((s) => SCREEN_NAMES[s]));
  const themes = list(t.themes);
  return `${screens.charAt(0).toUpperCase()}${screens.slice(1)} · ${themes}`;
}

/** What the agents are told: what it's made for, and what not to add. */
export function targetsRule(t: Pick<Targets, 'screens' | 'themes'>): string {
  const missing: string[] = [];
  if (!t.themes.includes('dark')) missing.push('a dark mode');
  if (!t.themes.includes('light')) missing.push('a light mode');
  if (!t.screens.includes('phone')) missing.push('a phone layout');
  if (!t.screens.includes('tablet')) missing.push('a separate tablet layout');
  const line = `Made for: ${targetsLine(t).toLowerCase().replace(' · ', ', ')} theme${t.themes.length > 1 ? 's' : ''}.`;
  return missing.length ? `${line} Don't add ${missing.join(', ')} unless asked.` : line;
}

const SOURCE = /\.(html?|css|scss|sass|less|jsx?|tsx?|vue|svelte|astro)$/i;
const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'coverage',
  'out',
  '.vite',
]);

/** Up to `max` source files under `dir`, small ones first in, skipping build output. */
function sources(dir: string, max = 200): string[] {
  const found: string[] = [];
  const walk = (d: string, depth: number) => {
    if (depth > 5 || found.length >= max) return;
    let entries: string[];
    try {
      entries = readdirSync(d);
    } catch {
      return;
    }
    for (const name of entries) {
      if (found.length >= max) return;
      if (SKIP.has(name) || name.startsWith('.')) continue;
      const path = join(d, name);
      let st;
      try {
        st = statSync(path);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(path, depth + 1);
      else if (SOURCE.test(name) && st.size < 400_000) found.push(path);
    }
  };
  walk(dir, 0);
  return found;
}

/**
 * Targets read from the code, for free: a viewport tag or width media queries mean phones; a
 * dark color-scheme query, Tailwind `dark:` classes or a dark theme attribute mean dark. Existing
 * pages without a viewport tag are made for computers. Undefined when there's no page code yet.
 */
export function detectTargets(dir: string): Targets | undefined {
  if (!existsSync(dir)) return undefined;
  const files = sources(dir);
  if (!files.some((f) => /\.(html?|jsx|tsx|vue|svelte|astro)$/i.test(f))) return undefined;
  let viewport = false;
  let media = false;
  let dark = false;
  for (const file of files) {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    if (/<meta[^>]+name=["']viewport["']/i.test(text) || /viewport\s*[:=]/.test(text))
      viewport = true;
    if (/@media[^{]*\((max|min)-width/i.test(text) || /\b(sm|md|lg):[a-z]/.test(text)) media = true;
    if (
      /prefers-color-scheme:\s*dark/i.test(text) ||
      /\bdark:[a-z]/.test(text) ||
      /data-theme=["']dark|\.dark\s*[{,]|class(Name)?=["'][^"']*\bdark\b/i.test(text)
    )
      dark = true;
  }
  const phones = viewport || media;
  const why = [
    viewport && 'a viewport tag',
    media && 'width media queries',
    dark && 'dark styles',
    !phones && 'no viewport tag',
  ].filter(Boolean) as string[];
  return {
    screens: phones ? ['computer', 'phone'] : ['computer'],
    themes: dark ? ['light', 'dark'] : ['light'],
    source: 'code',
    why: `from the code: ${why.join(', ').replace(/, ([^,]*)$/, ' and $1')}`,
  };
}

/** Files that change what a page looks like: markup, styles, components, templates, assets. */
const VISUAL =
  /\.(html?|css|scss|sass|less|styl|jsx|tsx|vue|svelte|astro|hbs|ejs|njk|pug|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf)$/i;
const VISUAL_DIRS =
  /(^|\/)(public|static|assets|templates|components|pages|views|layouts|styles)\//i;

/** Whether a change touched anything you'd see; a logic-only change takes no screenshots. */
export function changesWhatYouSee(files: string[]): boolean {
  return files.some((f) => {
    const path = f.replace(/\\/g, '/');
    if (VISUAL.test(path) || VISUAL_DIRS.test(path)) return true;
    // A plain .js/.ts file at the top of a static site is often the page's own script.
    return /\.(m?js|ts)$/i.test(extname(path)) && !path.includes('/') && !/test|spec/i.test(path);
  });
}
