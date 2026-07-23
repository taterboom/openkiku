import { mkdirSync, readFileSync, writeFileSync } from "fs"
import { homedir } from "os"
import { dirname, join, resolve } from "path"

const FILE = join(homedir(), ".openkiku", "positions.json")
const MAX_ENTRIES = 200

type Entry = { time: number; updatedAt: number }
type Store = Record<string, Entry>

export function positionKey(src: string, isUrl: boolean): string {
  return isUrl ? src : resolve(src)
}

function read(): Store {
  try {
    return JSON.parse(readFileSync(FILE, "utf8"))
  } catch {
    return {}
  }
}

function write(store: Store): void {
  try {
    mkdirSync(dirname(FILE), { recursive: true })
    writeFileSync(FILE, JSON.stringify(store))
  } catch {}
}

export function getPosition(key: string): number | null {
  const e = read()[key]
  return e && Number.isFinite(e.time) && e.time > 0 ? e.time : null
}

export function savePosition(key: string, time: number): void {
  const store = read()
  store[key] = { time, updatedAt: Date.now() }
  const keys = Object.keys(store)
  if (keys.length > MAX_ENTRIES) {
    keys.sort((a, b) => store[a].updatedAt - store[b].updatedAt)
    for (const k of keys.slice(0, keys.length - MAX_ENTRIES)) delete store[k]
  }
  write(store)
}

export function clearPosition(key: string): void {
  const store = read()
  if (key in store) {
    delete store[key]
    write(store)
  }
}
