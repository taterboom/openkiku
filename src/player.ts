#!/usr/bin/env bun
import { existsSync } from "fs"
import { BoxRenderable, createCliRenderer, TextRenderable, t, green, yellow, cyan, dim, bold, type StyledText } from "@opentui/core"
import { Mpv } from "./mpv"
import { clearPosition, getPosition, positionKey, savePosition } from "./positions"

const SEEK_STEP = 10
const SPEED_STEP = 0.25
// Resume: don't bother resuming positions under RESUME_MIN seconds, and treat
// anything within RESUME_END_MARGIN of the end as "finished" (start over).
const RESUME_MIN = 5
const RESUME_END_MARGIN = 10
const POSITION_SAVE_MS = 5000
const STATUS_ROWS = 2
const LOG_ROWS = 5
const HELP_ROWS = 3

function fmt(s: number | null): string {
  if (s == null || !Number.isFinite(s) || s < 0) return "--:--"
  const m = Math.floor(s / 60)
  const ss = String(Math.floor(s % 60)).padStart(2, "0")
  return `${m}:${ss}`
}

function clamp(x: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, x))
}

function truncate(str: string, max: number): string {
  if (str.length <= max) return str
  return str.slice(0, max - 1) + "…"
}

function isUrlLike(src: string): boolean {
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(src)
}

const ri = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo))
const pick = <T>(arr: T[]) => arr[ri(0, arr.length)]

const COMPONENTS = ["AudioPlayer","useTrack","PlayerContext","TrackList","Controls","ProgressBar","useSeek","useSpeed","WaveformCanvas","TimelineBar"]
const ROUTES     = ["/api/track","/api/playlist","/_next/data/build-id/index.json","/api/stream","/api/user/settings","/api/media/metadata"]
const HOOKS      = ["useAudioSource","usePlaybackState","useABLoop","useKeyBindings","useMediaSession","useWaveform"]
const PAGES      = ["layout","loading","error","not-found","(player)/page","(settings)/page"]

function makeFakeLog(style: number): StyledText {
  const ms = ri(80, 2400)
  const kb = ri(12, 980)
  const now = new Date()
  const ts = `${String(now.getHours()).padStart(2,"0")}:${String(now.getMinutes()).padStart(2,"0")}:${String(now.getSeconds()).padStart(2,"0")}`
  const comp = pick(COMPONENTS)
  const hook = pick(HOOKS)
  const page = pick(PAGES)

  if (style === 0) {
    return pick<StyledText>([
      t`${dim(ts)} ${cyan("[vite]")} hmr update ${dim("/src/components/"+comp+".tsx")} ${dim("("+kb+"kb)")}`,
      t`${dim(ts)} ${cyan("[vite]")} hmr update ${dim("/src/hooks/"+hook+".ts")} ${dim("("+kb+"kb)")}`,
      t`${dim(ts)} ${cyan("[vite]")} ✓ ${ri(2,8)} modules transformed. ${dim("rendering chunks...")}`,
      t`${dim(ts)} ${cyan("[vite]")} page reload ${dim("/src/App.tsx")} ${yellow("(full-reload)")}`,
      t`${dim(ts)} ${cyan("[vite]")} invalidate ${dim("/src/store/"+comp+"Slice.ts")} ${dim("→ "+ri(1,3)+" dependents")}`,
      t`${dim(ts)} ${cyan("[vite:ts]")} ${dim("type-checked "+ri(4,20)+" files in "+ms+"ms")}`,
    ])
  } else if (style === 1) {
    return pick<StyledText>([
      t` ${green("✓")} compiled ${dim("/app/"+page)} in ${ms}ms ${dim("("+ri(120,600)+" modules)")}`,
      t` ${dim("○")} Compiling ${dim("/app/"+page)} ${dim("("+ri(80,400)+" modules)")} ...`,
      t` ${dim("GET "+pick(ROUTES)+" 200 in "+ri(5,120)+"ms")}`,
      t` ${dim("POST /api/data 201 in "+ri(20,300)+"ms")}`,
      t` ${green("✓")} compiled ${bold("client")} and ${bold("server")} in ${ms}ms ${dim("("+ri(200,800)+" modules)")}`,
      t` ${yellow("▲")} ${dim("/app/"+page)} ${yellow("("+(ri(80,300)/10).toFixed(1)+" kB)")} ${dim("exceeded size limit")}`,
    ])
  } else {
    return pick<StyledText>([
      t`${green("event")} - compiled ${bold("client")} successfully in ${ms} ms ${dim("("+ri(200,800)+" modules)")}`,
      t`${dim("[HMR] Updated "+ri(1,5)+" modules, "+ri(0,2)+" errors")}`,
      t`${dim("[HMR] Waiting for update signal from WDS...")}`,
      t`${yellow("warn")}  - ${dim("./src/components/"+comp+".tsx")} ${yellow("TS2345")}: Argument of type 'string' is not assignable`,
      t`${green("event")} - build page: ${dim("/app/player")}  ${dim("size: "+(ri(40,200)/10).toFixed(1)+" kB ("+ms+" ms)")}`,
      t`${dim("[webpack.Progress]")} ${ri(70,99)}% ${dim("sealing chunk graph")}`,
    ])
  }
}

