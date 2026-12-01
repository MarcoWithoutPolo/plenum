import { useCallback, useEffect, useState } from 'react';
import type { RelayMessage } from '@plenum/shared';
import { api } from './api';

/** A relay's thread (1.5), kept live: new entries and changed ones (notes sent) arrive as they happen. */
export function useRelayMessages(projectId: string): {
  messages: RelayMessage[] | null;
  reload: () => void;
} {
  const [messages, setMessages] = useState<RelayMessage[] | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    api()
      .relay.messages(projectId)
      .then((m) => live && setMessages(m))
      .catch(() => live && setMessages([]));
    const off = api().relay.onMessage((m) => {
      if (m.projectId !== projectId) return;
      setMessages((prev) => upsert(prev ?? [], m));
    });
    return () => {
      live = false;
      off();
    };
  }, [projectId, round]);
  const reload = useCallback(() => setRound((r) => r + 1), []);
  return { messages, reload };
}

function upsert(list: RelayMessage[], m: RelayMessage): RelayMessage[] {
  const at = list.findIndex((x) => x.id === m.id);
  if (at < 0) return [...list, m].sort((a, b) => a.id - b.id);
  const next = list.slice();
  next[at] = m;
  return next;
}
