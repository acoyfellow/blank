import { Component, Head } from "@effect/ui"
import { Button, Select } from "@effect/ui-kit"
import { Html } from "@effect/ui/html"
import { Layer, Schema } from "effect"
import {
  AgentPresence,
  BoardEvent,
  BoardSnapshot,
  Message,
  TaskState,
  Thread,
  ThreadDetail,
  formatActor
} from "../../shared/domain"
import {
  BoardMessage,
  ClaimAsHuman,
  ConnectionStatus,
  CopyText,
  CreateTask,
  LoadSnapshot,
  LoadThread,
  ResetDemo,
  RunSwarm,
  SendReply,
  StateFilter,
  boardStreamSubscription,
  clockTickSubscription,
  currentBoardUrl,
  currentHeartbeatUrl,
  currentMcpUrl,
  loadDraft,
  saveDraft,
  scrollStateSubscription,
  triggerRetryStream
} from "./commands"
import {
  IconArrowDown,
  IconArrowLeft,
  IconBell,
  IconBook,
  IconCheck,
  IconCheckCircle,
  IconChevronDown,
  IconCommit,
  IconCopy,
  IconCpu,
  IconHand,
  IconLock,
  IconLog,
  IconPlay,
  IconPlus,
  IconReset,
  IconSend,
  IconTerminal,
  IconX,
  StateIcon
} from "./icons"

const ALL_CHANNELS_VALUE = "__all__"

const isDemoMode = (): boolean =>
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("demo") === "1"

const isTouchKeyboard = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(pointer: coarse)").matches

export const BoardModel = Schema.Struct({
  snapshot: Schema.NullOr(BoardSnapshot),
  selectedChannel: Schema.NullOr(Schema.String),
  channelMenuOpen: Schema.Boolean,
  filter: StateFilter,
  selectedThreadId: Schema.NullOr(Schema.String),
  mobileDetailOpen: Schema.Boolean,
  logDrawerOpen: Schema.Boolean,
  agentsDrawerOpen: Schema.Boolean,
  detail: Schema.NullOr(ThreadDetail),
  replyDraft: Schema.String,
  atBottom: Schema.Boolean,
  unreadCount: Schema.Number,
  pinRequest: Schema.Number,
  copiedId: Schema.NullOr(Schema.String),
  now: Schema.Number,
  newTaskOpen: Schema.Boolean,
  newChannel: Schema.String,
  newTitle: Schema.String,
  newBody: Schema.String,
  newLabels: Schema.String,
  newDependsOn: Schema.String,
  swarmRunning: Schema.Boolean,
  connectionStatus: ConnectionStatus,
  error: Schema.NullOr(Schema.String)
})
export type BoardModel = typeof BoardModel.Type

const INITIAL_MODEL: BoardModel = {
  snapshot: null,
  selectedChannel: null,
  channelMenuOpen: false,
  filter: "open",
  selectedThreadId: null,
  mobileDetailOpen: false,
  logDrawerOpen: false,
  agentsDrawerOpen: false,
  detail: null,
  replyDraft: "",
  atBottom: true,
  unreadCount: 0,
  pinRequest: 0,
  copiedId: null,
  now: Date.now(),
  newTaskOpen: false,
  newChannel: "sprint/api",
  newTitle: "",
  newBody: "",
  newLabels: "role=build",
  newDependsOn: "",
  swarmRunning: false,
  connectionStatus: "connected",
  error: null
}

const STATE_LABEL: Record<TaskState, string> = {
  "needs-you": "Needs you",
  claimed: "Working",
  ready: "Ready",
  blocked: "Blocked",
  done: "Done",
  failed: "Failed",
  canceled: "Canceled"
}

const STATE_TEXT: Record<TaskState, string> = {
  "needs-you": "text-amber-700 font-medium",
  claimed: "text-indigo-600",
  ready: "text-zinc-500",
  blocked: "text-zinc-400",
  done: "text-emerald-700",
  failed: "text-rose-600",
  canceled: "text-zinc-400"
}

const ICON_BTN =
  "w-8 h-8 inline-flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition shrink-0"

const INPUT_CLS =
  "w-full h-9 px-3 rounded-lg border border-zinc-200 bg-white text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 focus:border-zinc-300 transition"

const TEXTAREA_CLS =
  "w-full px-3 py-2 rounded-lg border border-zinc-200 bg-white text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15 focus:border-zinc-300 transition resize-none"

