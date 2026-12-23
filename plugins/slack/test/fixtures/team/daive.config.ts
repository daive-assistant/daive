/**
 * The project the threads' test runs in a sandbox: this plugin beside Linear, from their folders, so
 * that a message of the fake Slack names an issue of the fake Linear.
 */
export default {
  name: "slack-test",
  plugins: ["../../../../linear", "../../.."],
}
