/**
 * A sentence for a person. The i18n module owns it and renders it in the reader's language; the
 * contracts re-export it so that schemas and the code that builds them import one module.
 */
export {
  isLiteral,
  isTextKey,
  Language,
  literal,
  Text,
  TextKey,
  TextLiteral,
  TextParam,
  type TextParams,
  t,
} from "../../i18n/index.ts"
