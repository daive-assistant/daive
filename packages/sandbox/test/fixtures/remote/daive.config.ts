/**
 * The project of the sandbox's tests of fake remotes: one plugin, kept beside it, whose sandbox
 * entry serves a fake remote of two routes, and whose server reads it into its store.
 */
export default {
  name: "sandbox-remote-test",
  plugins: ["./plugins/relay"],
}
