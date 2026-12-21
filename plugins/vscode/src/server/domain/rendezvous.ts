import { createHash } from "node:crypto"
import type { AppMode } from "@daive/sdk/contracts"

/**
 * The rendezvous: the folder where a window of VS Code finds this Daive. Daive puts there
 * `<8 hex>.json` (`RendezvousFile`) and the folder `<8 hex>/` of its sockets. Pure.
 */

/** The most bytes a socket's path may weigh: macOS refuses past 104, and Linux past 108. */
export const SOCKET_PATH_MAX = 100

/** The sockets of one Daive, in its folder of the rendezvous: the longest names the limit. */
export const SOCKET_NAMES = ["companion.sock", "editor.sock", "ipc.sock"] as const
export type SocketName = (typeof SOCKET_NAMES)[number]

/** The folder of one Daive in the rendezvous: 8 hexadecimal characters. */
export const RENDEZVOUS_ID = /^[0-9a-f]{8}$/

/** Where the rendezvous goes when the temporary folder would make a socket's path too long. */
export const SHORT_TMP = "/tmp"

/** What Daive puts in the rendezvous: no token, ever. */
export interface RendezvousFile {
  readonly version: 1
  readonly pid: number
  readonly project: string
  readonly socket: string
}

/** The path of the socket `name` of the Daive `id` in `rendezvous`. */
export const socketOf = (rendezvous: string, id: string, name: SocketName): string =>
  `${rendezvous}/${id}/${name}`

/** Whether every socket of a Daive fits in `rendezvous`. */
const fits = (rendezvous: string): boolean =>
  SOCKET_NAMES.every(
    (name) => Buffer.byteLength(socketOf(rendezvous, "00000000", name)) <= SOCKET_PATH_MAX,
  )

/**
 * `<tmp>/daive-<uid>` in production; `<tmp>/daive-<uid>-<mode>-<6 hex of sha256(dataDirectory)>`
 * elsewhere, so that a sandbox never shows itself to my real VS Code (whose extension reads only
 * `daive-<uid>`); `/tmp` instead of `<tmp>` when a socket path would pass 100 bytes. `tmp` is the
 * server's `os.tmpdir()`.
 */
export const rendezvousOf = (
  tmp: string,
  uid: number,
  mode: AppMode,
  dataDirectory: string,
): string => {
  const name =
    mode === "production"
      ? `daive-${uid}`
      : `daive-${uid}-${mode}-${createHash("sha256").update(dataDirectory).digest("hex").slice(0, 6)}`
  const root = tmp.replace(/\/+$/, "")
  const there = `${root}/${name}`
  return fits(there) ? there : `${SHORT_TMP}/${name}`
}

/**
 * The name of the project a Daive works on, as its rendezvous says it: the folder of the project in
 * production (where its plugins write, `<project>/<plugin id>/`), the mode elsewhere.
 */
export const projectNameOf = (mode: AppMode, authoredDirectory: string): string => {
  if (mode !== "production") return mode
  const parts = authoredDirectory.split("/").filter((part) => part !== "")
  return parts.at(-2) ?? "daive"
}

/** Whether a folder's mode lets only its owner in. */
export const isPrivateMode = (mode: number): boolean => (mode & 0o077) === 0
