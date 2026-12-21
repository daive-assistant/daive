import { log } from "daive:core"

export default async function (input: { since?: string }) {
  const since = input.since ?? "7 days"
  log("Digest of the last " + since)
  return { digest: "Nothing shipped in the last " + since + "." }
}
