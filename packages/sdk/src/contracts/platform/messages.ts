import { defineMessages, type Formatters } from "../../i18n/index.ts"

/** What the platform says, namespace `core.platform`: what every context may fall back to. */
export const PlatformMessages = defineMessages("core.platform", {
  en: {
    unexpected: "Something unexpected went wrong. The server's log says more.",
    outsideSandbox: (p: { path: string }) =>
      `${p.path} is outside the sandbox's home: a sandbox never reaches the folders of this machine.`,
    gateRefused: "No port of 127.0.0.1 could be opened for the local door.",
    servedNotStarted: (p: { name: string }) => `${p.name} could not be started.`,
    servedNotReady: (p: { name: string; ms: number; output: string }, f: Formatters) =>
      `${p.name} did not answer within ${f.duration(p.ms)}. The end of what it wrote:\n${p.output}`,
    servedEndedEarly: (p: { name: string; output: string }) =>
      `${p.name} stopped before it answered. The end of what it wrote:\n${p.output}`,
  },
})
