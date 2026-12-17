import { randomBytes } from "node:crypto"
import { writeFileSync } from "node:fs"
import { join } from "node:path"

/**
 * The access token of a run of `daive` (the server's `AccessToken`): made once for the run and
 * handed to each server it starts (`DAIVE_ACCESS_TOKEN`, which the server takes out of its
 * environment), so that the page it opened stays in when the server starts again. The person gets
 * it by the link the command prints, and nobody else: the real app writes it in no file.
 */
export const makeRunToken = (): string => randomBytes(32).toString("base64url")

/**
 * The link that opens the interface at `url` with `token`, in its fragment, which the browser
 * never sends: the key is the SDK's `ACCESS_LINK_KEY`.
 */
export const accessLinkOf = (url: string, token: string): string =>
  `${url.replace(/\/+$/, "")}/#access=${token}`

/** The file of a sandbox's run that holds its token, for `daive happen`. */
export const ACCESS_FILE = "access"

/**
 * Writes the token of a sandbox's run in `folder` (one of the run's own, made by `mkdtemp`, which
 * only its user may open), readable by its user alone, for `daive happen`: a sandbox has no
 * secret of the person, and the cue a program sends is its whole purpose. Gives the file.
 */
export const writeAccessFile = (folder: string, token: string): string => {
  const file = join(folder, ACCESS_FILE)
  writeFileSync(file, `${token}\n`, { mode: 0o600 })
  return file
}
