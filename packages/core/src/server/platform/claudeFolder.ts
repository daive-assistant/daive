/**
 * Where Claude Code keeps its own files for the sessions Daive opens, as their environment says
 * (`ChildEnv.forClaudeCode`): `$CLAUDE_CONFIG_DIR` when it sets one, else `$HOME/.claude`, `null`
 * when it sets neither. With `CLAUDE_CONFIG_DIR` set, Claude Code reads the person's skills from
 * there and no longer from `$HOME/.claude`. In the sandbox and in tests the environment is the
 * isolated one, so the folder lies under their own temporary home, never the person's. The one
 * reader of it: the sessions and Settings › Claude agree on the folder. Pure.
 */
export const claudeFolderOf = (
  env: Readonly<Record<string, string | undefined>>,
): string | null => {
  const config = env.CLAUDE_CONFIG_DIR?.trim()
  if (config !== undefined && config !== "") return config
  const home = env.HOME?.trim()
  if (home === undefined || home === "") return null
  return `${home.replace(/\/+$/, "")}/.claude`
}
