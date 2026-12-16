import { defineMessages, type Formatters } from "@daive/sdk/i18n"

/** What the web shell says, namespace `core.shell`. */
export const ShellMessages = defineMessages("core.shell", {
  en: {
    skipToContent: "Skip to content",
    navigation: "Main navigation",
    home: "Daive home",
    connectionLost: "The connection to the server is lost. Reconnecting.",
    connectionLostSince: (p: { time: string }) =>
      `The connection to the server is lost. Reconnecting. What shows dates from ${p.time}.`,
    reconnected: "Reconnected",
    sandbox: "Sandbox: nothing leaves this machine",
    notFoundTitle: "Page not found",
    notFoundDescription: "Daive has no page at this address.",
    notFoundBack: "See the plugins",
    pageFailed: "This page failed",
    pageFailedHelp: "Reload the page to start again.",
    reload: "Reload",
    pluginNotLoaded: "The pages of this plugin could not be loaded",
    pluginNotLoadedHelp:
      "Its web side failed to load, or this interface was built without it. Build the interface again.",
    pluginsTitle: "Plugins",
    pluginsDescription: "The plugins this project lists, and whether each one runs.",
    pluginsFailed: "The plugins could not be read",
    noPlugins: "This project lists no plugin",
    noPluginsHelp: "A plugin the project lists in its configuration shows here.",
    pluginsCount: (p: { count: number }, f: Formatters) =>
      f.plural(p.count, { one: "1 plugin", other: `${p.count} plugins` }),
    stateActive: "Active",
    stateFailed: "Failed",
    experimental: "Experimental",
  },
})
