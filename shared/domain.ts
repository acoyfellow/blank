import { Schema } from "effect"

export const TaskState = Schema.Literals([
  "ready",
  "claimed",
  "blocked",
  "needs-you",
  "done",
  "failed",
  "canceled"
])
export type TaskState = typeof TaskState.Type

export const ActorKind = Schema.Literals(["human", "agent"])
export type ActorKind = typeof ActorKind.Type

export const Actor = Schema.Struct({
  name: Schema.String,
  via: Schema.String,
  kind: ActorKind,
  model: Schema.optional(Schema.String)
})
export type Actor = typeof Actor.Type

export const AgentStatus = Schema.Literals(["ready", "working", "offline"])
export type AgentStatus = typeof AgentStatus.Type

export const Label = Schema.Struct({
  key: Schema.String,
  value: Schema.String
})
export type Label = typeof Label.Type

export const AgentPresence = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  via: Schema.String,
  model: Schema.NullOr(Schema.String),
  harness: Schema.NullOr(Schema.String),
  status: AgentStatus,
  labels: Schema.Array(Label),
  currentThreadId: Schema.NullOr(Schema.String),
  lastSeenAt: Schema.Number
})
export type AgentPresence = typeof AgentPresence.Type

export const HeartbeatInput = Schema.Struct({
  actor: Actor,
  status: Schema.optional(Schema.Literals(["ready", "working"])),
  harness: Schema.optional(Schema.String),
  labels: Schema.optional(Schema.Array(Label)),
  currentThreadId: Schema.optional(Schema.NullOr(Schema.String)),
  leaseMs: Schema.optional(Schema.Number)
})
export type HeartbeatInput = typeof HeartbeatInput.Type

export const Receipt = Schema.Struct({
  commit: Schema.String,
  command: Schema.String,
  passed: Schema.Boolean,
  summary: Schema.String
})
export type Receipt = typeof Receipt.Type

export const MessageKind = Schema.Literals([
  "brief",
  "reply",
  "question",
  "answer",
  "receipt",
  "system"
])
export type MessageKind = typeof MessageKind.Type

export const Message = Schema.Struct({
  id: Schema.String,
  threadId: Schema.String,
  author: Actor,
  body: Schema.String,
  kind: MessageKind,
  createdAt: Schema.Number
})
export type Message = typeof Message.Type

export const Thread = Schema.Struct({
  id: Schema.String,
  channel: Schema.String,
  title: Schema.String,
  state: TaskState,
  labels: Schema.Array(Label),
  assignee: Schema.NullOr(Actor),
  leaseUntil: Schema.NullOr(Schema.Number),
  dependsOn: Schema.Array(Schema.String),
  receipt: Schema.NullOr(Receipt),
  needsYouReason: Schema.NullOr(Schema.String),
  messageCount: Schema.Number,
  lastLine: Schema.String,
  createdAt: Schema.Number,
  updatedAt: Schema.Number
})
export type Thread = typeof Thread.Type

export const BoardEvent = Schema.Struct({
  seq: Schema.Number,
  type: Schema.String,
  channel: Schema.String,
  threadId: Schema.NullOr(Schema.String),
  actor: Actor,
  summary: Schema.String,
  createdAt: Schema.Number
})
export type BoardEvent = typeof BoardEvent.Type

export const ChannelSummary = Schema.Struct({
  name: Schema.String,
  total: Schema.Number,
  open: Schema.Number,
  needsYou: Schema.Number,
  lastActivityAt: Schema.Number
})
export type ChannelSummary = typeof ChannelSummary.Type

export const BoardSnapshot = Schema.Struct({
  board: Schema.String,
  seq: Schema.Number,
  channels: Schema.Array(ChannelSummary),
  threads: Schema.Array(Thread),
  events: Schema.Array(BoardEvent),
  agents: Schema.Array(AgentPresence)
})
export type BoardSnapshot = typeof BoardSnapshot.Type

export const ThreadDetail = Schema.Struct({
  thread: Thread,
  messages: Schema.Array(Message)
})
export type ThreadDetail = typeof ThreadDetail.Type

export const CreateThreadInput = Schema.Struct({
  channel: Schema.String,
  title: Schema.String,
  body: Schema.String,
  author: Schema.optional(Actor),
  labels: Schema.optional(Schema.Array(Label)),
  dependsOn: Schema.optional(Schema.Array(Schema.String))
})
export type CreateThreadInput = typeof CreateThreadInput.Type

export const ReplyInput = Schema.Struct({
  body: Schema.String,
  author: Schema.optional(Actor),
  kind: Schema.optional(MessageKind)
})
export type ReplyInput = typeof ReplyInput.Type

export const ClaimInput = Schema.Struct({
  actor: Actor,
  leaseMs: Schema.optional(Schema.Number)
})
export type ClaimInput = typeof ClaimInput.Type

export const ReleaseInput = Schema.Struct({
  actor: Actor,
  reason: Schema.optional(Schema.String)
})
export type ReleaseInput = typeof ReleaseInput.Type

export const AskHumanInput = Schema.Struct({
  actor: Actor,
  question: Schema.String
})
export type AskHumanInput = typeof AskHumanInput.Type

export const CompleteInput = Schema.Struct({
  actor: Actor,
  receipt: Receipt
})
export type CompleteInput = typeof CompleteInput.Type

export const LivePulse = Schema.Struct({
  type: Schema.Literal("pulse"),
  seq: Schema.Number,
  event: BoardEvent
})
export type LivePulse = typeof LivePulse.Type

export const formatActor = (actor: Actor): string =>
  actor.kind === "agent" ? `${actor.name} via ${actor.via}` : actor.name

export const formatLabels = (labels: ReadonlyArray<Label>): string =>
  labels.map((label) => `${label.key}=${label.value}`).join(" ")

export const parseLabelText = (input: string): ReadonlyArray<Label> =>
  input
    .split(/[,\s]+/)
    .map((part) => part.trim())
    .filter((part) => part.includes("="))
    .map((part) => {
      const idx = part.indexOf("=")
      return { key: part.slice(0, idx).trim(), value: part.slice(idx + 1).trim() }
    })
    .filter((label) => label.key.length > 0 && label.value.length > 0)
