import { log, notify } from "daive:core"

export default async function (input: { branch: string; status: string }) {
  log(`${input.branch}: ${input.status}`)
  await notify({ title: `The build of ${input.branch}: ${input.status}` })
}
