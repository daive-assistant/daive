/**
 * The project the agents' launch test runs in a sandbox: this plugin and the GitLab plugin, from
 * their folders, so that an agent is launched on a merge request of the GitLab sandbox's fake.
 */
export default {
  name: "agents-test",
  plugins: ["../../..", "../../../../gitlab"],
}
