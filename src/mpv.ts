import { createConnection, type Socket } from "net"
import { existsSync, unlinkSync } from "fs"

const SOCKET_PATH =
  process.platform === "win32"
    ? `\\\\.\\pipe\\openkiku-mpv-${process.pid}`
    : `/tmp/openkiku-mpv-${process.pid}.sock`

export class Mpv {
  private proc: ReturnType<typeof Bun.spawn> | null = null
  private socket: Socket | null = null
  private reqId = 1
  private observeId = 1
  private pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  private observers = new Map<number, (v: any) => void>()
  private eventListeners = new Map<string, Array<(data: any) => void>>()
  private buf = ""

  async start(): Promise<void> {
    try {
      Bun.spawnSync(["mpv", "--version"], { stdout: "ignore", stderr: "ignore" })
    } catch {
      throw new Error("mpv binary not found")
    }

    if (process.platform !== "win32") {
      try { unlinkSync(SOCKET_PATH) } catch {}
    }

    this.proc = Bun.spawn(
      ["mpv", "--no-video", "--idle=yes", "--no-terminal", `--input-ipc-server=${SOCKET_PATH}`, "--really-quiet"],
      { stdin: "ignore", stdout: "ignore", stderr: "ignore" }
    )

    // Wait for socket file to appear (Unix only)
    if (process.platform !== "win32") {
      for (let i = 0; i < 50; i++) {
        if (existsSync(SOCKET_PATH)) break
        await Bun.sleep(100)
      }
    } else {
      await Bun.sleep(500)
    }

    await new Promise<void>((resolve, reject) => {
      const deadline = Date.now() + 5000
      let lastError: Error | null = null

      const connect = () => {
        const sock = createConnection(SOCKET_PATH)
        sock.once("connect", () => {
          this.socket = sock
          sock.on("data", (chunk: Buffer) => {
            this.buf += chunk.toString("utf8")
            const lines = this.buf.split("\n")
            this.buf = lines.pop() ?? ""
            for (const line of lines) {
              const trimmed = line.trim()
              if (!trimmed) continue
              try { this.onMessage(JSON.parse(trimmed)) } catch {}
            }
          })
          resolve()
        })
        sock.once("error", (e) => {
          lastError = e
          sock.destroy()
          if (Date.now() < deadline) {
            setTimeout(connect, 100)
          } else {
            reject(new Error(`Socket connect failed: ${lastError.message}`))
          }
        })
      }

      connect()
    })
  }

  private onMessage(msg: any): void {
    if (msg.request_id != null) {
      const p = this.pending.get(msg.request_id)
      if (p) {
        this.pending.delete(msg.request_id)
        msg.error === "success" ? p.resolve(msg.data) : p.reject(new Error(msg.error ?? "mpv error"))
      }
    } else if (msg.event === "property-change" && msg.id != null) {
      this.observers.get(msg.id)?.(msg.data)
    } else if (msg.event) {
      this.eventListeners.get(msg.event)?.forEach(cb => cb(msg))
    }
  }

  onEvent(event: string, cb: (data: any) => void): () => void {
    if (!this.eventListeners.has(event)) this.eventListeners.set(event, [])
    this.eventListeners.get(event)!.push(cb)
    return () => {
      const arr = this.eventListeners.get(event) ?? []
      const i = arr.indexOf(cb)
      if (i >= 0) arr.splice(i, 1)
    }
  }

  private send(payload: object): Promise<any> {
    const id = this.reqId++
    const data = { ...payload, request_id: id }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error("mpv command timeout"))
      }, 5000)
      this.pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v) },
        reject: (e) => { clearTimeout(timer); reject(e) },
      })
      this.socket!.write(JSON.stringify(data) + "\n")
    })
  }

  cmd(...args: any[]): Promise<any> {
    return this.send({ command: args })
  }

  get(prop: string): Promise<any> {
    return this.send({ command: ["get_property", prop] })
  }

  set(prop: string, value: any): Promise<void> {
    return this.send({ command: ["set_property", prop, value] })
  }

  observe(prop: string, cb: (value: any) => void): void {
    const id = this.observeId++
    this.observers.set(id, cb)
    this.send({ command: ["observe_property", id, prop] }).catch(() => {})
  }

  async quit(): Promise<void> {
    try { await this.cmd("quit") } catch {}
    this.socket?.destroy()
    this.proc?.kill()
    if (process.platform !== "win32") {
      try { unlinkSync(SOCKET_PATH) } catch {}
    }
  }
}
