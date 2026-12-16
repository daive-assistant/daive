import { defineMessages } from "@daive/sdk/i18n"

/** The words of the test plugin Greeter: its settings and its connection test. */
export const GreeterMessages = defineMessages("greeter", {
  en: {
    greetingLabel: "Greeting",
    greetingHelp: "The word I greet people with.",
    apiKeyLabel: "Test key",
    apiKeyHelp: "A key the connection test looks for.",
    checkReady: "The test key is set.",
    checkMissing: "No test key is set.",
    checkKey: "Test key",
    checkGreeting: "Greeting",
  },
})

export default [GreeterMessages]
