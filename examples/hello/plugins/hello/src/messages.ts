import { defineMessages } from "@daive/sdk/i18n"

/** What the hello plugin says, namespace `hello`. */
export const HelloMessages = defineMessages("hello", {
  en: {
    title: "Hello",
    intro: "Ask the server to greet you. It counts every greeting in a file of its own.",
    greet: "Say hello",
    greeting: (p: { name: string; count: number }) =>
      `Hello, ${p.name}. That makes ${p.count} ${p.count === 1 ? "greeting" : "greetings"}.`,
  },
})

export default [HelloMessages]
