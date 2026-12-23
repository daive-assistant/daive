import { defineMessages } from "../../i18n/index.ts"

/** What the sandbox says, namespace `core.sandbox`: its refusals of `Happen`, faults and restarts. */
export const SandboxMessages = defineMessages("core.sandbox", {
  en: {
    unknownCue: (p: { cue: string }) =>
      `No sandbox plugin has a cue ${p.cue}, and no session waits for it.`,
    ambiguousCue: (p: { cue: string; ids: string }) =>
      `Several plugins have a cue ${p.cue}: ${p.ids}. Say which one.`,
    badArgs: (p: { cue: string; reason: string }) =>
      `The arguments of the cue ${p.cue} do not fit: ${p.reason}`,
    cueFailed: (p: { cue: string; reason: string }) => `The cue ${p.cue} failed: ${p.reason}`,
    notRestartable: "This sandbox cannot start again by itself: daive sandbox did not start it.",
    unknownSeed: (p: { seed: string }) => `The sandbox knows no base ${p.seed}.`,
    noRemote: (p: { plugin: string }) =>
      `The plugin ${p.plugin} has no fake remote in this sandbox.`,
    unknownConversation: (p: { conversation: string }) =>
      `The sandbox's scripted Claude Code has no conversation ${p.conversation}.`,
    "cue.channelDrops":
      "Cuts the connection a plugin holds to its fake service (plugin: its id, every one without it), the service still up.",
    "cue.channelRefused":
      "The fake service of a plugin (plugin: its id, every one with an open connection without it) cuts its connection and refuses its token, until its fault is removed.",
    "cue.clock":
      "Moves the sandbox's clock on by a duration (by: 3 hours), never back: what was due by then happens, late.",
  },
})
