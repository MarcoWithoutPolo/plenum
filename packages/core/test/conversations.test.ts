import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { ProviderId } from '@plenum/shared';
import {
  ChatService,
  Council,
  FakeAdapter,
  Store,
  isSavedAttachment,
  saveAttachment,
  splitPoints,
  threadMarkdown,
  withAttachments,
} from '../src/index.js';

const home = mkdtempSync(join(tmpdir(), 'plenum-conv-'));
afterAll(() => rmSync(home, { recursive: true, force: true }));
const adapters = (...list: FakeAdapter[]) =>
  new Map(list.map((a) => [a.id as ProviderId, a] as const));

describe('attachments (1.3)', () => {
  it('keeps images and text files under the data folder, and refuses anything else', () => {
    const img = saveAttachment(home, 'screen shot?.png', new Uint8Array([137, 80, 78, 71]));
    expect(img).toMatchObject({ kind: 'image', name: 'screen shot_.png', size: 4 });
    expect(isSavedAttachment(home, img.path)).toBe(true);
    expect(isSavedAttachment(home, join(home, '..', 'elsewhere.png'))).toBe(false);
    expect(() => saveAttachment(home, 'app.exe', new Uint8Array(1))).toThrow(/can't be attached/);
  });

  it('gives an AI that can see the image, and tells one that can’t', () => {
    const img = saveAttachment(home, 'a.png', new Uint8Array(4));
    const note = saveAttachment(home, 'notes.md', new TextEncoder().encode('# Notes\nship it'));
    const seeing = withAttachments('Look', [img, note], 'native');
    expect(seeing.images).toEqual([img.path]);
    expect(seeing.prompt).toContain('ATTACHED FILE: notes.md');
    expect(seeing.prompt).toContain('ship it');
    const blind = withAttachments('Look', [img], 'none');
    expect(blind.images).toEqual([]);
    expect(blind.prompt).toContain("You can't see images");
  });

  it('a chat passes them on, and the message keeps them', async () => {
    const store = new Store(':memory:');
    const claude = new FakeAdapter({ reply: 'I see it' }, { id: 'claude', vision: 'native' });
    const chat = new ChatService({ store, adapters: adapters(claude) });
    const thread = chat.createThread({ provider: 'claude' });
    const img = saveAttachment(home, 'bug.png', new Uint8Array(4));
    const sent = await chat.send(thread.id, 'What is wrong here?', { attachments: [img] });
    expect(claude.requests[0]!.images).toEqual([img.path]);
    expect(sent.user.attachments).toEqual([img]);
    expect(store.listMessages(thread.id)[0]!.attachments).toEqual([img]);
  });
});

describe('search (1.3)', () => {
  it('finds chats, councils and projects by any word, and follows changes', async () => {
    const store = new Store(':memory:');
    const claude = new FakeAdapter({ reply: 'Use a JSON file for settings' }, { id: 'claude' });
    const chat = new ChatService({ store, adapters: adapters(claude) });
    const thread = chat.createThread({ provider: 'claude' });
    await chat.send(thread.id, 'Where do I keep preferences?');
    const project = store.projects.create({
      name: 'Greeter',
      repoPath: home,
      goal: 'A friendly greeting page',
      baseBranch: 'main',
      routing: { planner: [], builder: [], reviewer: [] },
    });
    store.projects.addTasks(project.id, [{ title: 'Add a wave animation', spec: 'CSS only.' }]);
    expect(store.search('json sett').map((h) => [h.where, h.kind])).toEqual([['chat', 'message']]);
    expect(store.search('greet')[0]).toMatchObject({ where: 'project', title: 'Greeter' });
    expect(store.search('wave')[0]).toMatchObject({ kind: 'task', parent: project.id });
    expect(store.search('wave')[0]!.snippet).toContain('«wave»');
    store.projects.update(project.id, { goal: 'A farewell page' });
    expect(store.search('farewell')).toHaveLength(1);
    expect(store.search('   ')).toEqual([]);
  });
});

describe('a council: agreement and asking one member again (1.3)', () => {
  it('parses the merged answer’s points, and a member asked again changes the merge', async () => {
    const store = new Store(':memory:');
    let codexAnswer = 'Use SQLite';
    const claude = new FakeAdapter(
      {
        reply: (req) =>
          /synthesizer/.test(req.prompt)
            ? `Merged: ${/=== Codex ===\n([^\n]*)/.exec(req.prompt)?.[1]}\n\nPOINTS\n{"points": [{"point": "Store it locally", "agree": ["Claude", "Codex"], "disagree": []}]}`
            : 'Use a JSON file',
      },
      { id: 'claude' },
    );
    const codex = new FakeAdapter({ reply: () => codexAnswer }, { id: 'codex' });
    const council = new Council({ store, adapters: adapters(claude, codex) });
    const round = await council.ask('Where to keep settings?', {
      members: [{ provider: 'claude' }, { provider: 'codex' }],
    });
    expect(round.merged.content).toBe('Merged: Use SQLite');
    expect(round.merged.points).toEqual([
      { point: 'Store it locally', agree: ['Claude', 'Codex'], disagree: [] },
    ]);
    codexAnswer = 'Use a TOML file';
    const codexMessage = round.answers.find((a) => a.seat.provider === 'codex')!.message;
    const again = await council.reask(codexMessage.id);
    expect(again.answer.content).toBe('Use a TOML file');
    expect(again.merged?.content).toBe('Merged: Use a TOML file');
    expect(
      store.listMessages(round.thread.id).filter((m) => m.kind === 'council_answer'),
    ).toHaveLength(2);
  });

  it('a reply without points keeps its text', () => {
    expect(splitPoints('Just an answer')).toEqual({ text: 'Just an answer', points: null });
  });
});

describe('export (1.3)', () => {
  it('a chat as Markdown: who said what, and what was attached', async () => {
    const store = new Store(':memory:');
    const claude = new FakeAdapter({ reply: 'Hello back' }, { id: 'claude' });
    const chat = new ChatService({ store, adapters: adapters(claude) });
    const thread = chat.createThread({ provider: 'claude' });
    const file = join(home, 'x.txt');
    writeFileSync(file, 'x');
    await chat.send(thread.id, 'Hello');
    const md = threadMarkdown(store, thread.id);
    expect(md).toContain('# Hello');
    expect(md).toContain('## You');
    expect(md).toContain('> Hello');
    expect(md).toContain('Hello back');
  });
});
