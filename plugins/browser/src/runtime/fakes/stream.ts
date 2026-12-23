/**
 * The fake browser's picture stream: a WebSocket server on this machine, as far as Daive speaks
 * to the real one, and a drawing of the page. The picture is an SVG, so that its words are words.
 */

import { createHash } from "node:crypto"
import { createServer } from "node:http"
import type { Duplex } from "node:stream"
import type { PageNode } from "./page.ts"

export const WIDTH = 1280
export const HEIGHT = 720

const ENTITIES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" }
const escaped = (value: string) => value.replace(/[&<>]/g, (c) => ENTITIES[c] ?? c)

const ROW = (index: number) => 90 + index * 64

/** Where `drawn` puts an element, in page pixels. */
export const boxOf = (nodes: ReadonlyArray<PageNode>, node: PageNode) => ({
  x: node.role === "textbox" ? 240 : 64,
  y: ROW(nodes.indexOf(node)) - 30,
  width: node.role === "textbox" ? 420 : 260,
  height: 44,
})

/** One row per element, buttons and fields drawn as boxes. */
export const drawn = (
  url: string,
  nodes: ReadonlyArray<PageNode>,
  fields: Readonly<Record<string, string>>,
): string => {
  const rows = nodes.map((node, index) => {
    const y = ROW(index)
    const value = node.field === undefined ? "" : (fields[node.field] ?? "")
    const text = (x: number, content: string, size = 22, weight = 400) =>
      `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}">${escaped(content)}</text>`
    const box = (x: number, width: number, fill: string) =>
      `<rect x="${x}" y="${y - 30}" width="${width}" height="44" rx="8" fill="${fill}" stroke="#8a8f98"/>`
    if (node.role === "heading") return text(64, node.name, 34, 700)
    if (node.role === "button") return box(64, 260, "#e8ebf2") + text(84, node.name, 22, 600)
    if (node.role === "textbox") {
      return text(64, node.name) + box(240, 420, "#ffffff") + text(256, value)
    }
    if (node.role === "link") {
      return `<g fill="#1d4ed8" text-decoration="underline">${text(64, node.name)}</g>`
    }
    return text(64, node.name)
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" font-family="sans-serif" fill="#111318"><rect width="100%" height="100%" fill="#ffffff"/><text x="64" y="32" font-size="16" fill="#6b7280">${escaped(url)}</text>${rows.join("")}</svg>`
}

/** A text frame as a server sends it: whole, unmasked. */
const framed = (text: string): Buffer => {
  const body = Buffer.from(text)
  const length = body.length
  const head =
    length < 126
      ? Buffer.from([0x81, length])
      : length < 65536
        ? Buffer.from([0x81, 126, length >> 8, length & 255])
        : Buffer.concat([Buffer.from([0x81, 127, 0, 0, 0, 0]), lengthOf(length)])
  return Buffer.concat([head, body])
}

const lengthOf = (length: number): Buffer => {
  const bytes = Buffer.alloc(4)
  bytes.writeUInt32BE(length)
  return bytes
}

/**
 * The whole frames at the start of `held`, unmasked as a client masks them, and what is left of
 * it: one chunk may hold several, or a part of one.
 */
const framesOf = (held: Buffer) => {
  const read: Array<{ readonly opcode: number; readonly text: string }> = []
  let rest = held
  for (;;) {
    if (rest.length < 2) break
    const short = (rest[1] ?? 0) & 0x7f
    const head = short < 126 ? 2 : short === 126 ? 4 : 10
    if (rest.length < head) break
    const length = short < 126 ? short : short === 126 ? rest.readUInt16BE(2) : rest.readUInt32BE(6)
    if (rest.length < head + 4 + length) break
    const mask = rest.subarray(head, head + 4)
    const body = Buffer.from(rest.subarray(head + 4, head + 4 + length))
    for (let i = 0; i < body.length; i++) body[i] = (body[i] ?? 0) ^ (mask[i % 4] ?? 0)
    read.push({ opcode: (rest[0] ?? 0) & 0x0f, text: body.toString("utf8") })
    rest = rest.subarray(head + 4 + length)
  }
  return { read, rest }
}

export const pictureStream = async (
  picture: () => string,
  input: (message: Readonly<Record<string, unknown>>) => void,
) => {
  const clients = new Set<Duplex>()
  let seq = 0
  const message = () =>
    framed(
      JSON.stringify({
        type: "frame",
        seq: ++seq,
        data: Buffer.from(picture()).toString("base64"),
        metadata: { deviceWidth: WIDTH, deviceHeight: HEIGHT },
      }),
    )
  const server = createServer()
  server.on("upgrade", (request, socket) => {
    const accept = createHash("sha1")
      .update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64")
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    )
    clients.add(socket)
    let held: Buffer = Buffer.alloc(0)
    socket.on("data", (chunk: Buffer) => {
      const { read, rest } = framesOf(Buffer.concat([held, chunk]))
      held = rest
      for (const frame of read) {
        if (frame.opcode === 0x8) socket.end(Buffer.from([0x88, 0]))
        if (frame.opcode === 0x1) input(JSON.parse(frame.text))
      }
    })
    socket.on("close", () => clients.delete(socket))
    socket.on("error", () => clients.delete(socket))
    socket.write(message())
  })
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
  const address = server.address()
  return {
    port: typeof address === "object" && address !== null ? address.port : 0,
    /** Sends the page as it is now to who watches. */
    push: () => {
      if (clients.size === 0) return
      const next = message()
      for (const client of clients) client.write(next)
    },
  }
}
