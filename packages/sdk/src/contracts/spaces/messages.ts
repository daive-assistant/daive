import { defineMessages } from "../../i18n/index.ts"

/** What Daive says of the spaces of the Focus mode, namespace `core.spaces`. */
export const SpacesMessages = defineMessages("core.spaces", {
  en: {
    "buddy.title": (p: { space: string }) => `Buddy · ${p.space}`,
    "draft.unreadable": (p: { reason: string }) => `The file does not read: ${p.reason}`,
    "refused.unknown": "This space is no longer there.",
    "refused.name": "A space needs a name.",
    "refused.nameLong": (p: { max: number }) => `A name has ${p.max} characters at most.`,
    "refused.noteLong": (p: { max: number }) => `The note has ${p.max} characters at most.`,
    "refused.messageLong": (p: { max: number }) =>
      `The first message has ${p.max} characters at most.`,
    "refused.follows": (p: { max: number }) => `A space follows ${p.max} things at most.`,
    "refused.tooMany": (p: { max: number }) =>
      `I have ${p.max} spaces already: I remove one before I make another.`,
    "refused.action": "This action is no longer there.",
    "refused.changed": "The action changed since I saw it: I look at it again first.",
    "refused.unapproved": "The action has problems, or is not approved on this machine yet.",
    "refused.perDay": (p: { max: number }) => `Between 1 and ${p.max} runs a day.`,
  },
})
