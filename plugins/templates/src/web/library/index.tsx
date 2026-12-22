/**
 * What a template is bundled with, as `@daive/templates`: the ready components, and what mounts it
 * in its frame. It imports React alone, and never the rest of the plugin.
 */
export * from "./components.tsx"
export { mountTemplate, type TemplateProps } from "./mount.tsx"
