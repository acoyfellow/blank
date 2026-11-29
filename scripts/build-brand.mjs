import { copyFileSync, mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"

const ROOT = process.cwd()
const PUBLIC = join(ROOT, "client/public")
const OUT = join(PUBLIC, "brand")
const PNG_DIR = join(OUT, "png")

mkdirSync(PNG_DIR, { recursive: true })

const TOKENS = {
  name: "blank",
  tagline: "One Durable Object for parallel coding agents.",
  url: "https://blank.customer0.dev",
  repository: "https://github.com/acoyfellow/blank",
  colors: {
    ink: "#09090B",
    paper: "#FFFFFF",
    mist: "#F4F4F5",
    line: "#E4E4E7",
    muted: "#71717A",
    amber: "#D97706",
    amberBright: "#F59E0B",
    emerald: "#10B981",
    indigo: "#6366F1"
  },
  typography: {
    sans: '"Google Sans Flex", "Inter", system-ui, -apple-system, sans-serif',
    mono: '"Google Sans Mono", ui-monospace, SFMono-Regular, monospace'
  }
}

const markInner = ({ frameColor, fillColor, dotColor, innerStrokeOpacity = 0.08 }) => `
  <rect x="64" y="64" width="384" height="384" rx="88" fill="${fillColor}" stroke="${frameColor}" stroke-width="34"/>
  <rect x="128" y="128" width="256" height="256" rx="40" fill="none" stroke="${frameColor}" stroke-opacity="${innerStrokeOpacity}" stroke-width="10"/>
  <circle cx="352" cy="160" r="34" fill="${dotColor}"/>`

const markSvg = ({ frameColor, fillColor, dotColor, innerStrokeOpacity = 0.08 }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">${markInner({
    frameColor,
    fillColor,
    dotColor,
    innerStrokeOpacity
  })}
</svg>`

const markSolidSvg = ({ bgColor, frameColor, dotColor }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect x="32" y="32" width="448" height="448" rx="108" fill="${bgColor}"/>
  <rect x="116" y="116" width="280" height="280" rx="52" fill="none" stroke="${frameColor}" stroke-width="30"/>
  <circle cx="332" cy="180" r="28" fill="${dotColor}"/>
</svg>`

