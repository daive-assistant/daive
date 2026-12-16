/**
 * The project the sandbox's tests run: one plugin, kept beside it, whose sandbox entry has a seed,
 * cues and a scripted conversation, and one seed of its own (`fixtures/seeds/visited`).
 */
export default {
  name: "sandbox-test",
  plugins: ["./plugins/greeter"],
}
