import { log } from "daive:core"
import { backendDevs } from "daive:variables"

export default async function () {
  log(`${backendDevs.length} people review the backend`)
  return { reviewers: [...backendDevs] }
}
