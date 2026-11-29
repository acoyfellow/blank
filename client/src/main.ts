import "./styles.css"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { BoardApp } from "./BoardApp"
import { installChatBehaviors, installListFlip } from "./motion"

if (
  "serviceWorker" in navigator &&
  window.location.protocol === "https:"
) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {})
  })
}

const root = document.getElementById("root")
if (root) {
  installListFlip(root)
  installChatBehaviors(root)
  const Main = BrowserHost.mount(BoardApp, {}, root)
  Layer.launch(Main).pipe(Effect.runFork)
}
