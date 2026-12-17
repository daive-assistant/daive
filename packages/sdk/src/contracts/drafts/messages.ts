import { defineMessages } from "../../i18n/index.ts"

/** What the drafts of the plugins' editors say (`Drafts` of the SDK's server), namespace `core.draft`. */
export const DraftMessages = defineMessages("core.draft", {
  en: {
    unknown: (p: { id: string }) => `The draft ${p.id} does not exist.`,
    authorBusy:
      "Claude is still writing in this draft: wait for its turn to end, or stop it, before saving.",
    writeFailed: (p: { reason: string }) => `Daive could not write the draft: ${p.reason}`,
    changed:
      "The draft changed since I read it (Claude probably wrote in it): I take its version or keep mine.",
    badPath: (p: { path: string }) => `${p.path} is not a file of the draft.`,
  },
})
