import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** Settings › Secrets and the band of the vault, namespace `web.secrets`. */
export const SecretsWebMessages = defineMessages("web.secrets", {
  en: {
    title: "Secrets",
    intro:
      "What Daive, my plugins and my scripts send to a service without ever seeing it. Neither Claude nor a script can read a value.",
    error: "The vault could not be read",
    openPage: "Open the vault",
    unlock: "Unlock",
    lock: "Lock",
    choose: "Choose a passphrase",
    review: "Review",
    add: "Add a secret",
    edit: "Edit",

    // What the vault is now.
    "state.open": "The vault is open",
    "state.openHelp": "Until I lock it or stop Daive.",
    "state.locked": "The vault is locked",
    "state.lockedHelp": "What needs a secret waits until I unlock it, on its own page.",
    "state.new": "I have no vault yet",
    "state.newHelp":
      "A passphrase of mine opens it, once each time I start Daive. Without it, Daive works without any secret.",
    "state.absent": "The vault does not run",
    "state.absentHelp": "Nothing that needs a secret leaves. Starting Daive again starts it.",

    // The band over the pages.
    "band.locked": "The vault is locked: what needs a secret waits.",
    "band.plain":
      "Secrets are still written in clear in secrets.json. Daive no longer reads that file: put them in the vault, or delete them.",

    // What waits for me.
    waiting: "Waiting for me",
    "waiting.destination": (p: { owner: string; name: string; origin: string }) =>
      `${p.owner} asks to send ${p.name} to ${p.origin}.`,
    "waiting.use": (p: { user: string; names: string }) => `${p.user} asks to use ${p.names}.`,

    // The secrets.
    secrets: "Secrets",
    mine: "Mine",
    empty: "No secret yet",
    emptyHelp:
      "The ones a plugin needs are asked for on its settings. Add mine for my scripts and for Claude.",
    nowhere: "Goes nowhere yet",
    claude: "Claude may use it",
    ask: "Asks at every use",
    from: (p: { bridge: string }) => `From ${p.bridge}`,

    // The scripts.
    uses: "Scripts that may use them",
    usesHelp: "Each as I approved it: its code changed, it asks me again.",
    writes: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${f.number(p.count)} write without asking`,
        other: `${f.number(p.count)} writes without asking`,
      }),
    noWrites: "Every write asks",

    // The bridges.
    bridges: "Bridges",
    bridgesHelp: "Where my secrets are read from, never written on this machine.",
    test: "Test",
    works: "It opens",
    "problem.missing": "The bridge finds no such secret.",
    "problem.refused": "The bridge refuses my credentials.",
    "problem.unreachable": "The bridge does not answer.",
    "problem.unusable": "What the bridge gives cannot be used.",
    "problem.unknown-type": "The project no longer lists the plugin this bridge comes from.",
  },
})
