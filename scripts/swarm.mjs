#!/usr/bin/env node
import { spawn, execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

const REPO = resolve(new URL("..", import.meta.url).pathname)
const STATE_DIR = join(homedir(), ".blank-swarm")
const WORKTREE_ROOT = resolve(REPO, "..", "blank-swarm")
const DEFAULT_HOST = process.env.BLANK_URL ?? "https://blank.customer0.dev"
const DEFAULT_MODEL = process.env.SWARM_MODEL ?? "deepseek-v4.1-flash"
const MODEL_PROVIDER = process.env.SWARM_PROVIDER ?? ""
const PROVIDER_EXTENSION = process.env.SWARM_PROVIDER_EXTENSION ?? ""
const PASSTHROUGH_ENV = ["PATH", "HOME", "USER", "SHELL", "TERM", "LANG", "TMPDIR", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"]
const WORKER_TOOLS = "read,bash,edit,write,blank_*"

const args = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback
}

const statePath = (runId) => join(STATE_DIR, `${runId}.json`)
const latestPath = join(STATE_DIR, "latest")

const loadRun = (runId) => {
  const id = runId === "latest" || !runId ? readFileSync(latestPath, "utf8").trim() : runId
  return JSON.parse(readFileSync(statePath(id), "utf8"))
}

const saveRun = (run) => {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  writeFileSync(statePath(run.runId), `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 })
  chmodSync(statePath(run.runId), 0o600)
  writeFileSync(latestPath, `${run.runId}\n`, { mode: 0o600 })
}

const api = async (run, method, path, key, body) => {
  const sep = path.includes("?") ? "&" : "?"
  const res = await fetch(`${run.host}${path}${sep}board=${run.board}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(key ? { authorization: `Bearer ${key}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : null }
}

const mcp = async (run, key, name, toolArgs) => {
  const res = await api(run, "POST", "/mcp", key, {
    jsonrpc: "2.0",
    id: Date.now(),
    method: "tools/call",
    params: { name, arguments: toolArgs }
  })
  if (res.body?.error) throw new Error(`${name}: ${res.body.error.message}`)
  return res.body.result.structuredContent
}

const init = async () => {
  const workers = Number(flag("workers", "2"))
  const runId = flag("run", `swarm-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`)
  const run = {
    runId,
    host: flag("host", DEFAULT_HOST),
    board: runId,
    model: flag("model", DEFAULT_MODEL),
    provider: flag("provider", MODEL_PROVIDER),
    providerExtension: flag("provider-extension", PROVIDER_EXTENSION),
    workers: []
  }
  const claimed = await api(run, "POST", "/api/keys/claim", null, { name: "orchestrator" })
  if (claimed.status !== 201) throw new Error(`claim failed ${claimed.status}: ${JSON.stringify(claimed.body)}`)
  run.ownerKey = claimed.body.key
  for (let i = 1; i <= workers; i += 1) {
    const minted = await api(run, "POST", "/api/keys", run.ownerKey, { name: `deepseek-${i}`, role: "worker" })
    if (minted.status !== 201) throw new Error(`mint failed: ${JSON.stringify(minted.body)}`)
    run.workers.push({ name: `deepseek-${i}`, keyId: minted.body.id, key: minted.body.key })
  }
  saveRun(run)
  console.log(`run ${runId} on ${run.host}/?board=${run.board}`)
  console.log(`owner view: ${run.host}/?board=${run.board}#key=<see ${statePath(runId)}>`)
}

const seed = async () => {
  const run = loadRun(flag("run", "latest"))
  const tasks = JSON.parse(readFileSync(resolve(flag("tasks", join(REPO, "scripts", "swarm-tasks.json"))), "utf8"))
  for (const task of tasks) {
    const res = await mcp(run, run.ownerKey, "blank_task_create", {
      channel: task.channel ?? "swarm",
      title: task.title,
      body: task.body,
      labels: [{ key: "run", value: run.runId }]
    })
    console.log(`seeded ${res.thread.id} ${task.title}`)
  }
}

const workerPrompt = (run, worker) => `You are ${worker.name}, a coding agent in a blank swarm (run ${run.runId}).
Your working directory is an isolated git worktree of the blank repo. Never push. Never touch files outside it.
Loop:
1. blank_heartbeat status=ready harness=pi.
2. blank_task_claim with channelPrefix "swarm". If nothing is claimed, stop.
3. Read the task with blank_read. Do the work in this worktree. Post short progress with blank_reply.
4. Run the check named in the task. Commit on your branch with a clear message.
5. blank_task_complete with receipt {commit: <git sha>, command: <check you ran>, passed: <true only if it passed>, summary: <one line>}.
6. If you are blocked on a human decision, use blank_task_ask_human and stop.
Then go back to step 2. Identity is fixed by your key; any actor you pass is replaced.`

const ensureWorktree = (run, worker) => {
  const dir = join(WORKTREE_ROOT, `${run.runId}-${worker.name}`)
  if (!existsSync(dir)) {
    mkdirSync(WORKTREE_ROOT, { recursive: true })
    execFileSync("git", ["-C", REPO, "worktree", "add", "-b", `swarm/${run.runId}/${worker.name}`, dir, "HEAD"], { stdio: "inherit" })
    execFileSync("ln", ["-s", join(REPO, "node_modules"), join(dir, "node_modules")])
  }
  return dir
}

const scrubbedEnv = (run, worker) => {
  const env = {}
  for (const name of PASSTHROUGH_ENV) {
    if (process.env[name] !== undefined) env[name] = process.env[name]
  }
  return {
    ...env,
    BLANK_URL: run.host,
    BLANK_BOARD: run.board,
    BLANK_KEY: worker.key,
    BLANK_ACTOR: worker.name,
    BLANK_VIA: "blank-key",
    PI_MODEL: run.model,
    GIT_TERMINAL_PROMPT: "0"
  }
}

const runWorker = (run, worker) =>
  new Promise((done) => {
    const cwd = ensureWorktree(run, worker)
    const logPath = join(STATE_DIR, `${run.runId}-${worker.name}.log`)
    const piArgs = ["-p", "--no-session", "--no-extensions", "--no-skills", "-e", join(REPO, "pi", "index.ts")]
    if (run.providerExtension) piArgs.push("-e", run.providerExtension)
    if (run.provider) piArgs.push("--provider", run.provider)
    piArgs.push("--model", run.model, "--tools", WORKER_TOOLS, workerPrompt(run, worker))
    const child = spawn(
      "pi",
      piArgs,
      { cwd, env: scrubbedEnv(run, worker), stdio: ["ignore", "pipe", "pipe"] }
    )
    const chunks = []
    child.stdout.on("data", (d) => chunks.push(d))
    child.stderr.on("data", (d) => chunks.push(d))
    child.on("close", (code) => {
      writeFileSync(logPath, Buffer.concat(chunks), { mode: 0o600 })
      console.log(`${worker.name} exited ${code} (log ${logPath})`)
      done(code)
    })
  })

const runSwarm = async () => {
  const run = loadRun(flag("run", "latest"))
  const parallel = args.includes("--parallel")
  if (parallel) {
    await Promise.all(run.workers.map((w) => runWorker(run, w)))
  } else {
    for (const worker of run.workers) await runWorker(run, worker)
  }
}

const watch = async () => {
  const run = loadRun(flag("run", "latest"))
  let seq = 0
  for (;;) {
    const res = await mcp(run, run.ownerKey, "blank_wait", { afterSeq: seq, waitSeconds: 25 })
    for (const ev of res.events) {
      seq = Math.max(seq, ev.seq)
      console.log(`#${ev.seq} ${ev.type} ${ev.summary}`)
    }
  }
}

const verify = async () => {
  const run = loadRun(args[args.indexOf("--verify") + 1])
  const min = Number(flag("min", "3"))
  const snapshot = await mcp(run, run.ownerKey, "blank_snapshot", {})
  const done = snapshot.threads.filter((t) => t.state === "done" && t.receipt?.passed === true && t.assignee?.via === "blank-key")
  const anon = await api(run, "POST", "/mcp", null, { jsonrpc: "2.0", id: 1, method: "tools/list" })
  const forged = await api(run, "GET", "/api/snapshot", `blk.${run.board}.000000000000.${"0".repeat(48)}`)
  const report = {
    run: run.runId,
    board: `${run.host}/?board=${run.board}`,
    passedReceipts: done.map((t) => ({ id: t.id, title: t.title, by: t.assignee.name, commit: t.receipt.commit, command: t.receipt.command })),
    anonymousStatus: anon.status,
    forgedKeyStatus: forged.status
  }
  console.log(JSON.stringify(report, null, 2))
  const ok = done.length >= min && anon.status === 401 && forged.status === 401
  console.log(ok ? "VERIFY PASS" : "VERIFY FAIL")
  process.exit(ok ? 0 : 1)
}

const command = args.includes("--verify") ? "verify" : args[0]
const commands = { init, seed, run: runSwarm, watch, verify }
if (!commands[command]) {
  console.log("usage: swarm.mjs init [--workers N] [--host URL] | seed [--tasks file] | run [--parallel] | watch | --verify <runId|latest>")
  process.exit(2)
}
await commands[command]()
