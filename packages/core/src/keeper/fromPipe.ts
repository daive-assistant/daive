import { Socket } from "node:net"

/** The descriptor the `daive` command writes a keeper's orders on, once. */
const ORDERS_FD = 3

/** The orders this process was started with, as JSON. */
export const readOrders = (): Promise<unknown> =>
  new Promise((done, failed) => {
    const pipe = new Socket({ fd: ORDERS_FD, readable: true, writable: false })
    const chunks: Array<Buffer> = []
    pipe.on("data", (chunk: Buffer) => chunks.push(chunk))
    pipe.on("error", failed)
    pipe.on("end", () => {
      pipe.destroy()
      done(JSON.parse(Buffer.concat(chunks).toString("utf8")))
    })
  })
