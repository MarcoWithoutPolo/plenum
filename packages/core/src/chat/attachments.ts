import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import type { Attachment } from '@plenum/shared';

/**
 * Files and images attached to a chat or council message (1.3). Copied into Plenum's data folder
 * (never uploaded by Plenum): images go to an AI that can see through its CLI's own image option,
 * text files into the prompt. An AI that can't see is told an image was attached, never left to
 * guess.
 */

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const TEXT =
  /\.(txt|md|markdown|csv|tsv|json|jsonc|ya?ml|toml|xml|html?|css|scss|less|m?jsx?|cjs|tsx?|vue|svelte|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sh|bash|ps1|bat|sql|log|ini|cfg|conf|env|gitignore|dockerfile|tf|lua|r|dart|scala|ex|exs)$/i;

/** The most of one text file that goes into a prompt. */
export const MAX_TEXT_BYTES = 100_000;
/** The largest image Plenum keeps. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export function attachmentsDir(home: string): string {
  return join(home, 'attachments');
}

/** What kind a file is by its name; undefined for one Plenum can't pass on. */
export function attachmentKind(name: string): Attachment['kind'] | undefined {
  if (IMAGE.test(name)) return 'image';
  if (TEXT.test(name) || /^(readme|license|makefile|dockerfile)$/i.test(name)) return 'text';
  return undefined;
}

/** Keep a file for a message: checked, renamed safely, written under the data folder. */
export function saveAttachment(home: string, name: string, data: Uint8Array): Attachment {
  const clean =
    basename(name)
      .replace(/[^\w.\- ]+/g, '_')
      .slice(-120) || 'file';
  const kind = attachmentKind(clean);
  if (!kind) {
    throw new Error(
      `${clean} can't be attached: images (PNG, JPEG, GIF, WebP) and text files (code, Markdown, CSV, JSON, logs) can.`,
    );
  }
  if (kind === 'image' && data.byteLength > MAX_IMAGE_BYTES) {
    throw new Error(`${clean} is over 10 MB.`);
  }
  if (kind === 'text' && data.byteLength > MAX_TEXT_BYTES * 5) {
    throw new Error(`${clean} is too large to put in a prompt (over 500 KB).`);
  }
  const dir = join(attachmentsDir(home), new Date().toISOString().slice(0, 7));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${randomUUID().slice(0, 8)}-${clean}`);
  writeFileSync(path, data);
  return { name: clean, path, kind, size: data.byteLength };
}

/** Only files Plenum itself saved are passed on (a message can't name any file on the disk). */
export function isSavedAttachment(home: string, path: string): boolean {
  const rel = relative(attachmentsDir(home), resolve(path));
  return (
    Boolean(rel) && !rel.startsWith('..') && !rel.includes(`..${sep}`) && !/^[a-z]:/i.test(rel)
  );
}

/**
 * The prompt with its attachments: text files as fenced blocks after the message, images for an
 * AI that can see, and a plain note for one that can't.
 */
export function withAttachments(
  prompt: string,
  attachments: Attachment[] | undefined,
  vision: 'native' | 'files' | 'none' | undefined,
): { prompt: string; images: string[] } {
  if (!attachments?.length) return { prompt, images: [] };
  const parts: string[] = [];
  const images: string[] = [];
  for (const a of attachments) {
    if (a.kind === 'image') {
      if (vision && vision !== 'none') images.push(a.path);
      else
        parts.push(
          `(The user attached an image, ${a.name}. You can't see images: say so if it matters, and answer from the text.)`,
        );
      continue;
    }
    let text: string;
    try {
      text = readFileSync(a.path, 'utf8');
    } catch {
      parts.push(`(The attached file ${a.name} could no longer be read.)`);
      continue;
    }
    const cut = text.length > MAX_TEXT_BYTES;
    const fence = text.includes('```') ? '~~~~' : '```';
    const lang = extname(a.name).slice(1).toLowerCase();
    parts.push(
      `ATTACHED FILE: ${a.name}${cut ? ' (the first 100 KB)' : ''}\n${fence}${lang}\n${cut ? text.slice(0, MAX_TEXT_BYTES) : text}\n${fence}`,
    );
  }
  if (images.length) {
    parts.push(
      `The user attached ${images.length === 1 ? 'an image' : `${images.length} images`}: ${attachments
        .filter((a) => a.kind === 'image')
        .map((a) => a.name)
        .join(', ')}. Look at ${images.length === 1 ? 'it' : 'them'}.`,
    );
  }
  return { prompt: parts.length ? `${prompt}\n\n${parts.join('\n\n')}` : prompt, images };
}
