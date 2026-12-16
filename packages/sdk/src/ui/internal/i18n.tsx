/**
 * The UI's single door to the i18n module (`../../i18n`): every component imports the i18n names from
 * here, and nothing else in the UI reaches the i18n module directly. The hooks throw outside
 * an `I18nProvider`, so components and their tests render inside one.
 */
export {
  type Catalog,
  defineMessages,
  type Formatters,
  type Language,
  type Text,
} from "../../i18n/index.ts"
export { useFormatters, useLanguage, useT, useText } from "../../i18n/react.tsx"
