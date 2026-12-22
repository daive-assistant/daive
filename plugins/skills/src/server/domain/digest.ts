import { createHash } from "node:crypto"

/** The fingerprint of a file's text, which a save or a deletion names as its `base`. */
export const digestOf = (text: string): string =>
  createHash("sha256").update(text, "utf8").digest("hex").slice(0, 32)
