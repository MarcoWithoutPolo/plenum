import { z } from 'zod';
import { Usage } from './events.js';
import { ProviderId } from './providers.js';

export const ThreadMode = z.enum(['chat', 'council']);
export type ThreadMode = z.infer<typeof ThreadMode>;

export const Thread = z.object({
  id: z.string(),
  title: z.string(),
  mode: ThreadMode,
  /** The provider and model new messages go to unless the caller picks another. */
  provider: ProviderId,
  model: z.string().nullable(),
  /** Reasoning effort for new messages; null means the CLI's own setting. */
  effort: z.string().nullable(),
  createdAt: z.number(),
  updatedAt: z.number(),
});
export type Thread = z.infer<typeof Thread>;

export const MessageKind = z.enum(['message', 'council_answer', 'council_merged']);
export type MessageKind = z.infer<typeof MessageKind>;

/** How a council answer ended (v1.0 F4): a skip isn't a failure, and Stop keeps what came back. */
export const MessageOutcome = z.enum(['answered', 'failed', 'skipped', 'stopped']);
export type MessageOutcome = z.infer<typeof MessageOutcome>;

/** A file or image attached to a message (1.3), kept in Plenum's data folder. */
export const Attachment = z.object({
  name: z.string(),
  path: z.string(),
  kind: z.enum(['image', 'text']),
  size: z.number(),
});
export type Attachment = z.infer<typeof Attachment>;

/** One point of a merged council answer, and who agrees (1.3, the agreement meter). */
export const AgreementPoint = z.object({
  point: z.string(),
  agree: z.array(z.string()),
  disagree: z.array(z.string()),
});
export type AgreementPoint = z.infer<typeof AgreementPoint>;

export const Message = z.object({
  id: z.string(),
  threadId: z.string(),
  seq: z.number(),
  role: z.enum(['user', 'assistant']),
  kind: MessageKind,
  provider: ProviderId.nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  content: z.string(),
  ok: z.boolean(),
  error: z.string().nullable(),
  usage: Usage.nullable(),
  durationMs: z.number().nullable(),
  /** Links the answers and merged result of one council round. */
  groupId: z.string().nullable(),
  /** Council answers and merges: how it ended. Null for chat messages and older rows. */
  outcome: MessageOutcome.nullable().default(null),
  /** 1.3: files and images sent with it. */
  attachments: z.array(Attachment).default([]),
  /** 1.3: a merged council answer's main points, and who agrees with each. */
  points: z.array(AgreementPoint).nullable().default(null),
  createdAt: z.number(),
});
export type Message = z.infer<typeof Message>;

/** Who answers: a provider plus optional model and reasoning effort (the CLI's defaults when omitted). */
/** A model or effort id goes to a CLI as an argument: it may never look like an option (U26). */
export const CliValue = z
  .string()
  .max(200)
  .regex(/^[^-\s][^\s]*$/, 'A model or effort id can’t start with "-" or contain spaces');

export const Seat = z.object({
  provider: ProviderId,
  model: CliValue.optional(),
  effort: CliValue.optional(),
});
export type Seat = z.infer<typeof Seat>;

/** An id the window passes back (a thread, a request): letters, digits, `_` and `-` only. */
export const WireId = z.string().regex(/^[\w-]{1,100}$/, 'Invalid id');

/** What the window sends to start a chat reply (checked in the main process, U26). */
export const ChatSendInput = z.object({
  requestId: WireId,
  threadId: WireId,
  text: z.string().max(200_000),
  seat: Seat,
  /** 1.3: saved with attachments.save; the main process checks each is one it saved. */
  attachments: z.array(Attachment).max(8).default([]),
});

/** What the window sends to ask a council (checked in the main process, U26). */
export const CouncilAskInput = z.object({
  requestId: WireId,
  question: z.string().max(200_000),
  members: z.array(Seat).min(1).max(12),
  synthesizer: Seat,
  threadId: WireId.optional(),
  attachments: z.array(Attachment).max(8).default([]),
});
