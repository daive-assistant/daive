/**
 * The project the workflows' tests run in a sandbox: this plugin, the agents and GitLab, from
 * their folders, so that a workflow is launched on a merge request of the GitLab sandbox's fake.
 */
export default {
  name: "workflows-test",
  plugins: ["../../../../agents", "../../../../gitlab", "../../.."],
}
