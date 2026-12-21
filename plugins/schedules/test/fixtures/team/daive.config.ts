/**
 * The team's project (`examples/team`) as the schedules' tests run it, with this plugin beside its
 * own: agents, GitLab and scripts, from their folders, so that a schedule names the kinds of action
 * a team's project has before `examples/team` lists the plugin.
 */
export default {
  name: "schedules-test",
  plugins: ["../../../../agents", "../../../../gitlab", "../../../../scripts", "../../.."],
}
