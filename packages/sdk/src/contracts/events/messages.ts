import { defineMessages } from "../../i18n/index.ts"

/** What the events say, namespace `core.events`: why one is refused. */
export const EventsMessages = defineMessages("core.events", {
  en: {
    "refused.name": (p: { name: string }) =>
      `“${p.name}” is not an event name: words joined by dots, the first in lower case, such as custom.buildFinished.`,
    "refused.data": (p: { max: number }) => `The event's data is over ${p.max} bytes.`,
    "refused.key": (p: { max: number }) => `The event's key is over ${p.max} characters.`,
    "refused.namespace": (p: { name: string; owner: string }) =>
      `“${p.name}” is not an event ${p.owner} may record: each records only its own events and custom ones.`,
    "refused.undeclared": (p: { name: string }) => `No one declares the event “${p.name}”.`,
    "refused.dataShape": (p: { name: string }) =>
      `The data of the event “${p.name}” does not follow its declaration.`,
    "refused.entity": (p: { name: string }) =>
      `The event “${p.name}” is not about the kind of entity it was recorded with.`,
  },
})
