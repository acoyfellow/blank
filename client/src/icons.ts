import { Html } from "@effect/ui/html"
import { TaskState } from "../../shared/domain"

type H = Html.H<never>

const svgBase = <M>(h: Html.H<M>, cls: string, paths: ReadonlyArray<string>) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .class(cls)
    .children(...paths.map((d) => h.path.attr("d", d)))

export const IconX = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, ["M18 6 6 18", "M6 6l12 12"])

export const IconPlus = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, ["M12 5v14", "M5 12h14"])

export const IconReset = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M3 12a9 9 0 1 0 3-6.7L3 8",
    "M3 3v5h5"
  ])

export const IconLog = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M4 6h16",
    "M4 12h10",
    "M4 18h14"
  ])

export const IconArrowLeft = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, ["M19 12H5", "M12 19l-7-7 7-7"])

export const IconArrowRight = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, ["M5 12h14", "M12 5l7 7-7 7"])

export const IconChevronDown = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, ["M6 9l6 6 6-6"])

export const IconSend = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, ["M22 2 11 13", "M22 2 15 22l-4-9-9-4Z"])

export const IconCheck = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, ["M20 6 9 17l-5-5"])

export const IconBell = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9",
    "M13.73 21a2 2 0 0 1-3.46 0"
  ])

export const IconPlay = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, ["M6 4l14 8-14 8V4z"])

export const IconCircle = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "aria-hidden": "true"
    })
    .class(cls)
    .children(h.circle.attrs({ cx: "12", cy: "12", r: "8" }))

export const IconLock = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M7 11V7a5 5 0 0 1 10 0v4",
    "M5 11h14v10H5z"
  ])

export const IconCheckCircle = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M22 11.08V12a10 10 0 1 1-5.93-9.14",
    "M22 4 12 14.01l-3-3"
  ])

export const IconXCircle = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20z",
    "M15 9l-6 6",
    "M9 9l6 6"
  ])

export const IconCommit = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .class(cls)
    .children(
      h.circle.attrs({ cx: "12", cy: "12", r: "3" }),
      h.path.attr("d", "M3 12h6"),
      h.path.attr("d", "M15 12h6")
    )

export const IconTerminal = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, ["M4 17l6-6-6-6", "M12 19h8"])

export const IconHash = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, ["M4 9h16", "M4 15h16", "M10 3 8 21", "M16 3l-2 18"])

export const IconHand = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, [
    "M18 11V6a2 2 0 0 0-4 0v4",
    "M14 10V4a2 2 0 0 0-4 0v6",
    "M10 10.5V6a2 2 0 0 0-4 0v8",
    "M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L6 15"
  ])

export const IconBook = <M>(h: Html.H<M>, cls = "w-4 h-4") =>
  svgBase(h, cls, [
    "M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"
  ])

export const IconArrowDown = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, ["M12 5v14", "m19 12-7 7-7-7"])

export const IconCopy = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, [
    "M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z",
    "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"
  ])

export const IconCpu = <M>(h: Html.H<M>, cls = "w-3.5 h-3.5") =>
  svgBase(h, cls, [
    "M6 6h12v12H6z",
    "M9 9h6v6H9z",
    "M9 2v4",
    "M15 2v4",
    "M9 18v4",
    "M15 18v4",
    "M2 9h4",
    "M2 15h4",
    "M18 9h4",
    "M18 15h4"
  ])

export const StateIcon = <M>(h: Html.H<M>, state: TaskState, cls = "w-4 h-4") => {
  switch (state) {
    case "needs-you":
      return IconBell(h, `${cls} text-amber-500`)
    case "claimed":
      return IconPlay(h, `${cls} text-indigo-500`)
    case "ready":
      return IconCircle(h, `${cls} text-sky-500`)
    case "blocked":
      return IconLock(h, `${cls} text-zinc-400`)
    case "done":
      return IconCheckCircle(h, `${cls} text-emerald-500`)
    case "failed":
    case "canceled":
      return IconXCircle(h, `${cls} text-rose-500`)
  }
}

export type IconBuilder = H
