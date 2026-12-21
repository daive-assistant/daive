/**
 * The team's project (`examples/team`) as the wall's tests run it, with this plugin beside its
 * own: agents, GitLab and scripts, from their folders, so that the seed `wall` plays on the team's
 * `ready` before `examples/team` lists the plugin.
 */
export default {
  name: "multiplex-test",
  plugins: ["../../../../agents", "../../../../gitlab", "../../../../scripts", "../../.."],
}