const formatAge = (ms: number, now = Date.now()): string => {
  const sec = Math.max(0, Math.floor((now - ms) / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min}m`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr}h`
  return `${Math.floor(hr / 24)}d`
}

const formatElapsed = (startMs: number, now: number): string => {
  const sec = Math.max(0, Math.floor((now - startMs) / 1000))
  if (sec < 60) return `${sec}s`
  const min = Math.floor(sec / 60)
  const rem = sec % 60
  return `${min}m ${String(rem).padStart(2, "0")}s`
}

const matchesFilter = (thread: Thread, filter: StateFilter): boolean => {
  switch (filter) {
    case "open":
      return thread.state !== "done" && thread.state !== "canceled"
    case "needs-you":
      return thread.state === "needs-you"
    case "done":
      return thread.state === "done"
  }
}

const visibleThreads = (model: BoardModel): ReadonlyArray<Thread> => {
  const all = model.snapshot?.threads ?? []
  const priority = (state: TaskState): number => {
    switch (state) {
      case "needs-you":
        return 0
      case "claimed":
        return 1
      case "ready":
        return 2
      case "blocked":
        return 3
      case "done":
        return 4
      case "failed":
        return 5
      case "canceled":
        return 6
    }
  }
  return all
    .filter((thread) => {
      if (model.selectedChannel !== null && thread.channel !== model.selectedChannel) {
        return false
      }
      return matchesFilter(thread, model.filter)
    })
    .sort((a, b) => priority(a.state) - priority(b.state) || b.updatedAt - a.updatedAt)
}

const pickInitialThreadId = (
  snapshot: BoardSnapshot,
  current: string | null
): string | null => {
  if (current && snapshot.threads.some((t) => t.id === current)) {
    return current
  }
  const waiting = snapshot.threads.find((t) => t.state === "needs-you")
  return waiting?.id ?? snapshot.threads[0]?.id ?? null
}

const BoardDef = Html.component({
  name: "BoardApp",
  model: BoardModel,
  message: BoardMessage
})

const ChannelSelect = BoardDef.fragment((h, model: BoardModel) => {
  const channels = model.snapshot?.channels ?? []
  if (channels.length === 0) return null

  const totalOpen = (model.snapshot?.threads ?? []).filter(
    (t) => t.state !== "done" && t.state !== "canceled"
  ).length

  const items = [
    { value: ALL_CHANNELS_VALUE, label: "All channels" },
    ...channels.map((ch) => ({ value: ch.name, label: ch.name }))
  ]

  const metaByName = new Map(channels.map((ch) => [ch.name, ch]))
  const currentValue = model.selectedChannel ?? ALL_CHANNELS_VALUE

  return Select(h, {
    key: "channel-select",
    props: {
      open: model.channelMenuOpen,
      value: currentValue,
      items,
      alignItemWithTrigger: false,
      sideOffset: 6,
      align: "start"
    },
    onEmit: {
      RequestedOpen: () => BoardMessage.RequestedOpenChannelMenu(),
      RequestedClose: () => BoardMessage.RequestedCloseChannelMenu(),
      Picked: ({ value }) =>
        BoardMessage.SelectedChannel({
          channel:
            value === ALL_CHANNELS_VALUE || value === ""
              ? null
              : String(value)
        }),
      Settled: () => undefined
    },
    view: (select) =>
      h.div.class("relative").children(
        select
          .trigger(h.button)
          .attr("aria-label", "Filter by channel")
          .class(
            "h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-zinc-200/90 bg-white hover:bg-zinc-50 data-popup-open:bg-zinc-100 data-popup-open:border-zinc-300 text-xs font-medium text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition max-w-[180px]"
          )
          .children(
            select.value(h.span).class("truncate"),
            select
              .icon(h.span)
              .class(
                "text-zinc-400 transition-transform duration-150 data-popup-open:rotate-180 shrink-0"
              )
              .children(IconChevronDown(h, "w-3.5 h-3.5"))
          ),
        select
          .positioner(h.div)
          .class("p-0 m-0 border-0 bg-transparent overflow-visible z-50")
          .children(
            select
              .popup(h.div)
              .class(
                "min-w-[220px] max-w-[280px] p-1.5 rounded-xl bg-white shadow-lg ring-1 ring-zinc-950/10 flex flex-col gap-0.5 focus:outline-none blank-pop-enter"
              )
              .children(
                items.map(({ value, label }) => {
                  const ch = metaByName.get(value)
                  const count = value === ALL_CHANNELS_VALUE ? totalOpen : ch?.open ?? 0
                  const hasWaiting = (ch?.needsYou ?? 0) > 0
                  return select
                    .item({ element: h.div, value })
                    .class(
                      "px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2.5 cursor-pointer select-none text-zinc-700 focus:outline-none data-highlighted:bg-zinc-100 data-highlighted:text-zinc-950 data-selected:font-medium data-selected:text-zinc-950 transition"
                    )
                    .children(
                      h.div.class("flex items-center gap-2 min-w-0").children(
                        h.span.class("w-3.5 h-3.5 inline-flex items-center justify-center shrink-0 text-zinc-900").children(
                          select.itemIndicator({ element: h.span, value })?.children(
                            IconCheck(h, "w-3.5 h-3.5")
                          )
                        ),
                        select.itemText(h.div).class("truncate").children(label)
                      ),
                      h.div.class("flex items-center gap-1.5 shrink-0").children(
                        hasWaiting &&
                          h.span.class("w-1.5 h-1.5 rounded-full bg-amber-500"),
                        h.span.class("text-[11px] font-mono text-zinc-400 tabular-nums").children(
                          String(count)
                        )
                      )
                    )
                })
              )
          )
      )
  })
})

const ThreadRow = BoardDef.fragment(
  (h, item: { readonly thread: Thread; readonly selected: boolean }) => {
    const { thread, selected } = item
    return h.button
      .key(thread.id)
      .attr("data-flip-id", thread.id)
      .attr("data-state", thread.state)
      .on("click", BoardMessage.SelectedThread({ threadId: thread.id }))
      .class(
        "w-full text-left px-5 py-3.5 border-b border-zinc-100 focus-visible:outline-none focus-visible:bg-zinc-100 transition-colors duration-200 flex items-start gap-3 blank-row-enter",
        selected
          ? "bg-zinc-100/80"
          : thread.state === "needs-you"
          ? "bg-amber-50/60 hover:bg-amber-50"
          : "bg-white hover:bg-zinc-50/80"
      )
      .children(
        h.span.class("mt-0.5 shrink-0").children(
          StateIcon(h, thread.state, "w-4 h-4")
        ),
        h.div.class("min-w-0 flex-1 flex flex-col gap-1").children(
          h.div.class("flex items-baseline justify-between gap-3").children(
            h.span.class(
              "text-sm leading-snug truncate",
              thread.state === "done"
                ? "text-zinc-500 font-normal"
                : "text-zinc-950 font-medium"
            ).children(thread.title),
            h.span.class("text-[11px] text-zinc-400 shrink-0 tabular-nums").children(
              formatAge(thread.updatedAt)
            )
          ),
          h.div.class("flex items-center gap-1.5 text-xs text-zinc-400").children(
            h.span.class("truncate").children(thread.channel),
            h.span.class("text-zinc-300").children("·"),
            thread.state === "done" && thread.receipt
              ? h.span.class("inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700").children(
                  IconCommit(h, "w-3 h-3"),
                  thread.receipt.commit
                )
              : h.span.class("inline-flex items-center gap-1.5 truncate", STATE_TEXT[thread.state]).children(
                  thread.state === "claimed" &&
                    h.span
                      .attr("aria-label", "In progress")
                      .class("w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse shrink-0"),
                  thread.assignee ? thread.assignee.name : STATE_LABEL[thread.state]
                )
          )
        )
      )
  }
)

const MessageRow = BoardDef.fragment(
  (h, item: { readonly message: Message; readonly copied: boolean; readonly now: number }) => {
    const { message, copied, now } = item
    if (message.kind === "system") {
      return h.div
        .key(message.id)
        .attr("data-entry", message.id)
        .class("flex items-center gap-2 py-1 text-xs text-zinc-400 blank-msg-enter")
        .children(
          h.span.class("w-1.5 h-1.5 rounded-full bg-zinc-300 shrink-0"),
          h.span.children(`${message.author.name} · ${message.body}`),
          h.span.class("ml-auto shrink-0 tabular-nums").children(
            formatAge(message.createdAt, now)
          )
        )
    }

    const surface =
      message.kind === "question"
        ? "bg-amber-50 border border-amber-200/90 rounded-xl p-4"
        : message.kind === "answer"
        ? "bg-zinc-900 text-white rounded-xl p-4"
        : message.kind === "receipt"
        ? "bg-emerald-50/70 border border-emerald-200/90 rounded-xl p-4"
        : "py-1.5"

    const isDark = message.kind === "answer"

    return h.article
      .key(message.id)
      .attr("data-entry", message.id)
      .class("group flex flex-col gap-1.5 blank-msg-enter", surface)
      .children(
        h.div.class("flex items-center justify-between gap-2 text-xs").children(
          h.span.class(
            "font-medium inline-flex items-center gap-1.5",
            isDark
              ? "text-zinc-200"
              : message.kind === "question"
              ? "text-amber-900"
              : message.author.kind === "human"
              ? "text-zinc-900"
              : "text-zinc-600"
          ).children(
            message.kind === "question" && IconBell(h, "w-3.5 h-3.5 text-amber-600"),
            message.kind === "receipt" && IconCheck(h, "w-3.5 h-3.5 text-emerald-600"),
            formatActor(message.author),
            message.author.model &&
              h.span.class(
                "font-mono text-[11px] font-normal px-1.5 py-0.5 rounded-md",
                isDark
                  ? "bg-white/10 text-zinc-300"
                  : "bg-zinc-100 text-zinc-500"
              ).children(message.author.model)
          ),
          h.div.class("flex items-center gap-1.5 shrink-0").children(
            h.button
              .attr("type", "button")
              .attr("aria-label", copied ? "Copied message" : "Copy message")
              .attr("title", copied ? "Copied" : "Copy")
              .on(
                "click",
                BoardMessage.ClickedCopyMessage({
                  id: message.id,
                  text: message.body
                })
              )
              .class(
                "w-6 h-6 inline-flex items-center justify-center rounded-md opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition",
                isDark
                  ? "text-zinc-400 hover:text-white hover:bg-white/10"
                  : "text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100",
                copied && "opacity-100 text-emerald-600"
              )
              .children(
                copied ? IconCheck(h, "w-3.5 h-3.5") : IconCopy(h, "w-3.5 h-3.5")
              ),
            h.span.class("tabular-nums text-zinc-400").children(
              formatAge(message.createdAt, now)
            )
          )
        ),
        h.div.class(
          "text-sm whitespace-pre-wrap leading-relaxed",
          isDark ? "text-white" : "text-zinc-800"
        ).children(message.body)
      )
  }
)

const ThreadPane = BoardDef.fragment((h, model: BoardModel) => {
  const detail = model.detail
  if (!detail) {
    const doneCount = (model.snapshot?.threads ?? []).filter(
      (t) => t.state === "done"
    ).length
    const onlineAgents = (model.snapshot?.agents ?? []).filter(
      (a) => a.status !== "offline"
    )
    return h.div.class(
      "hidden lg:flex flex-1 flex-col items-center justify-center gap-3 bg-white text-sm text-zinc-400 p-8"
    ).children(
      doneCount > 0 && IconCheckCircle(h, "w-5 h-5 text-emerald-500"),
      h.span.children(
        doneCount > 0
          ? `All clear · ${doneCount} completed`
          : onlineAgents.length > 0
          ? `${onlineAgents.length} ${onlineAgents.length === 1 ? "agent" : "agents"} ready and waiting`
          : "Waiting for agents..."
      ),
      doneCount === 0 &&
        (onlineAgents.length > 0
          ? Button(h, { onPress: BoardMessage.ClickedOpenNewTask() })
              .class(
                "h-8 px-3 inline-flex items-center gap-1.5 rounded-lg bg-zinc-950 text-white text-xs font-medium hover:bg-zinc-800 transition"
              )
              .children(IconPlus(h, "w-3.5 h-3.5"), "Post a task")
          : Button(h, { onPress: BoardMessage.ToggledAgentsDrawer() })
              .class(
                "h-8 px-3 inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white text-zinc-700 text-xs font-medium hover:bg-zinc-50 hover:text-zinc-950 transition"
              )
              .children(IconCpu(h, "w-3.5 h-3.5"), "Connect agents"))
    )
  }

  const { thread, messages } = detail
  const isWaiting = thread.state === "needs-you"
  const isWorking = thread.state === "claimed"
  const hasDraft = model.replyDraft.trim().length > 0
  const workingSince =
    [...messages]
      .reverse()
      .find((m) => m.kind === "system" || m.kind === "answer")?.createdAt ??
    thread.updatedAt

  return h.section.class(
    "flex-1 flex flex-col min-h-0 bg-white",
    model.mobileDetailOpen ? "flex" : "hidden lg:flex"
  ).children(
    h.div
      .key(thread.id)
      .class("flex-1 flex flex-col min-h-0 blank-pane-enter")
      .children(
        h.header.class("px-5 sm:px-8 py-5 border-b border-zinc-100 shrink-0").children(
          h.div.class("max-w-2xl mx-auto flex flex-col gap-2.5").children(
            h.div.class("flex items-center justify-between gap-3").children(
              h.div.class("flex items-center gap-2 text-xs text-zinc-500 min-w-0").children(
                h.button
                  .on("click", BoardMessage.ClosedThreadView())
                  .attr("aria-label", "Back to list")
                  .attr("title", "Back")
                  .class("lg:hidden -ml-2", ICON_BTN)
                  .children(IconArrowLeft(h, "w-4 h-4")),
                StateIcon(h, thread.state, "w-4 h-4 shrink-0"),
                h.span.class("shrink-0", STATE_TEXT[thread.state]).children(
                  STATE_LABEL[thread.state]
                ),
                h.span.class("text-zinc-300").children("·"),
                h.button
                  .on("click", BoardMessage.SelectedChannel({ channel: thread.channel }))
                  .attr("title", `Filter by ${thread.channel}`)
                  .class("truncate hover:text-zinc-900 hover:underline transition")
                  .children(thread.channel)
              ),
              thread.state === "ready" &&
                Button(h, {
                  onPress: BoardMessage.ClickedClaimAsHuman({ threadId: thread.id })
                })
                  .attr("aria-label", "Claim task")
                  .attr("title", "Claim")
                  .class(
                    "h-8 px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-zinc-200 text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition shrink-0"
                  )
                  .children(IconHand(h, "w-3.5 h-3.5"), "Claim")
            ),
            h.h1.class("text-lg sm:text-xl font-semibold text-zinc-950 tracking-tight leading-snug").children(
              thread.title
            ),
            (thread.assignee !== null || thread.labels.length > 0 || thread.dependsOn.length > 0) &&
              h.div.class("flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400").children(
                thread.assignee &&
                  h.span.class("inline-flex items-center gap-1.5").children(
                    formatActor(thread.assignee),
                    thread.assignee.model &&
                      h.span.class(
                        "font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-zinc-100 text-zinc-500"
                      ).children(thread.assignee.model)
                  ),
                ...thread.labels.map((label) =>
                  h.span
                    .key(`${label.key}=${label.value}`)
                    .class("font-mono text-[11px]")
                    .children(`${label.key}=${label.value}`)
                ),
                thread.dependsOn.length > 0 &&
                  h.span.class("inline-flex items-center gap-1 font-mono text-[11px]").children(
                    IconLock(h, "w-3 h-3"),
                    thread.dependsOn.join(", ")
                  )
              ),
            thread.receipt &&
              h.div.class(
                "mt-1 rounded-xl border border-emerald-200/90 bg-emerald-50/70 p-4 flex flex-col gap-1.5 blank-msg-enter"
              ).children(
                h.div.class("flex flex-wrap items-center justify-between gap-2 text-xs").children(
                  h.span.class("inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-900").children(
                    IconCommit(h, "w-3.5 h-3.5 text-emerald-600"),
                    thread.receipt.commit
                  ),
                  h.span.class("inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-700").children(
                    IconTerminal(h, "w-3 h-3"),
                    thread.receipt.command
                  )
                ),
                h.div.class("text-xs text-emerald-950 leading-relaxed").children(
                  thread.receipt.summary
                )
              )
          )
        ),

        h.div
          .attr("data-transcript", thread.id)
          .attr("data-pin-request", String(model.pinRequest))
          .attr("role", "log")
          .attr("aria-live", "polite")
          .attr("aria-label", `Messages for ${thread.title}`)
          .class("blank-transcript flex-1 overflow-y-auto px-5 sm:px-8 py-6")
          .children(
            h.div.class("max-w-2xl mx-auto flex flex-col gap-4").children(
              ...messages.map((message) =>
                MessageRow(h, {
                  message,
                  copied: model.copiedId === message.id,
                  now: model.now
                })
              ),
              isWorking &&
                h.div
                  .key("working-indicator")
                  .attr("data-entry", "working-indicator")
                  .attr("aria-live", "polite")
                  .class(
                    "flex items-center gap-2.5 py-2 text-xs text-zinc-500 blank-msg-enter"
                  )
                  .children(
                    h.span
                      .attr("aria-hidden", "true")
                      .class("thinking-dots")
                      .children(h.span, h.span, h.span),
                    h.span.class("font-medium text-zinc-600").children(
                      `${thread.assignee ? thread.assignee.name : "Agent"} is working`
                    ),
                    h.span.class("font-mono text-[11px] text-zinc-400 tabular-nums").children(
                      formatElapsed(workingSince, model.now)
                    )
                  )
            )
          )
      ),

    h.div.class("relative px-5 sm:px-8 py-4 border-t border-zinc-100 bg-white shrink-0").children(
      !model.atBottom &&
        h.button
          .attr("type", "button")
          .attr("id", "jump-to-latest")
          .attr(
            "aria-label",
            model.unreadCount > 0
              ? `Scroll to latest, ${model.unreadCount} unread`
              : "Scroll to latest"
          )
          .on("click", BoardMessage.ClickedJumpToLatest())
          .class(
            "absolute -top-11 left-1/2 -translate-x-1/2 h-8 px-3 inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white text-xs font-medium text-zinc-700 shadow-sm hover:border-zinc-300 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition blank-pop-enter"
          )
          .children(
            IconArrowDown(h, "w-3.5 h-3.5"),
            "Scroll to latest",
            model.unreadCount > 0 &&
              h.span.class(
                "px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-950 text-white tabular-nums leading-none"
              ).children(String(model.unreadCount))
          ),
      h.form.on("submit", BoardMessage.SubmittedReply()).class("max-w-2xl mx-auto flex flex-col gap-1.5").children(
        h.div.class("flex items-end gap-2.5").children(
          h.textarea
            .attr("rows", "1")
            .attr("data-composer", "true")
            .attr("aria-label", `Reply to ${thread.title}`)
            .attr(
              "placeholder",
              isWaiting ? "Answer to unblock..." : "Reply..."
            )
            .value(model.replyDraft)
            .on("input", ({ value }) => BoardMessage.UpdatedReplyDraft({ value }))
            .on("keydown", ({ key, shift, composing }) =>
              key === "Enter" && !shift && !composing && !isTouchKeyboard()
                ? BoardMessage.SubmittedReply()
                : undefined
            )
            .class(
              "flex-1 min-h-[42px] max-h-[160px] text-sm px-3.5 py-2.5 rounded-xl border resize-none placeholder:text-zinc-400 focus:outline-none focus:ring-2 transition leading-relaxed",
              isWaiting
                ? "border-amber-300 bg-amber-50/40 focus:bg-white focus:ring-amber-300/60"
                : "border-zinc-200 bg-zinc-50/50 focus:bg-white focus:ring-zinc-900/10 focus:border-zinc-300"
            ),
          h.button
            .attr("type", "submit")
            .attr("disabled", !hasDraft ? "true" : undefined)
            .attr(
              "aria-label",
              !hasDraft
                ? "Message requires text"
                : isWaiting
                ? "Answer and unblock"
                : "Send reply"
            )
            .attr(
              "title",
              !hasDraft
                ? "Message requires text"
                : isWaiting
                ? "Unblock (Enter)"
                : "Send (Enter)"
            )
            .class(
              "h-10 px-3.5 inline-flex items-center justify-center gap-1.5 text-xs font-semibold rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 transition shrink-0 disabled:opacity-35 disabled:cursor-not-allowed",
              isWaiting
                ? "bg-amber-600 text-white hover:bg-amber-700 focus-visible:ring-amber-500"
                : "bg-zinc-950 text-white hover:bg-zinc-800 focus-visible:ring-zinc-900"
            )
            .children(
              isWaiting ? IconCheck(h, "w-4 h-4") : IconSend(h, "w-4 h-4"),
              isWaiting && h.span.class("hidden sm:inline").children("Unblock")
            )
        ),
        model.connectionStatus !== "connected" &&
          h.div.class("flex items-center justify-end text-[11px] px-1").children(
            h.span.class(
              model.connectionStatus === "offline" ? "text-rose-600" : "text-amber-600"
            ).children(
              model.connectionStatus === "offline"
                ? "Offline — drafts stay saved locally"
                : "Reconnecting..."
            )
          )
      )
    )
  )
})

const ConnectSnippet = BoardDef.fragment(
  (
    h,
    item: {
      readonly id: string
      readonly title: string
      readonly subtitle: string
      readonly code: string
      readonly copied: boolean
    }
  ) =>
    h.div.key(item.id).class("rounded-xl border border-zinc-200/80 bg-zinc-50/50 p-3.5 flex flex-col gap-2").children(
      h.div.class("flex items-center justify-between gap-2").children(
        h.div.class("min-w-0").children(
          h.div.class("text-xs font-semibold text-zinc-900").children(item.title),
          h.div.class("text-[11px] text-zinc-500").children(item.subtitle)
        ),
        h.button
          .attr("type", "button")
          .attr("aria-label", item.copied ? `Copied ${item.title}` : `Copy ${item.title}`)
          .on(
            "click",
            BoardMessage.ClickedCopyMessage({ id: item.id, text: item.code })
          )
          .class(
            "h-7 px-2 inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white text-[11px] font-medium text-zinc-600 hover:text-zinc-950 hover:border-zinc-300 transition shrink-0",
            item.copied && "text-emerald-700 border-emerald-200 bg-emerald-50"
          )
          .children(
            item.copied ? IconCheck(h, "w-3 h-3") : IconCopy(h, "w-3 h-3"),
            item.copied ? "Copied" : "Copy"
          )
      ),
      h.pre.class(
        "text-[11px] font-mono text-zinc-700 bg-white border border-zinc-200/70 rounded-lg p-2.5 overflow-x-auto leading-relaxed m-0"
      ).children(item.code)
    )
)

const AgentsDrawer = BoardDef.fragment((h, model: BoardModel) => {
  if (!model.agentsDrawerOpen) return null
  const agents = model.snapshot?.agents ?? []
  const online = agents.filter((a) => a.status !== "offline")
  const boardUrl = currentBoardUrl()
  const mcpUrl = currentMcpUrl()
  const heartbeatUrl = currentHeartbeatUrl()

  const mcpSnippet = JSON.stringify(
    { mcpServers: { blank: { url: mcpUrl } } },
    null,
    2
  )
  const restSnippet = `curl -s -X POST ${heartbeatUrl} \\\n  -H "content-type: application/json" \\\n  -d '{"actor":{"name":"worker-1","via":"operator","kind":"agent","model":"claude-sonnet-4"},"status":"ready","harness":"http","labels":[{"key":"role","value":"build"}]}'`
  const piSnippet = `pi install git:github.com/acoyfellow/blank\n/blank url ${boardUrl}\n/blank connect`

  return h.div.class(
    "fixed inset-0 z-40 bg-zinc-950/25 flex justify-end blank-fade-enter"
  ).children(
    h.aside.class(
      "w-full max-w-md bg-white h-full shadow-2xl border-l border-zinc-200 flex flex-col blank-drawer-enter"
    ).children(
      h.div.class("px-5 h-14 border-b border-zinc-100 flex items-center justify-between shrink-0").children(
        h.div.class("flex items-center gap-2").children(
          IconCpu(h, "w-4 h-4 text-zinc-500"),
          h.span.class("text-sm font-semibold text-zinc-950").children("Agents"),
          h.span.class("text-xs font-mono text-zinc-400 tabular-nums").children(
            `${online.length} online`
          )
        ),
        Button(h, { onPress: BoardMessage.ToggledAgentsDrawer() })
          .attr("aria-label", "Close agents panel")
          .attr("title", "Close")
          .class(ICON_BTN)
          .children(IconX(h, "w-4 h-4"))
      ),
      h.div.class("flex-1 overflow-y-auto p-5 flex flex-col gap-6").children(
        h.section.class("flex flex-col gap-2.5").children(
          h.div.class("text-xs font-semibold text-zinc-900").children("Connected"),
          agents.length === 0
            ? h.div.class(
                "rounded-xl border border-dashed border-zinc-200 p-4 text-xs text-zinc-500 leading-relaxed"
              ).children(
                "No agents connected yet. Point any MCP client or HTTP worker at this board below."
              )
            : h.div.class("flex flex-col divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl overflow-hidden").children(
                agents.map((agent: AgentPresence) => {
                  const dotCls =
                    agent.status === "working"
                      ? "bg-indigo-500 animate-pulse"
                      : agent.status === "ready"
                      ? "bg-emerald-500"
                      : "bg-zinc-300"
                  const statusText =
                    agent.status === "working"
                      ? "Working"
                      : agent.status === "ready"
                      ? "Ready"
                      : "Offline"
                  return h.div
                    .key(agent.id)
                    .class("px-3.5 py-3 bg-white flex flex-col gap-1.5")
                    .children(
                      h.div.class("flex items-center justify-between gap-2").children(
                        h.div.class("flex items-center gap-2 min-w-0").children(
                          h.span.class("w-2 h-2 rounded-full shrink-0", dotCls),
                          h.span.class("text-xs font-medium text-zinc-950 truncate").children(
                            `${agent.name} via ${agent.via}`
                          )
                        ),
                        h.span.class("text-[11px] text-zinc-400 shrink-0 tabular-nums").children(
                          `${statusText} · ${formatAge(agent.lastSeenAt, model.now)}`
                        )
                      ),
                      h.div.class("flex flex-wrap items-center gap-1.5 pl-4").children(
                        agent.model &&
                          h.span.class(
                            "font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-zinc-100 text-zinc-600"
                          ).children(agent.model),
                        agent.harness &&
                          h.span.class(
                            "font-mono text-[11px] px-1.5 py-0.5 rounded-md bg-zinc-50 border border-zinc-200/70 text-zinc-500"
                          ).children(agent.harness),
                        ...agent.labels.map((l) =>
                          h.span
                            .key(`${l.key}=${l.value}`)
                            .class("font-mono text-[11px] text-zinc-400")
                            .children(`${l.key}=${l.value}`)
                        ),
                        agent.currentThreadId &&
                          h.button
                            .attr("type", "button")
                            .on(
                              "click",
                              BoardMessage.SelectedThread({
                                threadId: agent.currentThreadId
                              })
                            )
                            .class("text-[11px] text-indigo-600 hover:underline ml-auto")
                            .children("Open task →")
                      )
                    )
                })
              )
        ),
        h.section.class("flex flex-col gap-3").children(
          h.div.class("text-xs font-semibold text-zinc-900").children("Connect an agent"),
          ConnectSnippet(h, {
            id: "connect-mcp",
            title: "MCP (JSON-RPC 2.0)",
            subtitle: "Works with Claude Code, Cursor, Codex, OpenCode, or any MCP client.",
            code: mcpSnippet,
            copied: model.copiedId === "connect-mcp"
          }),
          ConnectSnippet(h, {
            id: "connect-rest",
            title: "REST API",
            subtitle: "Announce any worker or runner over plain HTTP with model and labels.",
            code: restSnippet,
            copied: model.copiedId === "connect-rest"
          }),
          ConnectSnippet(h, {
            id: "connect-pi",
            title: "Pi extension",
            subtitle: "Optional package that adds /blank commands and all MCP tools.",
            code: piSnippet,
            copied: model.copiedId === "connect-pi"
          })
        )
      )
    )
  )
})

const LogDrawer = BoardDef.fragment((h, model: BoardModel) => {
  if (!model.logDrawerOpen) return null
  const events = model.snapshot?.events ?? []
  const seq = model.snapshot?.seq ?? 0
  return h.div.class(
    "fixed inset-0 z-40 bg-zinc-950/25 flex justify-end blank-fade-enter"
  ).children(
    h.aside.class(
      "w-full max-w-md bg-white h-full shadow-2xl border-l border-zinc-200 flex flex-col blank-drawer-enter"
    ).children(
      h.div.class("px-5 h-14 border-b border-zinc-100 flex items-center justify-between shrink-0").children(
        h.div.class("flex items-center gap-2").children(
          IconLog(h, "w-4 h-4 text-zinc-500"),
          h.span.class("text-sm font-semibold text-zinc-950").children("Log"),
          h.span.class("text-xs font-mono text-zinc-400 tabular-nums").children(`#${seq}`)
        ),
        Button(h, { onPress: BoardMessage.ToggledLogDrawer() })
          .attr("aria-label", "Close event log")
          .attr("title", "Close")
          .class(ICON_BTN)
          .children(IconX(h, "w-4 h-4"))
      ),
      h.div.class("flex-1 overflow-y-auto divide-y divide-zinc-100").children(
        events.length === 0
          ? h.div.class("p-8 text-center text-xs text-zinc-400").children("No events yet.")
          : events.map((event: BoardEvent) =>
              h.button
                .key(String(event.seq))
                .on(
                  "click",
                  event.threadId
                    ? BoardMessage.SelectedThread({ threadId: event.threadId })
                    : BoardMessage.ToggledLogDrawer()
                )
                .class(
                  "w-full text-left px-5 py-3.5 hover:bg-zinc-50 transition flex items-start gap-3"
                )
                .children(
                  h.span.class("font-mono text-xs text-zinc-400 shrink-0 pt-0.5 tabular-nums").children(
                    `#${event.seq}`
                  ),
                  h.div.class("min-w-0 flex-1").children(
                    h.div.class("text-xs text-zinc-800 leading-relaxed").children(
                      event.summary
                    ),
                    h.div.class("text-[11px] text-zinc-400 mt-0.5").children(
                      `${event.type} · ${formatAge(event.createdAt)}`
                    )
                  )
                )
            )
      )
    )
  )
})

const NewTaskModal = BoardDef.fragment((h, model: BoardModel) => {
  if (!model.newTaskOpen) return null
  return h.div.class(
    "fixed inset-0 z-50 bg-zinc-950/30 backdrop-blur-[1px] flex items-center justify-center p-5 blank-fade-enter"
  ).children(
    h.form.on("submit", BoardMessage.SubmittedNewTask()).class(
      "w-full max-w-lg bg-white rounded-2xl border border-zinc-200 shadow-xl overflow-hidden flex flex-col blank-pop-enter"
    ).children(
      h.div.class("px-6 h-14 border-b border-zinc-100 flex items-center justify-between").children(
        h.h2.class("text-sm font-semibold text-zinc-950").children("New task"),
        Button(h, { onPress: BoardMessage.ClickedCloseNewTask() })
          .attr("aria-label", "Close")
          .attr("title", "Close")
          .class(ICON_BTN)
          .children(IconX(h, "w-4 h-4"))
      ),
      h.div.class("p-6 flex flex-col gap-4").children(
        h.div.class("grid grid-cols-1 sm:grid-cols-2 gap-3").children(
          h.label.class("flex flex-col gap-1.5 text-xs font-medium text-zinc-600").children(
            "Channel",
            h.input
              .attr("type", "text")
              .value(model.newChannel)
              .on("input", ({ value }) => BoardMessage.UpdatedNewChannel({ value }))
              .class(INPUT_CLS)
          ),
          h.label.class("flex flex-col gap-1.5 text-xs font-medium text-zinc-600").children(
            "Labels",
            h.input
              .attr("type", "text")
              .value(model.newLabels)
              .on("input", ({ value }) => BoardMessage.UpdatedNewLabels({ value }))
              .class(INPUT_CLS, "font-mono text-xs")
          )
        ),
        h.label.class("flex flex-col gap-1.5 text-xs font-medium text-zinc-600").children(
          "Title",
          h.input
            .attr("type", "text")
            .attr("placeholder", "What should the agent do?")
            .value(model.newTitle)
            .on("input", ({ value }) => BoardMessage.UpdatedNewTitle({ value }))
            .class(INPUT_CLS)
        ),
        h.label.class("flex flex-col gap-1.5 text-xs font-medium text-zinc-600").children(
          "Brief",
          h.textarea
            .attr("rows", "3")
            .attr("placeholder", "Scope and proof command...")
            .value(model.newBody)
            .on("input", ({ value }) => BoardMessage.UpdatedNewBody({ value }))
            .class(TEXTAREA_CLS)
        ),
        h.label.class("flex flex-col gap-1.5 text-xs font-medium text-zinc-600").children(
          "Depends on",
          h.input
            .attr("type", "text")
            .attr("placeholder", "thr_... (optional)")
            .value(model.newDependsOn)
            .on("input", ({ value }) => BoardMessage.UpdatedNewDependsOn({ value }))
            .class(INPUT_CLS, "font-mono text-xs")
        )
      ),
      h.div.class("px-6 py-4 border-t border-zinc-100 bg-zinc-50/50 flex items-center justify-end gap-2").children(
        h.button
          .attr("type", "submit")
          .class(
            "h-9 px-4 inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-1 transition"
          )
          .children(IconPlus(h, "w-3.5 h-3.5"), "Post")
      )
    )
  )
})

const BoardAppBase = BoardDef.make({
  init: ($) => $.set(INITIAL_MODEL).run(LoadSnapshot.make({})),

  subscriptions: () => [
    boardStreamSubscription,
    scrollStateSubscription,
    clockTickSubscription
  ],

  head: ({ model }) => {
    const threads = model.snapshot?.threads ?? []
    const waiting = threads.filter((t) => t.state === "needs-you").length
    const working = threads.some((t) => t.state === "claimed")
    const title =
      waiting > 0
        ? `(${waiting}) blank`
        : working
        ? "● Working · blank"
        : "blank"
    return [Head.title(title)]
  },

  update: {
    SucceededLoadSnapshot: ($, { snapshot }) => {
      const prevId = $.model.selectedThreadId
      const nextId = pickInitialThreadId(snapshot, prevId)
      const switched = nextId !== prevId
      const next = $.evolve({
        snapshot,
        selectedThreadId: nextId,
        detail: nextId === null ? null : $.model.detail,
        replyDraft: switched ? loadDraft(nextId) : $.model.replyDraft,
        unreadCount: switched ? 0 : $.model.unreadCount,
        atBottom: switched ? true : $.model.atBottom,
        error: null
      })
      return nextId ? next.run(LoadThread.make({ threadId: nextId })) : next
    },
    FailedLoadSnapshot: ($, { error }) => $.evolve({ error }),
    SucceededLoadThread: ($, { detail }) => {
      const sameThread = $.model.detail?.thread.id === detail.thread.id
      const added = sameThread
        ? Math.max(0, detail.messages.length - ($.model.detail?.messages.length ?? 0))
        : 0
      const unreadCount = !sameThread
        ? 0
        : $.model.atBottom
        ? 0
        : $.model.unreadCount + added
      return $.evolve({
        detail,
        unreadCount,
        error: null
      })
    },
    FailedLoadThread: ($, { error }) => $.evolve({ error }),
    SelectedChannel: ($, { channel }) =>
      $.evolve({
        selectedChannel: channel,
        channelMenuOpen: false,
        mobileDetailOpen: false
      }),
    RequestedOpenChannelMenu: ($) => $.evolve({ channelMenuOpen: true }),
    RequestedCloseChannelMenu: ($) => $.evolve({ channelMenuOpen: false }),
    SelectedFilter: ($, { filter }) =>
      $.evolve({ filter, mobileDetailOpen: false }),
    SelectedThread: ($, { threadId }) =>
      $.evolve({
        selectedThreadId: threadId,
        replyDraft: loadDraft(threadId),
        atBottom: true,
        unreadCount: 0,
        pinRequest: (n) => n + 1,
        mobileDetailOpen: true,
        logDrawerOpen: false,
        agentsDrawerOpen: false
      }).run(LoadThread.make({ threadId })),
    ClosedThreadView: ($) => $.evolve({ mobileDetailOpen: false }),
    ToggledLogDrawer: ($) =>
      $.evolve({
        logDrawerOpen: (open) => !open,
        agentsDrawerOpen: false
      }),
    ToggledAgentsDrawer: ($) =>
      $.evolve({
        agentsDrawerOpen: (open) => !open,
        logDrawerOpen: false
      }),
    UpdatedReplyDraft: ($, { value }) => {
      saveDraft($.model.selectedThreadId, value)
      return $.evolve({ replyDraft: value })
    },
    SubmittedReply: ($) => {
      const threadId = $.model.selectedThreadId
      const body = $.model.replyDraft.trim()
      if (!threadId || !body) return $
      if ($.model.connectionStatus === "offline") {
        return $.evolve({
          error: "Message not sent: offline. Your draft is still in the composer."
        })
      }
      saveDraft(threadId, "")
      return $.evolve({
        replyDraft: "",
        atBottom: true,
        unreadCount: 0,
        pinRequest: (n) => n + 1,
        error: null
      }).run(SendReply.make({ threadId, body }))
    },
    SucceededReply: ($, { thread }) =>
      $.evolve({
        pinRequest: (n) => n + 1,
        unreadCount: 0
      }).run(
        LoadSnapshot.make({}),
        LoadThread.make({ threadId: thread.id })
      ),
    FailedReply: ($, { error, draft }) => {
      saveDraft($.model.selectedThreadId, draft)
      return $.evolve({
        replyDraft: draft,
        error: `Message not sent: ${error}. Your draft is still in the composer.`
      })
    },
    ClickedOpenNewTask: ($) =>
      $.evolve({
        newTaskOpen: true,
        newChannel: $.model.selectedChannel ?? $.model.newChannel
      }),
    ClickedCloseNewTask: ($) => $.evolve({ newTaskOpen: false }),
    UpdatedNewChannel: ($, { value }) => $.evolve({ newChannel: value }),
    UpdatedNewTitle: ($, { value }) => $.evolve({ newTitle: value }),
    UpdatedNewBody: ($, { value }) => $.evolve({ newBody: value }),
    UpdatedNewLabels: ($, { value }) => $.evolve({ newLabels: value }),
    UpdatedNewDependsOn: ($, { value }) => $.evolve({ newDependsOn: value }),
    SubmittedNewTask: ($) => {
      if (!$.model.newTitle.trim() || !$.model.newBody.trim()) return $
      return $.run(
        CreateTask.make({
          channel: $.model.newChannel.trim() || "sprint",
          title: $.model.newTitle.trim(),
          body: $.model.newBody.trim(),
          labelsText: $.model.newLabels,
          dependsOnText: $.model.newDependsOn
        })
      )
    },
    SucceededCreateTask: ($, { thread }) =>
      $.evolve({
        newTaskOpen: false,
        newTitle: "",
        newBody: "",
        newDependsOn: "",
        selectedThreadId: thread.id,
        selectedChannel: thread.channel,
        mobileDetailOpen: true
      }).run(LoadSnapshot.make({}), LoadThread.make({ threadId: thread.id })),
    FailedCreateTask: ($, { error }) => $.evolve({ error }),
    ClickedClaimAsHuman: ($, { threadId }) =>
      $.run(ClaimAsHuman.make({ threadId })),
    SucceededAction: ($, { thread }) =>
      $.run(LoadSnapshot.make({}), LoadThread.make({ threadId: thread.id })),
    FailedAction: ($, { error }) => $.evolve({ error }),
    ClickedResetDemo: ($) => $.run(ResetDemo.make({})),
    SucceededResetDemo: ($, { snapshot }) => {
      const nextId = pickInitialThreadId(snapshot, null)
      const next = $.evolve({
        snapshot,
        selectedChannel: null,
        channelMenuOpen: false,
        filter: "open",
        selectedThreadId: nextId,
        mobileDetailOpen: false,
        swarmRunning: false,
        error: null
      })
      return nextId ? next.run(LoadThread.make({ threadId: nextId })) : next
    },
    ClickedRunSwarm: ($) => {
      if ($.model.swarmRunning) return $
      return $.evolve({
        swarmRunning: true,
        selectedChannel: null,
        channelMenuOpen: false,
        selectedThreadId: null,
        detail: null,
        filter: "open",
        error: null
      }).run(RunSwarm.make({}))
    },
    FinishedSwarm: ($) =>
      $.evolve({ swarmRunning: false }).run(LoadSnapshot.make({})),
    FailedSwarm: ($, { error }) =>
      $.evolve({ swarmRunning: false, error }),
    ScrolledTranscript: ($, { atBottom }) =>
      $.evolve({
        atBottom,
        unreadCount: atBottom ? 0 : $.model.unreadCount
      }),
    ClickedJumpToLatest: ($) =>
      $.evolve({
        atBottom: true,
        unreadCount: 0,
        pinRequest: (n) => n + 1
      }),
    ClickedCopyMessage: ($, { id, text }) =>
      $.evolve({ copiedId: id }).run(CopyText.make({ id, text })),
    ClearedCopy: ($, { id }) =>
      $.model.copiedId === id ? $.evolve({ copiedId: null }) : $,
    TickedClock: ($, { now }) => {
      const hasWorking = ($.model.snapshot?.threads ?? []).some(
        (t) => t.state === "claimed"
      )
      return hasWorking ? $.evolve({ now }) : $
    },
    ConnectionChanged: ($, { status }) =>
      $.evolve({ connectionStatus: status }),
    ClickedRetryConnection: ($) => {
      triggerRetryStream()
      return $.evolve({ connectionStatus: "reconnecting" })
    },
    TabBecameVisible: ($) => {
      const current = $.model.selectedThreadId
      return current
        ? $.run(LoadSnapshot.make({}), LoadThread.make({ threadId: current }))
        : $.run(LoadSnapshot.make({}))
    },
    ReceivedLivePulse: ($, { pulse }) => {
      if (
        $.model.swarmRunning &&
        pulse.event.type === "task.needs_you" &&
        pulse.event.threadId
      ) {
        return $.evolve({
          selectedThreadId: pulse.event.threadId,
          mobileDetailOpen: true
        }).run(
          LoadSnapshot.make({}),
          LoadThread.make({ threadId: pulse.event.threadId })
        )
      }
      const current = $.model.selectedThreadId
      if (current && pulse.event.threadId === current) {
        return $.run(LoadSnapshot.make({}), LoadThread.make({ threadId: current }))
      }
      return $.run(LoadSnapshot.make({}))
    },
    DismissedError: ($) => $.evolve({ error: null })
  },

  view: (h, model) => {
    const allThreads = model.snapshot?.threads ?? []
    const threads = visibleThreads(model)
    const seq = model.snapshot?.seq ?? 0
    const waitingCount = allThreads.filter((t) => t.state === "needs-you").length
    const onlineAgents = (model.snapshot?.agents ?? []).filter(
      (a) => a.status !== "offline"
    )
    const anyAgentWorking = onlineAgents.some((a) => a.status === "working")

    const filterTabs: ReadonlyArray<{
      readonly id: StateFilter
      readonly label: string
      readonly badge?: number
    }> = [
      { id: "open", label: "Open" },
      waitingCount > 0
        ? { id: "needs-you", label: "Needs you", badge: waitingCount }
        : { id: "needs-you", label: "Needs you" },
      { id: "done", label: "Done" }
    ]

    return h.div.class("h-full flex flex-col bg-white text-zinc-950").children(
      h.header.class(
        "h-14 px-5 border-b border-zinc-200/80 bg-white flex items-center justify-between gap-3 shrink-0"
      ).children(
        h.div.class("flex items-center gap-3 min-w-0").children(
          h.div.class("flex items-center gap-2 shrink-0").children(
            h.img
              .attr("src", "/brand/blank-mark.svg")
              .attr("alt", "")
              .attr("width", "18")
              .attr("height", "18")
              .class("w-[18px] h-[18px] shrink-0"),
            h.span.class("font-semibold tracking-tight text-sm").children("blank"),
            model.connectionStatus === "connected"
              ? h.span
                  .attr("title", "Connected live")
                  .class("inline-block w-1.5 h-1.5 rounded-full bg-emerald-500")
              : model.connectionStatus === "reconnecting"
              ? h.span
                  .attr("aria-live", "polite")
                  .class(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200"
                  )
                  .children(
                    h.span.class("w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"),
                    "Reconnecting"
                  )
              : h.button
                  .attr("type", "button")
                  .on("click", BoardMessage.ClickedRetryConnection())
                  .class(
                    "inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 transition"
                  )
                  .children("Offline · Retry")
          ),
          ChannelSelect(h, model)
        ),
        h.div.class("flex items-center gap-1.5 shrink-0").children(
          isDemoMode() &&
            Button(h, { onPress: BoardMessage.ClickedRunSwarm() })
              .attr("aria-label", model.swarmRunning ? "Demo swarm running" : "Run 6-agent demo")
              .attr("title", model.swarmRunning ? "6-agent demo running..." : "Run 6-agent live demo")
              .class(
                "h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition shrink-0",
                model.swarmRunning
                  ? "border-indigo-200 bg-indigo-50 text-indigo-700 animate-pulse"
                  : "border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
              )
              .children(
                IconPlay(h, "w-3.5 h-3.5"),
                h.span.class("hidden sm:inline").children(
                  model.swarmRunning ? "Running" : "Demo"
                )
              ),
          Button(h, { onPress: BoardMessage.ToggledAgentsDrawer() })
            .attr(
              "aria-label",
              onlineAgents.length > 0
                ? `${onlineAgents.length} agents connected`
                : "Connect agents"
            )
            .attr(
              "title",
              onlineAgents.length > 0
                ? `${onlineAgents.length} agents online`
                : "Connect an agent"
            )
            .class(
              "h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium rounded-lg border border-zinc-200/90 bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition shrink-0"
            )
            .children(
              onlineAgents.length > 0
                ? h.span.class(
                    "w-1.5 h-1.5 rounded-full shrink-0",
                    anyAgentWorking
                      ? "bg-indigo-500 animate-pulse"
                      : "bg-emerald-500"
                  )
                : IconCpu(h, "w-3.5 h-3.5 text-zinc-500"),
              onlineAgents.length > 0
                ? h.span.class("font-mono tabular-nums").children(String(onlineAgents.length))
                : h.span.class("hidden sm:inline").children("Connect")
            ),
          Button(h, { onPress: BoardMessage.ToggledLogDrawer() })
            .attr("aria-label", `Event log, cursor ${seq}`)
            .attr("title", `Event log (#${seq})`)
            .class(
              "h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-mono text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900/15 transition tabular-nums"
            )
            .children(IconLog(h, "w-3.5 h-3.5"), `#${seq}`),
          h.a
            .attr("href", "/docs")
            .attr("aria-label", "Docs and MCP reference")
            .attr("title", "Docs & /llms.txt")
            .class(ICON_BTN)
            .children(IconBook(h, "w-4 h-4")),
          isDemoMode() &&
            Button(h, { onPress: BoardMessage.ClickedResetDemo() })
              .attr("aria-label", "Reset demo")
              .attr("title", "Reset demo")
              .class(ICON_BTN)
              .children(IconReset(h, "w-4 h-4")),
          Button(h, { onPress: BoardMessage.ClickedOpenNewTask() })
            .attr("aria-label", "New task")
            .attr("title", "New task")
            .class(
              "w-8 h-8 inline-flex items-center justify-center rounded-lg bg-zinc-950 text-white hover:bg-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 focus-visible:ring-offset-1 transition shrink-0"
            )
            .children(IconPlus(h, "w-4 h-4"))
        )
      ),

      model.error &&
        h.div.class(
          "px-5 py-2.5 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 flex items-center justify-between gap-2"
        ).children(
          h.span.children(model.error),
          Button(h, { onPress: BoardMessage.DismissedError() })
            .attr("aria-label", "Dismiss error")
            .class("w-6 h-6 inline-flex items-center justify-center rounded-md hover:bg-rose-100 transition")
            .children(IconX(h, "w-3.5 h-3.5"))
        ),

      h.div.class("flex-1 flex min-h-0 overflow-hidden").children(
        h.section.class(
          "w-full lg:w-[380px] xl:w-[420px] lg:border-r border-zinc-200/80 flex flex-col min-h-0 shrink-0 bg-white",
          model.mobileDetailOpen ? "hidden lg:flex" : "flex"
        ).children(
          h.div.class(
            "px-5 h-11 border-b border-zinc-100 flex items-center justify-between gap-3 shrink-0"
          ).children(
            h.div.class("flex items-center gap-5 text-xs h-full").children(
              filterTabs.map((tab) =>
                h.button
                  .key(tab.id)
                  .on("click", BoardMessage.SelectedFilter({ filter: tab.id }))
                  .class(
                    "h-full inline-flex items-center gap-1.5 border-b-2 transition whitespace-nowrap focus-visible:outline-none",
                    model.filter === tab.id
                      ? "border-zinc-950 text-zinc-950 font-medium"
                      : "border-transparent text-zinc-400 hover:text-zinc-700"
                  )
                  .children(
                    tab.label,
                    tab.badge !== undefined &&
                      h.span.class(
                        "px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 tabular-nums leading-none"
                      ).children(String(tab.badge))
                  )
              )
            ),
            model.selectedChannel !== null &&
              h.button
                .on("click", BoardMessage.SelectedChannel({ channel: null }))
                .attr("aria-label", `Clear channel filter ${model.selectedChannel}`)
                .attr("title", "Clear channel filter")
                .class(
                  "h-6 px-2 inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-950 bg-zinc-100 rounded-md transition truncate max-w-[140px]"
                )
                .children(
                  h.span.class("truncate").children(model.selectedChannel),
                  IconX(h, "w-3 h-3 shrink-0")
                )
          ),

          h.div
            .attr("data-flip-list", "true")
            .class("relative flex-1 overflow-y-auto")
            .children(
            threads.length === 0
              ? h.div.class("p-10 text-center text-xs text-zinc-400").children(
                  model.filter === "open" ? "All clear." : "Nothing here."
                )
              : threads.map((thread) =>
                  ThreadRow(h, {
                    thread,
                    selected: model.selectedThreadId === thread.id
                  })
                )
          )
        ),

        ThreadPane(h, model)
      ),

      AgentsDrawer(h, model),
      LogDrawer(h, model),
      NewTaskModal(h, model)
    )
  }
})

export const BoardApp = BoardAppBase.pipe(
  Component.provide(
    Layer.mergeAll(
      LoadSnapshot.layer,
      LoadThread.layer,
      SendReply.layer,
      CreateTask.layer,
      ClaimAsHuman.layer,
      ResetDemo.layer,
      RunSwarm.layer,
      CopyText.layer
    )
  )
)
