import { defineMessages } from "../../i18n/index.ts"

/**
 * What the events say, namespace `core.events`: why one is refused, and the names of the core's
 * own kinds (its runs, its sessions, its worktrees' collisions and its clock).
 */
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
    "kind.run.queued": "Run queued",
    "kind.run.started": "Run started",
    "kind.run.waiting": "Run waiting",
    "kind.run.waitingForMe": "Run waiting for me",
    "kind.run.resumed": "Run resumed",
    "kind.run.succeeded": "Run succeeded",
    "kind.run.failed": "Run failed",
    "kind.run.cancelled": "Run cancelled",
    "kind.run.interrupted": "Run interrupted",
    "kind.run.paused": "Run paused",
    "kind.run.abandoned": "Run abandoned",
    "kind.run.childLaunched": "Step launched",
    "kind.run.returned": "Step ended",
    "kind.session.started": "Session opened",
    "kind.session.prompted": "Message sent to Claude",
    "kind.session.toolUsed": "Tool called by Claude",
    "kind.session.toolAnswered": "Tool answered",
    "kind.session.permissionAsked": "Permission asked by Claude",
    "kind.session.askUserQuestion": "Question from Claude",
    "kind.session.planProposed": "Plan proposed by Claude",
    "kind.session.permissionAnswered": "Request of Claude answered",
    "kind.session.turnFinished": "Answer of Claude finished",
    "kind.session.waiting": "Session waiting",
    "kind.session.failed": "Session failed",
    "kind.session.interrupted": "Session interrupted",
    "kind.session.closed": "Session closed",
    "kind.workspace.collisionStarted": "Worktrees clash",
    "kind.workspace.collisionCleared": "Worktrees clash ended",
    "kind.space.arrived": "New in a space",
    "kind.space.moved": "Moved to another stage",
    "kind.space.left": "Left a space",
    "kind.clock.slept": "Machine asleep",
    "kind.clock.due": "Automation due",
  },
})
