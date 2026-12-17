/**
 * The runtime of a script: what runs in the process Scripts starts for a person's script, never in
 * the server. Node alone and this folder (test/architecture/imports.rules.ts); it may read its own
 * environment, which `ChildEnv` built, and start processes (test/architecture/spawns.rules.ts).
 */
export {}