function initFakeLogs(
  style: number,
  nodes: TextRenderable[],
  initialVisible: boolean,
  onVisibilityChange: (visible: boolean) => void,
): () => void {
  const count = ri(3, 6)
  const lines = Array.from({ length: count }, () => makeFakeLog(style))
  let visible = initialVisible
  const show = () => nodes.forEach((n, i) => { n.content = i < count ? lines[i] : "" })
  const hide = () => nodes.forEach(n => { n.content = "" })
  const apply = () => {
    visible ? show() : hide()
    onVisibilityChange(visible)
  }
  apply()
  return () => { visible = !visible; apply() }
}


const state = {
  src: "",
  track: "",
  time: 0,
  duration: 0,
  speed: 1.0,
  paused: true,
  markA: null as number | null,
  markB: null as number | null,
  loopOn: false,
  repeat: true,
  loaded: false,
}

async function main() {
  const args = process.argv.slice(2)
  const useFake = args.includes("-f")
  // Only one source is accepted, so several positional args mean an unquoted
  // path with spaces that the shell split apart — glue it back together.
  const initialSrc = args.filter(a => !a.startsWith("-")).join(" ") || undefined

  const mpv = new Mpv()
  try {
    await mpv.start()
  } catch (e: any) {
    console.error(`Error: ${e.message}`)
    console.error("Install mpv:")
    console.error("  macOS:   brew install mpv")
    console.error("  Windows: winget install mpv")
    console.error("  Linux:   sudo apt install mpv")
    process.exit(1)
  }

  const fakeStyle = useFake ? ri(0, 3) : -1

  // ── renderer ────────────────────────────────────────────────────────────────

  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    targetFps: 10,
  })

  // ── layout ──────────────────────────────────────────────────────────────────

  const wrap = new BoxRenderable(renderer, {
    flexDirection: "column",
    paddingLeft: 2,
    width: "100%",
    height: "100%",
    overflow: "hidden",
  })
  renderer.root.add(wrap)

  const statusBox = new BoxRenderable(renderer, {
    flexDirection: "column",
    height: STATUS_ROWS,
    minHeight: STATUS_ROWS,
    flexShrink: 0,
    width: "100%",
    overflow: "hidden",
  })
  wrap.add(statusBox)

  const tLine1 = new TextRenderable(renderer, { content: "—", height: 1, flexShrink: 0 })
  const tLine2 = new TextRenderable(renderer, { content: "", height: 1, flexShrink: 0 })
  statusBox.add(tLine1)
  statusBox.add(tLine2)

  // Kept short (one row each, no wrapping) so a narrow terminal truncates line
  // ends instead of wrapping and pushing whole lines out of the help box.
  const HELP = [
    `[space] play/pause  [a/d ←→] ±${SEEK_STEP}s (⇧/⌥ wrap)  [w/s ↑↓] speed`,
    `[q] mark A  [e] mark B  [f] A-B loop on/off  [r] replay  [x] clear`,
    `[z] restart  [p] repeat  [h] hide  [Ctrl+C] quit`,
  ].join("\n")
  const logBox = new BoxRenderable(renderer, {
    flexDirection: "column",
    height: 0,
    flexShrink: 1,
    visible: false,
    overflow: "hidden",
  })
  wrap.add(logBox)
  const tLogs = [0, 1, 2, 3, 4].map(() => new TextRenderable(renderer, { content: "", fg: "#555555", height: 1 }))
  tLogs.forEach(n => logBox.add(n))

  const tHelp = new TextRenderable(renderer, {
    content: "",
    height: HELP_ROWS,
    flexShrink: 0,
    visible: false,
    overflow: "hidden",
    wrapMode: "none",
  })
  wrap.add(tHelp)

  // ── update ──────────────────────────────────────────────────────────────────

  let helpVisible = false
  let fakeLogsVisible = useFake

  function applyLayout() {
    const rows = Math.max(1, renderer.height || process.stdout.rows || 24)
    const statusRows = rows >= STATUS_ROWS ? STATUS_ROWS : 1
    const paddingTop = rows >= 4 ? 1 : 0
    const paddingBottom = rows >= 8 ? 1 : 0

    wrap.paddingTop = paddingTop
    wrap.paddingBottom = paddingBottom
    wrap.gap = rows >= 5 ? 1 : 0

    statusBox.height = statusRows
    statusBox.minHeight = statusRows
    tLine2.visible = statusRows >= STATUS_ROWS

    let optionalRows = Math.max(0, rows - paddingTop - paddingBottom - statusRows)
    const requestedOptionalCount = Number(fakeLogsVisible) + Number(helpVisible)
    const gapRows = (rows >= 5 ? 1 : 0) * requestedOptionalCount
    if (optionalRows - gapRows >= requestedOptionalCount) {
      optionalRows -= gapRows
    } else {
      wrap.gap = 0
    }

    const helpRows = helpVisible && optionalRows > 0 ? Math.min(HELP_ROWS, optionalRows) : 0
    optionalRows -= helpRows

    const logRows = fakeLogsVisible && optionalRows > 0 ? Math.min(LOG_ROWS, optionalRows) : 0

    logBox.visible = logRows > 0
    logBox.height = logRows
    tHelp.visible = helpRows > 0
    tHelp.height = helpRows
  }

  const toggleFakeLogs = initFakeLogs(fakeStyle, tLogs, useFake, (visible) => {
    fakeLogsVisible = visible
    applyLayout()
  })

  function fmtAB(t: number | null) { return t != null ? fmt(t) : "_" }

  let flashTimer: ReturnType<typeof setTimeout> | null = null

  function update() {
    applyLayout()
    const cols = renderer.width || process.stdout.columns || 80
    const durStr = fmt(state.duration)
    const maxTrack = Math.max(8, cols - durStr.length - 4)
    tLine1.content = `${truncate(state.track || "—", maxTrack)}  ${durStr}`
    if (!flashTimer) {
      const abStr = `[${fmtAB(state.markA)},${fmtAB(state.markB)}]`
      const timeStr = state.paused ? dim(fmt(state.time)) : fmt(state.time)
      tLine2.content = t`${state.speed.toFixed(2)}x  ${state.repeat ? "∞" : "1"}  ${state.loopOn ? green(abStr) : dim(abStr)}  ${timeStr}`
    }
  }

  renderer.on("resize", () => update())

  function flash(msg: string, duration = 2000) {
    if (flashTimer) clearTimeout(flashTimer)
    tLine2.content = msg
    flashTimer = setTimeout(() => { flashTimer = null; update() }, duration)
  }

  function exitABLoop(): void {
    state.loopOn = false
  }

  const safeCmd = async (fn: () => Promise<any>) => {
    try { await fn() } catch {}
  }

  // Seeking with ±SEEK_STEP. We use absolute *exact* seeks (computed from the
  // displayed time) instead of mpv relative seeks: relative seeks land on
  // keyframes, so -10 from 0:20 would settle around 0:09 and flicker. Absolute
  // exact seeks land precisely, so 0:00 → 0:10 → 0:20 → 0:10 is deterministic.
  //
  // `wrap` only changes behaviour at the boundaries. Plain a/d clamp at 0 and
  // the end (so a back-seek at 0:00 simply stays at 0:00 — no accidental jump).
  // Holding a modifier (Shift / Alt·Option / Cmd) sets `wrap`, which makes a
  // boundary-crossing seek jump to the opposite end instead of clamping.
  async function seekRelative(delta: number, wrap: boolean): Promise<void> {
    if (!state.loaded) return
    const dur = state.duration
    const hasDur = Number.isFinite(dur) && dur > 0
    const endPos = hasDur ? Math.max(0, dur - 0.1) : 0
    let target = state.time + delta

    if (delta < 0 && target <= 0) {
      target = wrap && hasDur ? endPos : 0          // back past start
    } else if (delta > 0 && hasDur && target >= dur) {
      target = wrap ? 0 : endPos                    // forward past end
    } else {
      target = hasDur ? clamp(target, 0, dur) : Math.max(0, target)
    }

    state.time = target
    update()
    await safeCmd(() => mpv.cmd("seek", target, "absolute+exact"))
  }

  function bothMarked(): boolean {
    return state.markA != null && state.markB != null
  }

  // ── resume position ─────────────────────────────────────────────────────────

  function currentPositionKey(): string | null {
    return state.src ? positionKey(state.src, isUrlLike(state.src)) : null
  }

  // Persist the current position so the next session resumes here. Positions
  // near the very start or the very end are cleared instead — a track that was
  // barely started or (nearly) finished should start from the top next time.
  function persistPosition(): void {
    const key = currentPositionKey()
    if (!key || !state.loaded) return
    const nearEnd = state.duration > 0 && state.time >= state.duration - RESUME_END_MARGIN
    if (nearEnd || state.time < RESUME_MIN) clearPosition(key)
    else savePosition(key, state.time)
  }

  // When the A-B interval becomes fully closed (both ends marked), start
  // looping that segment immediately: jump back to A and resume playback.
  // Re-marking an end of an already-closed interval only moves that end and
  // leaves the loop on/off state alone.
  async function startABLoopPlayback(): Promise<void> {
    state.loopOn = true
    await safeCmd(() => mpv.cmd("seek", state.markA!, "absolute"))
    if (state.paused) await safeCmd(() => mpv.set("pause", false))
  }

  // ── mpv observers ───────────────────────────────────────────────────────────

  let lastPositionSave = 0

  mpv.observe("playback-time", (t: number | null) => {
    state.time = t ?? 0
    if (state.loopOn && state.markA != null && state.markB != null && state.time >= state.markB) {
      mpv.cmd("seek", state.markA, "absolute").catch(() => {})
    }
    const now = Date.now()
    if (state.loaded && !state.paused && now - lastPositionSave >= POSITION_SAVE_MS) {
      lastPositionSave = now
      persistPosition()
    }
    update()
  })

  mpv.observe("duration", (d: number | null) => {
    state.duration = d ?? 0
    update()
  })

  mpv.observe("pause", (p: boolean | null) => {
    state.paused = p ?? true
    if (state.paused) persistPosition()
    update()
  })

  mpv.observe("speed", (sp: number | null) => {
    state.speed = sp ?? 1.0
    update()
  })

  mpv.observe("idle-active", (idle: boolean | null) => {
    if (idle && state.loaded && !state.repeat) {
      const key = currentPositionKey()
      if (key) clearPosition(key)
      state.loaded = false
      state.time = 0
      state.paused = true
      exitABLoop()
      update()
    }
  })

  async function applyRepeat(): Promise<void> {
    await mpv.set("loop-file", state.repeat ? "inf" : "no")
  }

  function setLoadFailed(src: string): void {
    state.src = src
    state.track = src.split(/[/\\]/).pop() || src
    state.time = 0
    state.duration = 0
    state.loaded = false
    state.paused = true
    exitABLoop()
    update()
  }

  function waitForLoad(src: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      let settled = false
      let unsubLoaded = () => {}
      let unsubEnd = () => {}
      const done = (err?: Error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        unsubLoaded()
        unsubEnd()
        err ? reject(err) : resolve()
      }
      const timer = setTimeout(() => done(new Error(`Timed out loading: ${src}`)), 8000)

      unsubLoaded = mpv.onEvent("file-loaded", () => done())
      unsubEnd = mpv.onEvent("end-file", (msg: any) => {
        if (msg.reason === "error" || msg.error) {
          const detail = msg.error ? ` (${msg.error})` : ""
          done(new Error(`Failed to load: ${src}${detail}`))
        }
      })
    })
  }

  // ── load ────────────────────────────────────────────────────────────────────

  async function load(src: string, startAt?: number) {
    src = src.trim()
    if (!src) return
    if (!isUrlLike(src) && !existsSync(src)) {
      setLoadFailed(src)
      flash(`File not found: ${src}`)
      return
    }

    const isReload = src === state.src
    if (!isReload) persistPosition()

    // No explicit start point → resume from where this file was left last time.
    let resumedFrom: number | null = null
    if (startAt == null) {
      const saved = getPosition(positionKey(src, isUrlLike(src)))
      if (saved != null && saved >= RESUME_MIN) {
        startAt = saved
        resumedFrom = saved
      }
    }

    const loaded = waitForLoad(src)

    try {
      await mpv.cmd("loadfile", src, "replace")
      await loaded
      if (startAt != null) {
        await mpv.cmd("seek", startAt, "absolute")
        state.time = startAt
      }
      state.src = src
      state.track = src.split(/[/\\]/).pop() || src
      if (!isReload) {
        state.markA = null
        state.markB = null
        state.loopOn = false
      }
      state.loaded = true
      await mpv.set("pause", false)
      update()
      if (resumedFrom != null) flash(`Resumed at ${fmt(resumedFrom)}  ([z] restart)`)
    } catch (e: any) {
      setLoadFailed(src)
      flash(e?.message || "Failed to load — check path/URL")
    }
  }

  try { await applyRepeat() } catch {}
  if (initialSrc) await load(initialSrc)

  // ── key input ───────────────────────────────────────────────────────────────

  const cleanup = async () => {
    persistPosition()
    await mpv.quit()
    renderer.destroy()
    process.exit(0)
  }

  process.on("SIGINT", cleanup)
  process.on("SIGTERM", cleanup)

  // Arrow keys mirror the w/s/a/d controls.
  const ARROW_ALIAS: Record<string, string> = { up: "w", down: "s", left: "a", right: "d" }

  renderer.keyInput.on("keypress", async (key: any) => {
    const rawKey = key.name?.toLowerCase()

    if (key.ctrl && rawKey === "c") { await cleanup(); return }
    if (rawKey === "\\" || key.sequence === "、" || rawKey === "、") { toggleFakeLogs(); return }

    const k = ARROW_ALIAS[rawKey] ?? rawKey
    // Shift / Alt·Option / Cmd held → wrap past the boundary. (Note: Cmd is
    // usually intercepted by the terminal on macOS and may not reach us; Shift
    // and Alt/Option are the reliable triggers.)
    const wrap = !!(key.shift || key.meta || key.option || key.super)

    switch (k) {
      case "space":
        if (!state.loaded && state.src) { await load(state.src); return }
        if (!state.loaded) { flash("Usage: bun src/player.ts <file-or-url>"); return }
        await safeCmd(() => mpv.set("pause", !state.paused))
        break

      case "a":
        await seekRelative(-SEEK_STEP, wrap)
        break

      case "d":
        await seekRelative(SEEK_STEP, wrap)
        break

      case "w":
        await mpv.set("speed", clamp(Math.round((state.speed + SPEED_STEP) * 100) / 100, 0.25, 3.0))
        break

      case "s":
        await mpv.set("speed", clamp(Math.round((state.speed - SPEED_STEP) * 100) / 100, 0.25, 3.0))
        break

      case "q": {
        if (!state.loaded) return
        const wasBoth = bothMarked()
        state.markA = state.time
        if (state.markB != null && state.markB <= state.markA) {
          state.markB = null
          exitABLoop()
        }
        if (!wasBoth && bothMarked()) await startABLoopPlayback()
        update()
        break
      }

      case "e": {
        if (!state.loaded) return
        if (state.markA == null) { flash("Set A first"); return }
        if (state.time <= state.markA) { flash("B must be after A"); return }
        const wasBoth = bothMarked()
        state.markB = state.time
        if (!wasBoth && bothMarked()) await startABLoopPlayback()
        update()
        break
      }

      case "z":
        exitABLoop()
        if (!state.loaded && state.src) { await load(state.src); return }
        if (!state.loaded) { flash("Usage: bun src/player.ts <file-or-url>"); return }
        state.time = 0
        update()
        await safeCmd(() => mpv.cmd("seek", 0, "absolute"))
        if (state.paused) await safeCmd(() => mpv.set("pause", false))
        break

      case "r": {
        const target = state.markA ?? 0
        if (!state.loaded && state.src) { await load(state.src, target || undefined); return }
        await safeCmd(() => mpv.cmd("seek", target, "absolute"))
        if (state.paused) await safeCmd(() => mpv.set("pause", false))
        break
      }

      case "f":
        if (state.markA == null || state.markB == null) { flash("Set both A and B first"); return }
        state.loopOn = !state.loopOn
        update()
        break

      case "p":
        state.repeat = !state.repeat
        await safeCmd(() => applyRepeat())
        update()
        break

      case "x":
        state.markA = null
        state.markB = null
        state.loopOn = false
        update()
        break

      case "h":
        helpVisible = !helpVisible
        tHelp.content = helpVisible ? HELP : ""
        applyLayout()
        break
    }
  })
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
