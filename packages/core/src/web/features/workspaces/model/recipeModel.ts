import {
  isSecretName,
  type RecipePreview,
  takenByDefault,
  takes,
  type WorktreeRecipe,
} from "@daive/sdk/contracts"

/** How many rows show before "Show the others": the rest stays one click away, never lost. */
export const ROWS_SHOWN_AT_FIRST = 8

/** One line of the section: what git ignores under one name, and whether a new worktree gets it. */
export interface RecipeRow {
  readonly name: string
  readonly files: number
  readonly folders: number
  /** May hold a secret or a right: it goes only into a worktree that is mine. */
  readonly secret: boolean
  readonly taken: boolean
  /** Where it is, when it is not at the root. */
  readonly examples: ReadonlyArray<string>
}

/** The rows of `preview` as `recipe` takes them, in the order they were read: none jumps as I switch. */
export const rowsOf = (preview: RecipePreview, recipe: WorktreeRecipe): ReadonlyArray<RecipeRow> =>
  preview.groups.map((group) => ({
    name: group.name,
    files: group.files,
    folders: group.folders,
    secret: isSecretName(group.name),
    taken: takes(recipe, group.name),
    examples: group.examples.filter((example) => example !== group.name),
  }))

/** What shows at first: the first rows and every one that is taken; and how many are left alone. */
export const visibleRowsOf = (
  rows: ReadonlyArray<RecipeRow>,
  preview: RecipePreview,
  showAll: boolean,
): { readonly shown: ReadonlyArray<RecipeRow>; readonly hidden: number; readonly more: number } => {
  const shown = showAll
    ? rows
    : rows.filter((row, index) => index < ROWS_SHOWN_AT_FIRST || row.taken)
  return { shown, hidden: rows.length - shown.length, more: preview.more }
}

/**
 * What a new worktree gets as `rows` stand: the files copied and the folders cloned (none where the
 * disk cannot clone: they are left out). Counted on the page, at each switch.
 */
export const gainOf = (
  rows: ReadonlyArray<RecipeRow>,
  preview: RecipePreview,
): { readonly files: number; readonly folders: number } => {
  let files = 0
  let folders = 0
  for (const row of rows) {
    if (!row.taken) continue
    files += row.files
    if (preview.noClone === null) folders += row.folders
  }
  return { files, folders }
}

/**
 * `recipe` with `name` taken or left: a choice is kept only where it disagrees with what a new
 * worktree gets by default.
 */
export const withChoice = (recipe: WorktreeRecipe, name: string, take: boolean): WorktreeRecipe => {
  const others = recipe.choices.filter((choice) => choice.name !== name)
  return {
    ...recipe,
    choices: take === takenByDefault(name) ? others : [...others, { name, take }],
  }
}

/** The same recipe, field by field (a draft is compared with what was saved). */
export const sameRecipe = (a: WorktreeRecipe, b: WorktreeRecipe): boolean =>
  JSON.stringify({
    ...a,
    choices: a.choices.toSorted((x, y) => x.name.localeCompare(y.name)),
  }) ===
  JSON.stringify({
    ...b,
    choices: b.choices.toSorted((x, y) => x.name.localeCompare(y.name)),
  })

/** The most ports a worktree holds. */
export const PORTS_AT_MOST = 10

/** `recipe` with the ports typed in its field, kept between 0 and `PORTS_AT_MOST`. */
export const withPorts = (recipe: WorktreeRecipe, typed: string): WorktreeRecipe => {
  const count = Number.parseInt(typed, 10)
  return {
    ...recipe,
    ports: Number.isNaN(count) ? 0 : Math.min(PORTS_AT_MOST, Math.max(0, count)),
  }
}

/**
 * `recipe` with its variable at `index` replaced, added (`index` past the end) or removed
 * (`null`).
 */
export const withEnv = (
  recipe: WorktreeRecipe,
  index: number,
  variable: WorktreeRecipe["env"][number] | null,
): WorktreeRecipe => {
  const env = [...recipe.env]
  if (variable === null) env.splice(index, 1)
  else env[index] = variable
  return { ...recipe, env }
}

/** How long a setup may run when I first type one, in minutes. */
export const SETUP_MINUTES_AT_FIRST = 10

/** `recipe` with the setup command typed in its field: none when the field is empty. */
export const withSetup = (recipe: WorktreeRecipe, command: string): WorktreeRecipe => ({
  ...recipe,
  setup:
    command === ""
      ? null
      : { command, timeoutMinutes: recipe.setup?.timeoutMinutes ?? SETUP_MINUTES_AT_FIRST },
})

/** `recipe` with the minutes typed for its setup, kept between 1 and 60; nothing without a setup. */
export const withSetupMinutes = (recipe: WorktreeRecipe, typed: string): WorktreeRecipe => {
  if (recipe.setup === null) return recipe
  const minutes = Number.parseInt(typed, 10)
  return {
    ...recipe,
    setup: {
      ...recipe.setup,
      timeoutMinutes: Number.isNaN(minutes) ? 1 : Math.min(60, Math.max(1, minutes)),
    },
  }
}
