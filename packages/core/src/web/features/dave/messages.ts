import { defineMessages } from "@daive/sdk/i18n"

/** What the web says of Dave, namespace `web.dave`. */
export const DaveWebMessages = defineMessages("web.dave", {
  en: {
    name: "Dave",
    open: "Ask Dave to change my Daive",
    close: "Close Dave",
    options: "Dave's options",
    fresh: "New conversation",
    freshHelp: "This one stays in my past sessions",
    openPage: "Open its page",
    failed: "I could not open Dave.",
    intro:
      "Tell me what you want Daive to do. I write the agents, workflows, scripts, pages, views, schemas and automations it takes, and change your settings. What runs alone or writes outside still waits for your approval.",
    "suggest.review":
      "I want a workflow that reviews a merge request: describe it, launch review agents, then let me accept or dismiss each finding on a page.",
    "suggest.list": "What do I have in my Daive, and what has a problem?",
    "suggest.page": "Explain the page I am looking at, and what I could improve on it.",
    placeholder: "Create, change or list anything of my Daive…",
    keys: "Dave",
    "keys.toggle": "Open or close Dave",
  },
})
