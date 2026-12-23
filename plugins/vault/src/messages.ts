import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** The page of the bridges, namespace `vault`. */
export const VaultMessages = defineMessages("vault", {
  en: {
    title: "Bridges",
    nav: "Bridges",
    intro:
      "Where the vault reads my secrets, when I already keep them elsewhere. A value stays in memory, in the vault: neither this page, a script nor Claude can read it.",
    error: "The vault could not be read",
    add: "Add a bridge",
    manage: "Change on the vault's page",

    // Nothing to show.
    closed: "The vault is not open",
    closedHelp: "My bridges show once I unlock it, on its own page.",
    openVault: "Open the vault",
    empty: "No bridge yet",
    emptyHelp:
      "In Infisical, I make a machine identity with Universal Auth that can only read one project. The vault's page asks for its client ID and its client secret, then each secret is named by its address: dev/daive/GITLAB_TOKEN.",

    // A bridge.
    test: "Test",
    works: "It opens",
    notRead: "Not read yet",
    answered: (p: { when: string }) => `Answered ${p.when}`,
    secrets: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        zero: "No secret comes from it",
        one: `${f.number(p.count)} secret`,
        other: `${f.number(p.count)} secrets`,
      }),
    "problem.missing": "It finds no such secret.",
    "problem.refused": "It refuses my credentials.",
    "problem.unreachable": "It does not answer.",
    "problem.unusable": "What it gives cannot be used.",
    "problem.unknown-type": "The project no longer lists the plugin it comes from.",

    // The sandbox.
    "cue.rotate": "The token of Acme changes in Infisical: the next request reads it again",
    "cue.revoke": "Infisical refuses the machine identity",
    "cue.restore": "Infisical accepts the machine identity again",
  },
})

export default [VaultMessages]
