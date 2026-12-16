import { issueOf, Refused, type Text } from "@daive/sdk/contracts"
import type { GitFailed } from "../ports/GitRunner.ts"

/** A refusal in one sentence; `at` names the field it is about, for a form. */
export const refused = (message: Text, at?: string): Refused =>
  at === undefined
    ? new Refused({ message })
    : new Refused({ message, issues: [issueOf(message, at)] })

/** What git said, as the reason of a refusal. */
export const reasonOf = (error: GitFailed): Text => error.message
