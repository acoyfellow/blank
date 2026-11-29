const EASE = "cubic-bezier(0.22, 1, 0.36, 1)"
const FLIP_MS = 240
const FOLLOW_PX = 80
const MAX_COMPOSER_PX = 160

const prefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches

interface TranscriptState {
  pinned: boolean
  anchor: { readonly el: Element; readonly top: number } | null
  pinRequest: string
  reportedAtBottom: boolean
}

const distanceFromBottom = (el: HTMLElement): number =>
  el.scrollHeight - el.clientHeight - el.scrollTop

const pinInstant = (el: HTMLElement): void => {
  el.scrollTop = el.scrollHeight
}

const firstVisibleEntry = (
  el: HTMLElement
): { readonly el: Element; readonly top: number } | null => {
  const containerTop = el.getBoundingClientRect().top
  for (const child of el.querySelectorAll("[data-entry]")) {
    const box = child.getBoundingClientRect()
    if (box.bottom > containerTop) {
      return { el: child, top: box.top - containerTop }
    }
  }
  return null
}

const emitScrollState = (atBottom: boolean): void => {
  window.dispatchEvent(
    new CustomEvent("blank:scroll-state", { detail: { atBottom } })
  )
}

const sizeComposer = (el: HTMLTextAreaElement): void => {
  el.style.height = "auto"
  const next = Math.min(el.scrollHeight, MAX_COMPOSER_PX)
  el.style.height = `${next}px`
  el.style.overflowY = el.scrollHeight > MAX_COMPOSER_PX ? "auto" : "hidden"
}

export const installListFlip = (root: HTMLElement): void => {
  const positions = new Map<string, number>()

  const snapshotAndFlip = () => {
    const list = root.querySelector<HTMLElement>("[data-flip-list]")
    if (!list) {
      positions.clear()
      return
    }

    const rows = Array.from(
      list.querySelectorAll<HTMLElement>("[data-flip-id]")
    )
    const activeIds = new Set<string>()
    const moved: Array<{ readonly el: HTMLElement; readonly deltaY: number }> = []

    for (const el of rows) {
      const id = el.dataset.flipId
      if (!id) continue
      activeIds.add(id)
      const nextTop = el.offsetTop
      const prevTop = positions.get(id)
      if (prevTop !== undefined) {
        const deltaY = prevTop - nextTop
        if (Math.abs(deltaY) > 1 && Math.abs(deltaY) < 600) {
          moved.push({ el, deltaY })
        }
      }
      positions.set(id, nextTop)
    }

    for (const id of positions.keys()) {
      if (!activeIds.has(id)) {
        positions.delete(id)
      }
    }

    if (moved.length === 0 || prefersReducedMotion()) return

    for (const { el, deltaY } of moved) {
      el.style.transition = "none"
      el.style.transform = `translate3d(0, ${deltaY}px, 0)`
    }

    void list.offsetHeight

    requestAnimationFrame(() => {
      for (const { el } of moved) {
        el.style.transition = `transform ${FLIP_MS}ms ${EASE}`
        el.style.transform = ""
        const clear = () => {
          if (el.style.transform === "") {
            el.style.transition = ""
          }
        }
        el.addEventListener("transitionend", clear, { once: true })
        setTimeout(clear, FLIP_MS + 40)
      }
    })
  }

  let scheduled = false
  const observer = new MutationObserver(() => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      snapshotAndFlip()
    })
  })

  observer.observe(root, {
    childList: true,
    subtree: true
  })
}

