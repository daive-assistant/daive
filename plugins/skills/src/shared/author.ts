import { renderTemplate } from "@daive/sdk/contracts"

/** The first message of "Create with Claude", until I write my own in the settings. */
export const AUTHOR_PROMPT_DEFAULT =
  'I want to create the skill "{{ name }}". What it should do: {{ description }}'

/** What the setting `authorPrompt` must match: it says both `{{ name }}` and `{{ description }}`. */
export const AUTHOR_PROMPT_PATTERN =
  "^(?=[\\s\\S]*\\{\\{\\s*name\\s*\\}\\})(?=[\\s\\S]*\\{\\{\\s*description\\s*\\}\\})"

/** The first message, with both fields as typed (trimmed): the person's own words, never fenced. */
export const renderAuthorPrompt = (template: string, name: string, description: string): string =>
  renderTemplate(template, [
    { name: "name", value: name.trim(), source: "typed", trust: "own" },
    { name: "description", value: description.trim(), source: "typed", trust: "own" },
  ]).text

/** The command a message starts with (`writing-great-skills`), or `null` when it starts otherwise. */
export const commandOfPrompt = (message: string): string | null =>
  /^\/([^\s/]+)/.exec(message)?.[1] ?? null
