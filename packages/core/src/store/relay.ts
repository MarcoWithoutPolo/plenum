import type { DatabaseSync } from 'node:sqlite';
import type { ProviderId, RelayMessage } from '@plenum/shared';

type Row = Record<string, unknown>;

/** A relay's thread (1.5): what you said, what each AI did, handovers, checker notes, tests. */
export class RelayStore {
  constructor(private readonly db: DatabaseSync) {}

  add(input: {
    projectId: string;
    kind: RelayMessage['kind'];
    text: string;
    provider?: ProviderId | null;
    model?: string | null;
    data?: unknown;
    checkpoint?: string | null;
  }): RelayMessage {
    const at = Date.now();
    const { lastInsertRowid } = this.db
      .prepare(
        `INSERT INTO relay_messages (project_id, kind, provider, model, text, data, checkpoint, at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.projectId,
        input.kind,
        input.provider ?? null,
        input.model ?? null,
        input.text,
        input.data === undefined || input.data === null ? null : JSON.stringify(input.data),
        input.checkpoint ?? null,
        at,
      );
    return this.get(Number(lastInsertRowid))!;
  }

  get(id: number): RelayMessage | undefined {
    const row = this.db.prepare('SELECT * FROM relay_messages WHERE id = ?').get(id) as
      Row | undefined;
    return row && toMessage(row);
  }

  list(projectId: string): RelayMessage[] {
    return (
      this.db
        .prepare('SELECT * FROM relay_messages WHERE project_id = ? ORDER BY id')
        .all(projectId) as Row[]
    ).map(toMessage);
  }

  update(
    id: number,
    patch: Partial<Pick<RelayMessage, 'text' | 'data' | 'checkpoint'>>,
  ): RelayMessage | undefined {
    const current = this.get(id);
    if (!current) return undefined;
    const next = { ...current, ...patch };
    this.db
      .prepare('UPDATE relay_messages SET text = ?, data = ?, checkpoint = ? WHERE id = ?')
      .run(
        next.text,
        next.data === undefined || next.data === null ? null : JSON.stringify(next.data),
        next.checkpoint,
        id,
      );
    return this.get(id);
  }

  /** Everything after `id` is undone by a rewind (kept, shown faded, never sent again). */
  rewindAfter(projectId: string, id: number): number {
    const { changes } = this.db
      .prepare(
        'UPDATE relay_messages SET rewound = 1 WHERE project_id = ? AND id > ? AND rewound = 0',
      )
      .run(projectId, id);
    return Number(changes);
  }
}

function toMessage(r: Row): RelayMessage {
  let data: unknown = null;
  if (typeof r.data === 'string' && r.data) {
    try {
      data = JSON.parse(r.data);
    } catch {
      data = null;
    }
  }
  return {
    id: r.id as number,
    projectId: r.project_id as string,
    kind: r.kind as RelayMessage['kind'],
    provider: (r.provider as ProviderId | null) ?? null,
    model: (r.model as string | null) ?? null,
    text: r.text as string,
    data,
    checkpoint: (r.checkpoint as string | null) ?? null,
    rewound: r.rewound === 1,
    at: r.at as number,
  };
}
