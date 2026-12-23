import { createHash } from "node:crypto"
import { createServer } from "node:net"

/** A range of ports a launcher looks in: from `base` up, never at or past `limit`. */
export interface PortRange {
  readonly base: number
  readonly limit: number
}

/**
 * Where a launcher looks for its ports. The real app's and the sandbox's ranges never meet, so a
 * `dev` never takes a sandbox's port nor the other way round.
 */
export const PORTS = {
  server: { base: 6100, limit: 6800 },
  web: { base: 8100, limit: 8800 },
  sandboxServer: { base: 7300, limit: 8000 },
  sandboxWeb: { base: 9400, limit: 10100 },
  /** The page of the vault. */
  vault: { base: 10200, limit: 10900 },
  sandboxVault: { base: 11000, limit: 11700 },
} as const satisfies Record<string, PortRange>

/**
 * Ports a launcher never takes, set by hand or not: those of the Daive and the tools the person
 * runs every day. No range above holds one.
 */
export const FORBIDDEN_PORTS: ReadonlyArray<number> = [3101, 5273, 7101, 9273]

/**
 * What a project adds to every base port: stable for a folder (the same project tends to get the
 * same ports run after run), and never zero, so that no project takes the bases themselves. 10 to
 * 620. `path` is the project's real path.
 */
export const offsetOf = (path: string): number =>
  10 + (createHash("sha1").update(path).digest().readUInt16BE(0) % 62) * 10

/** The first port from `port` up, below `limit`, that nothing listens on, on the server's address. */
export const freePort = (port: number, limit: number): Promise<number> =>
  new Promise((resolve, reject) => {
    if (port >= limit) {
      reject(new Error(`No free port below ${limit}: stop a Daive or set the port by hand.`))
      return
    }
    const probe = createServer()
    probe.once("error", (error: NodeJS.ErrnoException) =>
      error.code === "EADDRINUSE" ? resolve(freePort(port + 1, limit)) : reject(error),
    )
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(port)))
  })

/**
 * A port set by hand (`given`) is kept as is; otherwise the first free one of `range` from its
 * base plus `offset`.
 */
export const portOf = async (
  given: string | undefined,
  range: PortRange,
  offset: number,
): Promise<number> => {
  if (given === undefined) return freePort(range.base + offset, range.limit)
  const port = Number(given)
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`${given} is not a port.`)
  }
  if (FORBIDDEN_PORTS.includes(port)) {
    throw new Error(`${port} belongs to the Daive and the tools run every day: set another port.`)
  }
  return port
}
