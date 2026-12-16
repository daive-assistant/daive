import { defineMessages } from "@daive/sdk/i18n"

/** What the hello plugin says, namespace `hello`. */
export const HelloMessages = defineMessages("hello", {
  en: {
    title: "Hello",
    intro: "Ask the server to greet you. It counts every greeting in a file of its own.",
    greet: "Say hello",
    greeting: (p: { greeting: string; name: string; count: number }) =>
      `${p.greeting}, ${p.name}. That makes ${p.count} ${p.count === 1 ? "greeting" : "greetings"}.`,
    greetingLabel: "Greeting",
    greetingHelp: "The word that opens every greeting, on the page and in Claude's tool.",
    toolLabel: "Greet someone",
    waveDescription: "Someone waves back",
  },
})

export default [HelloMessages]
