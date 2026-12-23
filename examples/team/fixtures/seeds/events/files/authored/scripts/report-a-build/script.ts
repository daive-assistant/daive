import { recordEvent } from "daive:core"

export default async function (input: { branch: string; status: string }) {
  await recordEvent("build_finished", { branch: input.branch, status: input.status })
}
