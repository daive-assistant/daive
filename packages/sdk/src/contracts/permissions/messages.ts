import { defineMessages } from "../../i18n/index.ts"

/** What Daive says of what acts without asking me, namespace `core.permissions`. */
export const PermissionsMessages = defineMessages("core.permissions", {
  en: {
    ask: "Ask",
    auto: "Auto",
    "refused.unknown": "This is no longer there.",
    "refused.changed": "It changed since I read it: here it is as it is now.",
    "refused.review": "I have to review it first, on its page.",
    "refused.locked": "This cannot be changed here.",
    "book.checks": "Check commands",
    "book.checks.help":
      "The commands I approved to check the work: a run nobody launched by hand runs them without asking me.",
    "book.offers": "Agents Claude starts",
    "book.offers.help":
      "The agents a session may start alone when an event it listens to happens, as I allowed them.",
    "book.spaces": "Buddy",
    "book.spaces.help": "What the Buddy of each space may start alone, as I allowed it.",
  },
})
