import { spawn, execFileSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

const require = createRequire(import.meta.url)

const loadPlaywright = () => {
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    "playwright",
    "playwright-core"
  ].filter(Boolean)
  for (const mod of candidates) {
    try {
      return require(mod)
    } catch {}
  }
  throw new Error(
    "Playwright not found. Install playwright-core or set PLAYWRIGHT_MODULE."
  )
}

const findBrowserExecutable = () => {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const candidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/chromium",
    "/usr/bin/google-chrome"
  ]
  return candidates.find((p) => existsSync(p))
}

const { chromium } = loadPlaywright()

const BASE = process.env.BLANK_URL ?? "http://127.0.0.1:8795"
const ROOT = process.cwd()
const OUT_DIR = join(ROOT, "media")
const TMP_VIDEO = join("/tmp", "blank-demo-video")

rmSync(TMP_VIDEO, { recursive: true, force: true })
mkdirSync(TMP_VIDEO, { recursive: true })
mkdirSync(OUT_DIR, { recursive: true })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  const executablePath = findBrowserExecutable()
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true
  })

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 2,
    recordVideo: { dir: TMP_VIDEO, size: { width: 1280, height: 720 } }
  })
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text())
  })

  await fetch(`${BASE}/api/demo/clear`, { method: "POST" })
  await page.goto(`${BASE}/`, { waitUntil: "networkidle" })
  await sleep(900)

  const swarm = spawn("node", ["scripts/demo-x.mjs"], {
    cwd: ROOT,
    env: { ...process.env, BLANK_URL: BASE, DEMO_SPEED: "1.1" },
    stdio: "inherit"
  })

  const swarmDone = new Promise((resolve, reject) => {
    swarm.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`swarm exited ${code}`))
    )
  })

  await page.waitForSelector('button[aria-label="6 agents connected"]', {
    timeout: 15000
  })
  await sleep(450)
  await page.locator('button[aria-label="6 agents connected"]').click()
  await page.waitForSelector("text=Connect an agent", { timeout: 10000 })
  await sleep(1700)
  await page.locator('button[aria-label="Close agents panel"]').click()

  await page.waitForSelector("text=Choose edge cache TTL for /v1/search", {
    timeout: 15000
  })
  await page.locator("text=Choose edge cache TTL for /v1/search").first().click()
  await page.waitForSelector("text=Keep edge cache TTL at 60s", {
    timeout: 15000
  })
  await sleep(1100)

  const box = page.locator("textarea").first()
  await box.click()
  await box.type(
    "Keep 60s with stale-while-revalidate; skip write invalidation for now.",
    { delay: 24 }
  )
  await sleep(450)
  await page.locator('button[type="submit"]').click()

  await swarmDone
  await sleep(900)

  await page.locator("button", { hasText: "Done" }).first().click()
  await sleep(500)
  await page.locator("text=Deploy release & verify").first().click().catch(() => {})
  await sleep(1600)

  const videoPath = await page.video().path()
  await context.close()
  await browser.close()

  if (errors.length > 0) {
    throw new Error(`Console/page errors during recording: ${errors.join("; ")}`)
  }

  const mp4 = join(OUT_DIR, "demo.mp4")
  const gif = join(OUT_DIR, "demo.gif")

  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      videoPath,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-crf",
      "21",
      "-movflags",
      "+faststart",
      mp4
    ],
    { stdio: "inherit" }
  )

  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      mp4,
      "-vf",
      "fps=12,scale=960:-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=128[p];[s1][p]paletteuse=dither=bayer",
      gif
    ],
    { stdio: "inherit" }
  )

  console.log(`Recorded ${mp4} and ${gif}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
