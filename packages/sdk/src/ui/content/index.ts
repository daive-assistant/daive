/**
 * The heavy part of the components, imported apart (and lazily by the pages that can): Markdown
 * brings react-markdown and its parser.
 */
export { type CodeOf, Markdown, type MarkdownProps } from "./Markdown.tsx"
export { type ReferenceMatch, splitStable } from "./markdownRules.ts"