const appIconSvg = ({ bgColor, frameColor, dotColor, rx, scale = 0.72 }) => {
  const offset = ((1 - scale) * 512) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <rect width="512" height="512" rx="${rx}" fill="${bgColor}"/>
  <g transform="translate(${offset.toFixed(1)} ${offset.toFixed(1)}) scale(${scale})">
    <rect x="64" y="64" width="384" height="384" rx="88" fill="none" stroke="${frameColor}" stroke-width="38"/>
    <circle cx="352" cy="160" r="36" fill="${dotColor}"/>
  </g>
</svg>`
}

const faviconSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect width="64" height="64" rx="16" fill="#09090B"/>
  <rect x="15" y="15" width="34" height="34" rx="8" stroke="#FFFFFF" stroke-width="4.5"/>
  <circle cx="40.5" cy="23.5" r="4.5" fill="#F59E0B"/>
</svg>`

const wordmarkSvg = ({ theme, mono = false, tagline = false }) => {
  const dark = theme === "dark"
  const text = mono ? "currentColor" : dark ? "#FAFAFA" : "#09090B"
  const sub = mono ? "currentColor" : dark ? "#A1A1AA" : "#71717A"
  const dot = mono ? "currentColor" : "#F59E0B"
  const fill = mono ? "none" : dark ? "#09090B" : "#FFFFFF"
  const h = tagline ? 148 : 112
  const w = tagline ? 540 : 390
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="none">
  <g transform="translate(8 12) scale(0.172)">${markInner({
    frameColor: text,
    fillColor: fill,
    dotColor: dot,
    innerStrokeOpacity: 0.1
  })}
  </g>
  <text x="114" y="${tagline ? 68 : 74}" fill="${text}" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="56" font-weight="600" letter-spacing="-2">blank</text>
  ${
    tagline
      ? `<text x="116" y="106" fill="${sub}" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="18" font-weight="400">One Durable Object for parallel coding agents.</text>`
      : ""
  }
</svg>`
}

const constructionSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" fill="none">
  <rect width="640" height="360" rx="16" fill="#FAFAFA"/>
  <g stroke="#E4E4E7" stroke-width="1">
    <line x1="160" y1="24" x2="160" y2="336"/>
    <line x1="224" y1="24" x2="224" y2="336"/>
    <line x1="320" y1="24" x2="320" y2="336"/>
    <line x1="416" y1="24" x2="416" y2="336"/>
    <line x1="480" y1="24" x2="480" y2="336"/>
    <line x1="120" y1="60" x2="520" y2="60"/>
    <line x1="120" y1="124" x2="520" y2="124"/>
    <line x1="120" y1="180" x2="520" y2="180"/>
    <line x1="120" y1="236" x2="520" y2="236"/>
    <line x1="120" y1="300" x2="520" y2="300"/>
  </g>
  <rect x="200" y="60" width="240" height="240" rx="54" fill="#FFFFFF" stroke="#09090B" stroke-width="20"/>
  <rect x="240" y="100" width="160" height="160" rx="26" fill="none" stroke="#6366F1" stroke-dasharray="5 5" stroke-width="1.5"/>
  <circle cx="380" cy="120" r="21" fill="#F59E0B"/>
  <circle cx="380" cy="120" r="32" stroke="#D97706" stroke-dasharray="4 4" stroke-width="1.2"/>
  <g stroke="#6366F1" stroke-width="1.2">
    <line x1="200" y1="40" x2="440" y2="40"/>
    <line x1="200" y1="34" x2="200" y2="46"/>
    <line x1="440" y1="34" x2="440" y2="46"/>
    <line x1="462" y1="60" x2="462" y2="300"/>
    <line x1="456" y1="60" x2="468" y2="60"/>
    <line x1="456" y1="300" x2="468" y2="300"/>
  </g>
  <text x="320" y="32" text-anchor="middle" fill="#6366F1" font-family="Google Sans Mono, ui-monospace, monospace" font-size="11">384u · rx 88u</text>
  <text x="476" y="184" fill="#6366F1" font-family="Google Sans Mono, ui-monospace, monospace" font-size="11">1 : 1</text>
  <text x="418" y="124" fill="#B45309" font-family="Google Sans Mono, ui-monospace, monospace" font-size="11">r = 34u</text>
</svg>`

const socialSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" fill="none">
  <rect width="1200" height="630" fill="#FFFFFF"/>
  <defs>
    <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#F4F4F5" stroke-width="1"/>
    </pattern>
  </defs>
  <rect width="1200" height="630" fill="url(#grid)"/>

  <g transform="translate(88 104)">
    <g transform="scale(0.165)">${markInner({
      frameColor: "#09090B",
      fillColor: "#FFFFFF",
      dotColor: "#F59E0B",
      innerStrokeOpacity: 0.1
    })}
    </g>
    <text x="104" y="61" fill="#09090B" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="48" font-weight="600" letter-spacing="-1.6">blank</text>
  </g>

  <text x="92" y="294" fill="#09090B" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="56" font-weight="600" letter-spacing="-1.8">One Durable Object for</text>
  <text x="92" y="364" fill="#09090B" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="56" font-weight="600" letter-spacing="-1.8">parallel coding agents.</text>

  <text x="92" y="428" fill="#52525B" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="24" font-weight="400">Claimable tasks, leased execution, structured receipts, and a first-class</text>
  <text x="92" y="462" fill="#52525B" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="24" font-weight="400">Needs-you gate — with zero model calls in the Worker.</text>

  <g transform="translate(92 518)">
    <rect width="152" height="40" rx="20" fill="#FEF3C7" stroke="#FDE68A" stroke-width="1.5"/>
    <circle cx="24" cy="20" r="5" fill="#D97706"/>
    <text x="38" y="25" fill="#92400E" font-family="Google Sans Flex, Inter, system-ui, sans-serif" font-size="16" font-weight="500">Needs you</text>

    <g transform="translate(168 0)">
      <rect width="196" height="40" rx="20" fill="#ECFDF5" stroke="#A7F3D0" stroke-width="1.5"/>
      <circle cx="24" cy="20" r="5" fill="#10B981"/>
      <text x="38" y="25" fill="#065F46" font-family="Google Sans Mono, ui-monospace, monospace" font-size="15" font-weight="500">PASS · receipt</text>
    </g>

    <g transform="translate(380 0)">
      <rect width="208" height="40" rx="20" fill="#F4F4F5" stroke="#E4E4E7" stroke-width="1.5"/>
      <circle cx="24" cy="20" r="5" fill="#6366F1"/>
      <text x="38" y="25" fill="#27272A" font-family="Google Sans Mono, ui-monospace, monospace" font-size="15" font-weight="500">MCP + REST + DO</text>
    </g>
  </g>

  <text x="1108" y="544" text-anchor="end" fill="#A1A1AA" font-family="Google Sans Mono, ui-monospace, monospace" font-size="18">blank.customer0.dev</text>
</svg>`

const brandHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>blank — brand &amp; assets</title>
<meta name="description" content="Official brand guidelines, logos, color tokens, typography, and downloadable SVG/PNG assets for blank.">
<link rel="canonical" href="https://blank.customer0.dev/brand/">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wght@6..144,300..700&family=Google+Sans+Mono:wght@400;500&display=swap">
<style>
:root{
  --bg:#FFFFFF;--panel:#FAFAFA;--line:#E4E4E7;--ink:#09090B;--dim:#52525B;--faint:#A1A1AA;
  --amber:#D97706;--amber-bright:#F59E0B;--emerald:#10B981;--indigo:#6366F1;
  --sans:"Google Sans Flex","Inter",system-ui,sans-serif;
  --mono:"Google Sans Mono",ui-monospace,monospace;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:400 14px/1.6 var(--sans);-webkit-font-smoothing:antialiased}
.wrap{max-width:1040px;margin:0 auto;padding:48px 28px 92px}
header{display:flex;align-items:center;justify-content:space-between;gap:24px;padding-bottom:32px;border-bottom:1px solid var(--line);flex-wrap:wrap}
.brand-top{display:flex;align-items:center;gap:14px}
header p{margin:3px 0 0;color:var(--dim);font-size:13.5px}
nav{display:flex;gap:16px;font-size:13px}
nav a{color:var(--dim);text-decoration:none}
nav a:hover{color:var(--ink);text-decoration:underline}
h1{font-size:22px;font-weight:600;margin:0;letter-spacing:-.025em}
h2{font-size:16px;font-weight:600;margin:0 0 6px;letter-spacing:-.015em}
section{padding:42px 0;border-bottom:1px solid var(--line)}
.lede{color:var(--dim);margin:0 0 22px;max-width:66ch}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(2,1fr)}
.g3{grid-template-columns:repeat(3,1fr)}
.g4{grid-template-columns:repeat(4,1fr)}
@media(max-width:760px){.g2,.g3,.g4{grid-template-columns:1fr 1fr}}
@media(max-width:520px){.g2,.g3,.g4{grid-template-columns:1fr}}
.tile{border-radius:14px;padding:34px 24px 38px;display:grid;place-items:center;min-height:200px;position:relative;border:1px solid var(--line)}
.tile.paper{background:#FFFFFF}
.tile.mist{background:#F4F4F5}
.tile.ink{background:#09090B;border-color:#09090B}
.tile.amber{background:#FEF3C7;border-color:#FDE68A}
.tile small{position:absolute;left:14px;bottom:11px;font:400 11.5px var(--mono);color:var(--faint)}
.tile.ink small{color:#71717A}
.tile.amber small{color:#92400E}
.tile img{max-width:100%;display:block}
code{font:400 .9em var(--mono)}
.big-sw{border-radius:14px;padding:20px;min-height:132px;display:flex;flex-direction:column;justify-content:flex-end;gap:3px;border:1px solid var(--line)}
.big-sw b{font-weight:600}
.big-sw code{opacity:.8;font-size:12px}
.type .row{display:grid;grid-template-columns:170px 1fr;gap:20px;align-items:baseline;padding:14px 0;border-bottom:1px solid var(--line)}
.type .row > span{color:var(--faint);font:400 12px var(--mono)}
@media(max-width:600px){.type .row{grid-template-columns:1fr;gap:4px}}
.sizes{display:flex;align-items:flex-end;gap:28px;flex-wrap:wrap}
.sizes figure{margin:0;display:grid;gap:8px;justify-items:center}
figcaption{font:400 12px var(--mono);color:var(--faint)}
.mask{display:flex;gap:20px;flex-wrap:wrap;align-items:center}
.mask img{display:block;width:96px;height:96px}
.c{border-radius:50%}
.sq{border-radius:28%}
.rr{border-radius:18%}
.dont .tile{min-height:164px}
.dont .x{position:absolute;top:10px;right:14px;color:#DC2626;font-weight:600}
.files{width:100%;border-collapse:collapse}
.files td{padding:10px 0;border-bottom:1px solid var(--line);vertical-align:top}
.files td:first-child{width:340px;font-family:var(--mono);font-size:13px}
.files a{color:var(--ink);text-decoration:none}
.files a:hover{color:var(--amber);text-decoration:underline}
.social-preview{border-radius:14px;overflow:hidden;border:1px solid var(--line);max-width:720px}
.social-preview img{width:100%;display:block}
</style>
</head>
<body>
<div class="wrap">
<header>
  <div class="brand-top">
    <img src="blank-mark.svg" width="38" height="38" alt="blank mark">
    <div>
      <h1>blank brand</h1>
      <p>Clean slate by default. Amber only when it needs you.</p>
    </div>
  </div>
  <nav>
    <a href="/">← Back to board</a>
    <a href="/docs">Docs</a>
    <a href="/llms.txt">llms.txt</a>
    <a href="https://github.com/acoyfellow/blank">GitHub</a>
  </nav>
</header>

<section>
  <h2>Mark</h2>
  <p class="lede">The blank mark is a 1:1 rounded architectural frame enclosing open negative space, paired with a single amber signal dot at the upper right. It starts blank, drains to blank, and only lights up when a human decision is needed.</p>
  <div class="grid g4">
    <div class="tile paper"><img src="blank-mark.svg" width="112" alt="blank mark on paper"><small>light · primary</small></div>
    <div class="tile ink"><img src="blank-mark-dark.svg" width="112" alt="blank mark on ink"><small>dark · primary</small></div>
    <div class="tile mist"><img src="blank-mark-solid-dark.svg" width="112" alt="blank solid dark mark"><small>solid · dark tile</small></div>
    <div class="tile ink"><img src="blank-mark-solid-light.svg" width="112" alt="blank solid light mark"><small>solid · light tile</small></div>
  </div>
</section>

<section>
  <h2>Monochrome</h2>
  <p class="lede">Use monochrome marks when printing in single ink, inside low-contrast chrome, or when color competes with live status indicators.</p>
  <div class="grid g3">
    <div class="tile paper"><img src="blank-mark-bw-dark.svg" width="96" alt="monochrome dark"><small>bw · dark ink</small></div>
    <div class="tile ink"><img src="blank-mark-bw-light.svg" width="96" alt="monochrome light"><small>bw · light ink</small></div>
    <div class="tile amber"><img src="blank-mark-bw-dark.svg" width="96" alt="monochrome on amber"><small>bw · on amber</small></div>
  </div>
</section>

<section>
  <h2>Wordmark &amp; lockup</h2>
  <p class="lede">Always lowercase <code>blank</code>, set in Google Sans Flex Semibold with tight negative tracking (<code>-0.025em</code>).</p>
  <div class="grid g2">
    <div class="tile paper"><img src="blank-wordmark-light.svg" width="260" alt="blank wordmark light"><small>wordmark · light</small></div>
    <div class="tile ink"><img src="blank-wordmark-dark.svg" width="260" alt="blank wordmark dark"><small>wordmark · dark</small></div>
    <div class="tile paper"><img src="blank-lockup-light.svg" width="360" alt="blank lockup light"><small>lockup · light</small></div>
    <div class="tile ink"><img src="blank-lockup-dark.svg" width="360" alt="blank lockup dark"><small>lockup · dark</small></div>
  </div>
</section>

<section>
  <h2>Construction</h2>
  <p class="lede">Built on a 512×512 unit grid: 384u outer frame (34u stroke, 88u radius), 256u inner guide, and a 34u signal dot anchored at (352, 160). Keep at least 25% of the mark's width as clearspace on all sides.</p>
  <div class="tile paper" style="padding:20px"><img src="construction.svg" alt="blank construction grid" style="max-width:640px;width:100%"></div>
</section>

<section>
  <h2>Color</h2>
  <p class="lede">Paper and ink carry 95% of the surface. Color is reserved strictly for live state: amber for human decisions, emerald for verified receipts, indigo for active agent work.</p>
  <div class="grid g4">
    <div class="big-sw" style="background:#09090B;color:#FFFFFF;border-color:#09090B"><b>Ink</b><code>#09090B</code></div>
    <div class="big-sw" style="background:#FFFFFF;color:#09090B"><b>Paper</b><code>#FFFFFF</code></div>
    <div class="big-sw" style="background:#F4F4F5;color:#09090B"><b>Mist</b><code>#F4F4F5</code></div>
    <div class="big-sw" style="background:#E4E4E7;color:#09090B"><b>Line</b><code>#E4E4E7</code></div>
    <div class="big-sw" style="background:#F59E0B;color:#09090B;border-color:#F59E0B"><b>Needs you</b><code>#F59E0B / #D97706</code></div>
    <div class="big-sw" style="background:#10B981;color:#FFFFFF;border-color:#10B981"><b>Receipt pass</b><code>#10B981</code></div>
    <div class="big-sw" style="background:#6366F1;color:#FFFFFF;border-color:#6366F1"><b>Agent working</b><code>#6366F1</code></div>
    <div class="big-sw" style="background:#71717A;color:#FFFFFF;border-color:#71717A"><b>Muted</b><code>#71717A</code></div>
  </div>
</section>

<section>
  <h2>Typography</h2>
  <p class="lede">Sans for human prose and task titles; mono for event cursors, commits, model IDs, and labels.</p>
  <div class="type">
    <div class="row"><span>Display · 600</span><div style="font-size:32px;font-weight:600;letter-spacing:-.025em">One Durable Object for parallel coding agents.</div></div>
    <div class="row"><span>Heading · 600</span><div style="font-size:18px;font-weight:600;letter-spacing:-.015em">Choose edge cache TTL for /v1/search</div></div>
    <div class="row"><span>Body · 400</span><div style="font-size:14px;color:var(--dim)">Agents claim ready tasks with a lease, ask when blocked, and close with a verified receipt.</div></div>
    <div class="row"><span>Mono · 400</span><div style="font-family:var(--mono);font-size:13px;color:var(--dim)">#42 · c11b72d · role=build · gemini-4-neon · PASS</div></div>
  </div>
</section>

<section>
  <h2>App icons &amp; scale</h2>
  <p class="lede">Legible from 16px browser tabs up to 512px PWA install tiles and Android/iOS maskable crops.</p>
  <div class="sizes" style="margin-bottom:28px">
    <figure><img src="png/favicon-16.png" width="16" height="16" alt="16px"><figcaption>16px</figcaption></figure>
    <figure><img src="png/favicon-32.png" width="32" height="32" alt="32px"><figcaption>32px</figcaption></figure>
    <figure><img src="blank-icon.svg" width="64" height="64" alt="64px"><figcaption>64px</figcaption></figure>
    <figure><img src="png/icon-192.png" width="96" height="96" alt="192px"><figcaption>192px</figcaption></figure>
    <figure><img src="blank-icon-light.svg" width="96" height="96" alt="light icon"><figcaption>light tile</figcaption></figure>
  </div>
  <div class="mask">
    <figure><img class="c" src="png/maskable-512.png" alt="circle mask"><figcaption>circle</figcaption></figure>
    <figure><img class="sq" src="png/maskable-512.png" alt="squircle mask"><figcaption>squircle</figcaption></figure>
    <figure><img class="rr" src="png/maskable-512.png" alt="rounded mask"><figcaption>rounded</figcaption></figure>
  </div>
</section>

<section>
  <h2>Social card</h2>
  <p class="lede">1200×630 Open Graph and Twitter card served at <code>/og.png</code> and <code>/brand/png/blank-social.png</code>.</p>
  <div class="social-preview"><img src="png/blank-social.png" alt="blank Open Graph social card"></div>
</section>

<section class="dont">
  <h2>Don't</h2>
  <p class="lede">Keep the geometry square, quiet, and legible.</p>
  <div class="grid g3">
    <div class="tile paper"><span class="x">✕</span><img src="blank-mark.svg" width="96" style="transform:rotate(18deg)" alt=""><small>rotate off axis</small></div>
    <div class="tile paper"><span class="x">✕</span><img src="blank-mark.svg" width="96" style="transform:scaleX(1.35)" alt=""><small>stretch proportions</small></div>
    <div class="tile amber"><span class="x">✕</span><img src="blank-mark.svg" width="96" alt=""><small>amber dot on amber</small></div>
  </div>
</section>

<section>
  <h2>Files</h2>
  <p class="lede">All brand and PWA assets live in <code>client/public/brand/</code>. Run <code>node scripts/build-brand.mjs</code> to regenerate.</p>
  <table class="files">
    <tr><td><a href="blank-mark.svg" download>blank-mark.svg</a> · <a href="png/blank-mark-512.png" download>512 png</a></td><td>Primary mark for light surfaces</td></tr>
    <tr><td><a href="blank-mark-dark.svg" download>blank-mark-dark.svg</a></td><td>Primary mark for dark surfaces</td></tr>
    <tr><td><a href="blank-mark-mono.svg" download>blank-mark-mono.svg</a></td><td>Single-color monochrome mark (<code>currentColor</code>)</td></tr>
    <tr><td><a href="blank-mark-bw-dark.svg" download>blank-mark-bw-dark.svg</a> · <a href="blank-mark-bw-light.svg" download>light</a></td><td>Pure ink and pure paper monochrome marks</td></tr>
    <tr><td><a href="blank-mark-solid-dark.svg" download>blank-mark-solid-dark.svg</a> · <a href="blank-mark-solid-light.svg" download>light</a></td><td>Inverted solid tile marks</td></tr>
    <tr><td><a href="blank-wordmark-light.svg" download>blank-wordmark-light.svg</a> · <a href="blank-wordmark-dark.svg" download>dark</a></td><td>Mark + wordmark lockup</td></tr>
    <tr><td><a href="blank-lockup-light.svg" download>blank-lockup-light.svg</a> · <a href="blank-lockup-dark.svg" download>dark</a></td><td>Mark, wordmark, and tagline</td></tr>
    <tr><td><a href="blank-icon.svg" download>blank-icon.svg</a> · <a href="blank-icon-light.svg" download>light</a> · <a href="png/icon-512.png" download>512 png</a></td><td>PWA app icons (192px &amp; 512px)</td></tr>
    <tr><td><a href="blank-icon-maskable.svg" download>blank-icon-maskable.svg</a> · <a href="png/maskable-512.png" download>512 png</a></td><td>Android / iOS safe-zone maskable icon</td></tr>
    <tr><td><a href="blank-favicon.svg" download>blank-favicon.svg</a> · <a href="png/favicon-32.png" download>32</a> · <a href="png/favicon-16.png" download>16</a></td><td>Simplified browser tab favicons</td></tr>
    <tr><td><a href="blank-social.svg" download>blank-social.svg</a> · <a href="png/blank-social.png" download>png</a></td><td>1200×630 Open Graph social card</td></tr>
    <tr><td><a href="construction.svg" download>construction.svg</a></td><td>Mark geometry and clearspace grid</td></tr>
    <tr><td><a href="tokens.json" download>tokens.json</a></td><td>Color and typography tokens (JSON)</td></tr>
  </table>
</section>
</div>
</body>
</html>
`

const webmanifest = {
  name: "blank — One Durable Object for parallel coding agents",
  short_name: "blank",
  description:
    "Cloudflare-native agent job board and ordered message log with leased claims, structured receipts, and a Needs-you gate.",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#FFFFFF",
  theme_color: "#09090B",
  icons: [
    {
      src: "/brand/png/icon-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "any"
    },
    {
      src: "/brand/png/icon-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any"
    },
    {
      src: "/brand/png/maskable-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable"
    }
  ]
}

const SITE_ORIGIN = TOKENS.url

const robotsTxt = [
  "User-agent: *",
  "Allow: /",
  "",
  `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
  ""
].join("\n")

const SITEMAP_PATHS = [
  ["/", "weekly", "1.0"],
  ["/docs", "weekly", "0.8"],
  ["/docs/how-it-works", "weekly", "0.7"],
  ["/docs/mcp", "weekly", "0.7"],
  ["/docs/limits", "weekly", "0.6"],
  ["/brand/", "monthly", "0.6"],
  ["/llms.txt", "weekly", "0.5"]
]

const sitemapXml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...SITEMAP_PATHS.map(
    ([path, freq, prio]) =>
      `  <url>\n    <loc>${SITE_ORIGIN}${path}</loc>\n    <changefreq>${freq}</changefreq>\n    <priority>${prio}</priority>\n  </url>`
  ),
  "</urlset>",
  ""
].join("\n")

const swJs = `const CACHE = "blank-static-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll([
          "/",
          "/favicon.svg",
          "/site.webmanifest",
          "/brand/blank-mark.svg"
        ])
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname === "/mcp"
  ) {
    return;
  }
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
`

const brandFiles = [
  [
    "blank-mark.svg",
    markSvg({ frameColor: "#09090B", fillColor: "#FFFFFF", dotColor: "#F59E0B" })
  ],
  [
    "blank-mark-dark.svg",
    markSvg({ frameColor: "#FAFAFA", fillColor: "#09090B", dotColor: "#F59E0B", innerStrokeOpacity: 0.14 })
  ],
  [
    "blank-mark-mono.svg",
    markSvg({ frameColor: "currentColor", fillColor: "none", dotColor: "currentColor" })
  ],
  [
    "blank-mark-bw-dark.svg",
    markSvg({ frameColor: "#09090B", fillColor: "none", dotColor: "#09090B" })
  ],
  [
    "blank-mark-bw-light.svg",
    markSvg({ frameColor: "#FAFAFA", fillColor: "none", dotColor: "#FAFAFA", innerStrokeOpacity: 0.14 })
  ],
  [
    "blank-mark-solid-dark.svg",
    markSolidSvg({ bgColor: "#09090B", frameColor: "#FFFFFF", dotColor: "#F59E0B" })
  ],
  [
    "blank-mark-solid-light.svg",
    markSolidSvg({ bgColor: "#FFFFFF", frameColor: "#09090B", dotColor: "#F59E0B" })
  ],
  ["blank-wordmark-light.svg", wordmarkSvg({ theme: "light" })],
  ["blank-wordmark-dark.svg", wordmarkSvg({ theme: "dark" })],
  ["blank-wordmark-mono.svg", wordmarkSvg({ theme: "light", mono: true })],
  ["blank-lockup-light.svg", wordmarkSvg({ theme: "light", tagline: true })],
  ["blank-lockup-dark.svg", wordmarkSvg({ theme: "dark", tagline: true })],
  [
    "blank-icon.svg",
    appIconSvg({ bgColor: "#09090B", frameColor: "#FFFFFF", dotColor: "#F59E0B", rx: 112, scale: 0.76 })
  ],
  [
    "blank-icon-light.svg",
    appIconSvg({ bgColor: "#FFFFFF", frameColor: "#09090B", dotColor: "#F59E0B", rx: 112, scale: 0.76 })
  ],
  [
    "blank-icon-maskable.svg",
    appIconSvg({ bgColor: "#09090B", frameColor: "#FFFFFF", dotColor: "#F59E0B", rx: 0, scale: 0.64 })
  ],
  ["blank-favicon.svg", faviconSvg()],
  ["blank-social.svg", socialSvg()],
  ["construction.svg", constructionSvg()],
  ["tokens.json", `${JSON.stringify(TOKENS, null, 2)}\n`],
  ["index.html", brandHtml]
]

for (const [name, content] of brandFiles) {
  writeFileSync(join(OUT, name), content)
}

writeFileSync(join(PUBLIC, "favicon.svg"), faviconSvg())
writeFileSync(join(PUBLIC, "site.webmanifest"), `${JSON.stringify(webmanifest, null, 2)}\n`)
writeFileSync(join(PUBLIC, "robots.txt"), robotsTxt)
writeFileSync(join(PUBLIC, "sitemap.xml"), sitemapXml)
writeFileSync(join(PUBLIC, "sw.js"), swJs)

const require = createRequire(import.meta.url)
let chromium = null
for (const candidate of [
  "playwright-core",
  join(process.env.HOME ?? "", "cloudflare/porch/node_modules/playwright-core")
]) {
  try {
    chromium = require(candidate).chromium
    break
  } catch {}
}

if (!chromium) {
  console.log(`Generated ${brandFiles.length} SVG/HTML brand files (skipped PNG render: playwright-core not found).`)
  process.exit(0)
}

const browser = await chromium.launch({
  executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true
})

const renderSvgToPng = async (svgText, width, height, outPath, transparent = false) => {
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 1
  })
  await page.setContent(
    `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wght@6..144,400..700&family=Google+Sans+Mono:wght@400;500&display=swap"><style>html,body{margin:0;padding:0;width:${width}px;height:${height}px;overflow:hidden;background:${transparent ? "transparent" : "#FFFFFF"}}svg{display:block;width:${width}px;height:${height}px}</style></head><body>${svgText}</body></html>`,
    { waitUntil: "networkidle" }
  )
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: outPath, omitBackground: transparent })
  await page.close()
}

