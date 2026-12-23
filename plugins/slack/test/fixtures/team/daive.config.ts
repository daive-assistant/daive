/**
 * The project the threads' test runs in a sandbox: this plugin beside Linear and GitLab, from their
 * folders, so that a message of the fake Slack names an issue of the fake Linear, or a merge request
 * of the fake GitLab.
 */
export default {
  name: "slack-test",
  plugins: ["../../../../linear", "../../../../gitlab", "../../.."],
}
