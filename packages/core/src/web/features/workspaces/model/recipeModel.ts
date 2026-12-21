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