const byName = Object.fromEntries(brandFiles)

await renderSvgToPng(byName["blank-mark.svg"], 512, 512, join(PNG_DIR, "blank-mark-512.png"), true)
await renderSvgToPng(byName["blank-social.svg"], 1200, 630, join(PNG_DIR, "blank-social.png"), false)
await renderSvgToPng(byName["blank-icon.svg"], 512, 512, join(PNG_DIR, "icon-512.png"), true)
await renderSvgToPng(byName["blank-icon.svg"], 192, 192, join(PNG_DIR, "icon-192.png"), true)
await renderSvgToPng(byName["blank-icon.svg"], 180, 180, join(PNG_DIR, "apple-touch-icon.png"), false)
await renderSvgToPng(byName["blank-icon-maskable.svg"], 512, 512, join(PNG_DIR, "maskable-512.png"), false)
await renderSvgToPng(byName["blank-favicon.svg"], 32, 32, join(PNG_DIR, "favicon-32.png"), true)
await renderSvgToPng(byName["blank-favicon.svg"], 16, 16, join(PNG_DIR, "favicon-16.png"), true)

await browser.close()

copyFileSync(join(PNG_DIR, "apple-touch-icon.png"), join(PUBLIC, "apple-touch-icon.png"))
copyFileSync(join(PNG_DIR, "blank-social.png"), join(PUBLIC, "og.png"))

console.log(`Generated ${brandFiles.length} brand assets + 8 PNGs + PWA/SEO root files in ${PUBLIC}`)
