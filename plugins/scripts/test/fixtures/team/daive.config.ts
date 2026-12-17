/**
 * The team's project (`examples/team`) as the scripts' sandbox tests run it, with Probe beside its
 * plugins: a plugin whose trigger launches a script alone.
 */
export default {
  name: "scripts-test",
  plugins: ["../../../../agents", "../../../../gitlab", "../../..", "../probe"],
}
