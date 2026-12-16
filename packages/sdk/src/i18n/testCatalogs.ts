import { defineMessages } from "./Catalog.ts"
import type { Formatters } from "./Formatters.ts"

/** Catalogs the tests of this package share. */
export const Sessions = defineMessages("core.sessions", {
  en: {
    title: "Sessions",
    unknown: (p: { id: string }) => `Daive does not hold the session ${p.id}.`,
    count: (p: { n: number }, f: Formatters) =>
      f.plural(p.n, { one: `${p.n} open session`, other: `${p.n} open sessions` }),
    readFailed: (p: { what: string; reason: string }) => `I could not read ${p.what}: ${p.reason}`,
  },
})

export const Platform = defineMessages("core", {
  en: {
    "platform.timeout": (p: { seconds: number }) => `no answer after ${p.seconds} s`,
  },
})
