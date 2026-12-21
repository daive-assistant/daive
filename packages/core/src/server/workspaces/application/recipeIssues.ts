import {
  type Issue,
  issueOf,
  RecipeName,
  WorkspacesMessages,
  type WorktreeRecipe,
} from "@daive/sdk/contracts"
import { Schema } from "effect"
import { CLAUDE_CODE_ALLOW, pick } from "../../platform/index.ts"

/** The most choices, variables and characters a recipe holds. */
export const CHOICES_AT_MOST = 200
export const ENV_AT_MOST = 20
export const ENV_VALUE_AT_MOST = 200
export const SETUP_AT_MOST = 500

/** `{port}`, `{port+N}`, `{name}`: what a value may ask for. */
const PLACEHOLDER = /\{(port(?:\+(\d{1,3}))?|name)\}/g

/** A name Daive or the programs it starts keep for themselves: `DAIVE_*`, or what a child always gets. */
export const isReservedEnvName = (name: string): boolean =>
  name.startsWith("DAIVE_") || Object.keys(pick({ [name]: "x" }, CLAUDE_CODE_ALLOW)).length > 0

const oneLine = (text: string) =>
  !text.includes("\n") && !text.includes("\r") && !text.includes("\0")

/**
 * What is wrong with a recipe, by field (`choices.0.name`, `env.1.value`, `setup.command`). Pure:
 * the page's save and the server's both say the same.
 */
export const recipeIssues = (recipe: WorktreeRecipe): ReadonlyArray<Issue> => {
  const issues: Array<Issue> = []
  if (recipe.choices.length > CHOICES_AT_MOST) {
    issues.push(
      issueOf(
        WorkspacesMessages.text("recipe.choicesTooMany", { max: CHOICES_AT_MOST }),
        "choices",
      ),
    )
  }
  const named = new Set<string>()
  recipe.choices.forEach((choice, index) => {
    if (!Schema.is(RecipeName)(choice.name)) {
      issues.push(issueOf(WorkspacesMessages.text("recipe.name"), `choices.${index}.name`))
    } else if (named.has(choice.name)) {
      issues.push(
        issueOf(
          WorkspacesMessages.text("recipe.choiceTwice", { name: choice.name }),
          `choices.${index}.name`,
        ),
      )
    }
    named.add(choice.name)
  })
  if (recipe.env.length > ENV_AT_MOST) {
    issues.push(issueOf(WorkspacesMessages.text("recipe.envTooMany", { max: ENV_AT_MOST }), "env"))
  }
  const set = new Set<string>()
  recipe.env.forEach((variable, index) => {
    if (isReservedEnvName(variable.name)) {
      issues.push(
        issueOf(
          WorkspacesMessages.text("recipe.envReserved", { name: variable.name }),
          `env.${index}.name`,
        ),
      )
    } else if (set.has(variable.name)) {
      issues.push(
        issueOf(
          WorkspacesMessages.text("recipe.envTwice", { name: variable.name }),
          `env.${index}.name`,
        ),
      )
    }
    set.add(variable.name)
    if (variable.value.length > ENV_VALUE_AT_MOST || !oneLine(variable.value)) {
      issues.push(
        issueOf(
          WorkspacesMessages.text("recipe.envValue", { max: ENV_VALUE_AT_MOST }),
          `env.${index}.value`,
        ),
      )
    }
    for (const match of variable.value.matchAll(PLACEHOLDER)) {
      const offset = match[2]
      if (offset !== undefined && Number(offset) >= recipe.ports) {
        issues.push(
          issueOf(
            WorkspacesMessages.text("recipe.envTemplate", {
              template: match[0],
              ports: recipe.ports,
            }),
            `env.${index}.value`,
          ),
        )
      } else if (match[1] !== "name" && recipe.ports === 0) {
        issues.push(
          issueOf(
            WorkspacesMessages.text("recipe.envTemplate", { template: match[0], ports: 0 }),
            `env.${index}.value`,
          ),
        )
      }
    }
  })
  if (
    recipe.setup !== null &&
    (recipe.setup.command.trim() === "" ||
      recipe.setup.command.length > SETUP_AT_MOST ||
      !oneLine(recipe.setup.command))
  ) {
    issues.push(
      issueOf(WorkspacesMessages.text("recipe.setupLine", { max: SETUP_AT_MOST }), "setup.command"),
    )
  }
  return issues
}