export const installChatBehaviors = (root: HTMLElement): void => {
  let activeTranscript: HTMLElement | null = null
  let transcriptCleanup: (() => void) | null = null
  let activeComposer: HTMLTextAreaElement | null = null
  let composerCleanup: (() => void) | null = null

  const attachTranscript = (el: HTMLElement) => {
    if (activeTranscript === el) return
    transcriptCleanup?.()
    activeTranscript = el

    const state: TranscriptState = {
      pinned: true,
      anchor: null,
      pinRequest: el.dataset.pinRequest ?? "0",
      reportedAtBottom: true
    }

    const report = (atBottom: boolean) => {
      if (atBottom === state.reportedAtBottom) return
      state.reportedAtBottom = atBottom
      emitScrollState(atBottom)
    }

    const release = () => {
      state.pinned = false
      state.anchor = firstVisibleEntry(el)
      report(distanceFromBottom(el) <= FOLLOW_PX)
    }

    const settle = () => {
      const req = el.dataset.pinRequest ?? "0"
      if (req !== state.pinRequest) {
        state.pinRequest = req
        state.pinned = true
        state.anchor = null
        pinInstant(el)
        report(true)
        return
      }
      if (state.pinned) {
        if (distanceFromBottom(el) > 0.5) pinInstant(el)
        report(true)
        return
      }
      if (state.anchor && state.anchor.el.isConnected) {
        const drift =
          state.anchor.el.getBoundingClientRect().top -
          el.getBoundingClientRect().top -
          state.anchor.top
        if (Math.abs(drift) >= 1) {
          el.scrollTop += drift
        }
      }
      report(distanceFromBottom(el) <= FOLLOW_PX)
    }

    const onScroll = () => {
      const atBottom = distanceFromBottom(el) <= FOLLOW_PX
      if (atBottom) {
        state.pinned = true
        state.anchor = null
      } else if (!state.pinned) {
        state.anchor = firstVisibleEntry(el)
      } else {
        state.pinned = false
        state.anchor = firstVisibleEntry(el)
      }
      report(atBottom)
    }

    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) {
        release()
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.target === el) {
        release()
      }
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (["PageUp", "ArrowUp", "Home"].includes(event.key)) {
        release()
      }
    }

    const resizeObserver = new ResizeObserver(() => settle())
    resizeObserver.observe(el)
    if (el.firstElementChild) resizeObserver.observe(el.firstElementChild)

    const mutationObserver = new MutationObserver(() => settle())
    mutationObserver.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["data-pin-request"]
    })

    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("wheel", onWheel, { passive: true })
    el.addEventListener("pointerdown", onPointerDown)
    el.addEventListener("keydown", onKeyDown)

    pinInstant(el)
    emitScrollState(true)

    transcriptCleanup = () => {
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("wheel", onWheel)
      el.removeEventListener("pointerdown", onPointerDown)
      el.removeEventListener("keydown", onKeyDown)
      activeTranscript = null
    }
  }

  const attachComposer = (el: HTMLTextAreaElement) => {
    if (activeComposer === el) {
      sizeComposer(el)
      return
    }
    composerCleanup?.()
    activeComposer = el

    let lastValue = el.value
    const sync = () => {
      sizeComposer(el)
      lastValue = el.value
    }
    const onInput = () => sync()
    const onResize = () => sizeComposer(el)
    const timer = window.setInterval(() => {
      if (el.value !== lastValue) sync()
    }, 100)

    el.addEventListener("input", onInput)
    window.addEventListener("resize", onResize)
    sync()

    composerCleanup = () => {
      window.clearInterval(timer)
      el.removeEventListener("input", onInput)
      window.removeEventListener("resize", onResize)
      activeComposer = null
    }
  }

  const scan = () => {
    const transcript = root.querySelector<HTMLElement>("[data-transcript]")
    if (transcript) {
      attachTranscript(transcript)
    } else if (transcriptCleanup) {
      transcriptCleanup()
      transcriptCleanup = null
    }

    const composer = root.querySelector<HTMLTextAreaElement>("[data-composer]")
    if (composer) {
      attachComposer(composer)
    } else if (composerCleanup) {
      composerCleanup()
      composerCleanup = null
    }
  }

  const rootObserver = new MutationObserver(() => scan())
  rootObserver.observe(root, { childList: true, subtree: true })
  scan()
}
