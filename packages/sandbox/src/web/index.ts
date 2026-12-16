/**
 * The Devtools of the sandbox: a floating button over every page and its panel. The web shell
 * mounts this default export, in a chunk of its own, when the interface was built with it and the
 * server says it is a sandbox. They talk to the sandbox's RPCs, and save the theme.
 */
export { default } from "./components/Devtools.tsx"
