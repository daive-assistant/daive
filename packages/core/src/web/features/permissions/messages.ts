import { defineMessages } from "@daive/sdk/i18n"

/** Settings › Permissions, namespace `web.permissions`. */
export const PermissionsWebMessages = defineMessages("web.permissions", {
  en: {
    title: "Permissions",
    intro: "Everything that acts in my name, and whether it asks me first.",
    search: "Script, agent, action or service",
    error: "The permissions could not be read",
    noMatch: "Nothing matches",
    clear: "Clear the filters",

    // The filter.
    keep: "What to show",
    "keep.all": "All",
    "keep.alone": "Without asking",
    "keep.review": "To review",

    // Claude.
    claude: "Claude",
    "claude.help": "What Claude does in a session.",
    mode: "New sessions",
    "mode.help": "What Claude does without asking me, until I change it in the session.",
    rules: "Rules of Claude Code",
    "rules.help": (p: { allow: number; ask: number; deny: number }) =>
      `${p.allow} allowed, ${p.ask} to ask, ${p.deny} denied. They hold in every session, in Daive or not.`,
    "rules.unread": "The commands and the tools of my Claude Code settings.",
    "rules.open": "Open the rules",
    operations: "Outside services",
    "operations.help": (p: { count: number; plugins: string }) =>
      p.count === 1
        ? `1 action of ${p.plugins}. Claude shows me each one before it leaves.`
        : `${p.count} actions of ${p.plugins}. Claude shows me each one before it leaves.`,

    // The plugins.
    plugins: "Plugins",
    "plugins.help": "What I let each plugin do. The rest of its settings is on its own page.",
    fixed: "Fixed by this project, in daive.config.ts",
    trustNone: "None",
    trustEdit: "Edit",
    trustRemove: (p: { origin: string }) => `Remove ${p.origin}`,
    on: "Allowed",
    off: "Not allowed",

    // The automations.
    rulesAlone: "Automations",
    "rulesAlone.help": "What starts when an event happens, or at a time.",
    starts: (p: { action: string }) => `Starts ${p.action}`,
    startsFor: (p: { action: string; plugin: string }) => `${p.plugin}, starts ${p.action}`,
    dryRun: "Dry run",
    paused: "Off",
    ruleChanged: "What it starts changed since I allowed it: it asks me again.",
    ruleGone: "Its action is not known to Daive now.",
    start: "How it starts",
    ask: "Ask",
    auto: "Auto",
    aloneTitle: (p: { rule: string }) => `Let ${p.rule} start alone`,
    done: "Done",

    // What reads.
    data: "My data",
    "data.help": "What may be read of my sessions, and who may use my secrets.",
    secrets: "Secrets",
    "secrets.help":
      "Which script or plugin may use a secret, and where it may be sent: I allow it in the vault, with my passphrase.",
    "secrets.open": "Open the secrets",
    declared: "Declared by the plugin",

    // One holder.
    review: "Review",
    toReview: "To review",
    always: "Always asks",
    lockedAuto: "Already allowed",
    all: (p: { name: string }) => `Everything ${p.name} does`,
    unfold: (p: { name: string }) => `What ${p.name} does`,
    countAlone: (p: { alone: number; count: number }) => `${p.alone} of ${p.count} without asking`,
    quiet: (p: { count: number }) =>
      p.count === 1
        ? "1 more does nothing outside Daive, so it asks nothing."
        : `${p.count} more do nothing outside Daive, so they ask nothing.`,
  },
})
