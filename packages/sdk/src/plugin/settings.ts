import { isWebOrigin, type SettingsField, type Text } from "../contracts/index.ts"

/** A field of `SettingsField` of the type `T`. */
type FieldOf<T extends SettingsField["type"]> = Extract<SettingsField, { readonly type: T }>

/** A field as it is declared: its name is its key in the plugin's `settings`. */
type Unnamed<F> = F extends unknown ? Omit<F, "name"> : never

/**
 * A setting as a plugin declares it (`setting.text(…)`), with the type its value is read as
 * (`A`): its key in `definePlugin`'s `settings` is its name.
 */
export interface SettingDecl<A> {
  readonly _tag: "Setting"
  readonly field: Unnamed<Exclude<SettingsField, { readonly type: "secret" }>>
  /** The type of its value, never there at run time. */
  readonly "~value"?: A
}

/** A secret as a plugin declares it (`setting.secret(…)`): kept in the vault, never read. */
export interface SecretDecl {
  readonly _tag: "Secret"
  readonly field: Unnamed<FieldOf<"secret">>
}

/** The settings of a plugin, by name: lower camel case, the key in its settings file or the vault. */
export type SettingsDeclaration = Readonly<Record<string, SettingDecl<unknown> | SecretDecl>>

/** One setting of a plugin's handle (`Plugin.settings.url`): what `PluginSettings.read` reads. */
export interface SettingRef<A> {
  readonly _tag: "SettingRef"
  readonly plugin: string
  readonly name: string
  readonly field: SettingsField
  /** The type of its value, never there at run time. */
  readonly "~value"?: A
}

/** One secret of a plugin's handle (`Plugin.settings.token`): what `PluginSettings.secret` names. */
export interface SecretRef {
  readonly _tag: "SecretRef"
  readonly plugin: string
  readonly name: string
}

/** The references of the settings `S`, by name. */
export type SettingRefs<S> = S extends SettingsDeclaration
  ? {
      readonly [K in keyof S]: S[K] extends SecretDecl
        ? SecretRef
        : S[K] extends SettingDecl<infer A>
          ? SettingRef<A>
          : never
    }
  : // biome-ignore lint/complexity/noBannedTypes: a plugin that declares no setting has none
    {}

/** What may be read at once: some references of one plugin's settings, by name. */
export type AnySettingRefs = Readonly<Record<string, SettingRef<unknown> | SecretRef>>

/** The values of the references `R`, by name, as `PluginSettings.read` gives them: secrets aside. */
export type SettingsValuesOf<R> = {
  readonly [K in keyof R as R[K] extends SettingRef<unknown> ? K : never]: R[K] extends SettingRef<
    infer A
  >
    ? A
    : never
}

/** What every setting may say of itself. */
interface Base {
  readonly label: Text
  /** One help line under the field. */
  readonly help?: Text
  /** Fields with the same section are grouped under it, in order. */
  readonly section?: Text
}

/** A setting that may decide what acts without asking me. */
interface PermissionBase extends Base {
  /** It does: Settings › Permissions shows it too. */
  readonly permission?: boolean
}

interface TextOptions extends Base {
  readonly placeholder?: string
  /** A regular expression the value must match. */
  readonly pattern?: string
  readonly required?: boolean
  readonly default?: string
}

type UrlOptions = Omit<TextOptions, "pattern">

interface NumberOptions extends Base {
  readonly default: number
  readonly min?: number
  readonly max?: number
  readonly step?: number
  readonly unit?: Text
}

interface ListOptions extends Base {
  readonly placeholder?: string
  readonly default?: ReadonlyArray<string>
  /** Each item is a filter of this grammar, as text: one that does not parse is refused. */
  readonly grammar?: NonNullable<FieldOf<"list">["grammar"]>
}

interface PathOptions extends Base {
  readonly directory: boolean
  readonly default?: string
}

/** A text with a default always reads as one; without, it reads `null` while it is empty. */
type TextValue<O> = O extends { readonly default: string } ? string : string | null

const declared = <A>(field: SettingDecl<A>["field"]): SettingDecl<A> => ({ _tag: "Setting", field })

/**
 * The settings a plugin declares (`definePlugin(id, { settings: { url: setting.url({ … }) } })`),
 * each read typed, its default filled and its bounds kept (`valuesOf`).
 */
export const setting = {
  /** A line of text, trimmed; empty, its `default`, or `null`. */
  text: <const O extends TextOptions>(options: O): SettingDecl<TextValue<O>> =>
    declared({ type: "text", ...options }),
  /** An http(s) address, trimmed: anything else reads as its `default`, or `null`. */
  url: <const O extends UrlOptions>(options: O): SettingDecl<TextValue<O>> =>
    declared({ type: "text", format: "url", ...options }),
  /**
   * A secret, kept in the vault and never read: a request names it (`PluginSettings.secret`).
   * `sentTo` says where it goes, an address or the name of the setting that holds it.
   */
  secret: (
    options: Base & { readonly required?: boolean; readonly sentTo?: string },
  ): SecretDecl => ({
    _tag: "Secret",
    field: { type: "secret", ...options },
  }),
  /** A number: one that is not reads as its `default`; within its bounds, whole when `step` is. */
  number: (options: NumberOptions): SettingDecl<number> => declared({ type: "number", ...options }),
  toggle: (options: PermissionBase & { readonly default: boolean }): SettingDecl<boolean> =>
    declared({ type: "toggle", ...options }),
  /** One of `options`: anything else reads as its `default`. */
  select: <const V extends string>(
    options: PermissionBase & {
      readonly options: ReadonlyArray<{ readonly value: V; readonly label: Text }>
      readonly default: NoInfer<V>
    },
  ): SettingDecl<V> => declared({ type: "select", ...options }),
  /** Lines of text, each trimmed, the empty ones and the repeated ones left out. */
  list: (options: ListOptions): SettingDecl<ReadonlyArray<string>> =>
    declared({ type: "list", ...options }),
  /**
   * Web origins I trust; none by default, and what is not exactly an origin is left
   * out. Mine alone: a project cannot fix it, and each one I add is confirmed.
   */
  origins: (
    options: Base & { readonly placeholder?: string },
  ): SettingDecl<ReadonlyArray<string>> => declared({ type: "origins", ...options }),
  /** A path on this machine, trimmed; empty, its `default`, or `null`. */
  path: <const O extends PathOptions>(options: O): SettingDecl<TextValue<O>> =>
    declared({ type: "path", ...options }),
}

/** The references of the settings `declaration` of the plugin `plugin`. */
export const settingRefsOf = <S extends SettingsDeclaration>(
  plugin: string,
  declaration: S,
): SettingRefs<S> =>
  Object.fromEntries(
    Object.entries(declaration).map(([name, decl]) => [
      name,
      decl._tag === "Secret"
        ? ({ _tag: "SecretRef", plugin, name } satisfies SecretRef)
        : ({
            _tag: "SettingRef",
            plugin,
            name,
            field: { ...decl.field, name } as SettingsField,
          } satisfies SettingRef<unknown>),
    ]),
  ) as SettingRefs<S>

/** The fields of the settings `declaration`, in its order: what the core reads. */
export const settingsFieldsOf = (declaration: SettingsDeclaration): ReadonlyArray<SettingsField> =>
  Object.entries(declaration).map(([name, decl]) => ({ ...decl.field, name }) as SettingsField)

const isHttpUrl = (text: string): boolean => {
  try {
    const url = new URL(text)
    return url.protocol === "http:" || url.protocol === "https:"
  } catch {
    return false
  }
}

/** A trimmed text, or what an empty one reads as. */
const textOf = (raw: unknown, fallback: string | null): string | null => {
  const text = typeof raw === "string" ? raw.trim() : ""
  return text === "" ? fallback : text
}

/** The value of `field` read from `raw`: never a failure, what does not decode is its default. */
const fieldValueOf = (field: SettingsField, raw: unknown): unknown => {
  switch (field.type) {
    case "text": {
      const fallback = field.default ?? null
      const text = textOf(raw, fallback)
      return field.format === "url" && text !== null && text !== fallback && !isHttpUrl(text)
        ? fallback
        : text
    }
    case "path":
      return textOf(raw, field.default ?? null)
    case "secret":
      return undefined
    case "number": {
      const fallback = field.default ?? field.min ?? 0
      const finite = typeof raw === "number" && Number.isFinite(raw) ? raw : fallback
      const bounded = Math.min(field.max ?? finite, Math.max(field.min ?? finite, finite))
      return field.step !== undefined && Number.isInteger(field.step)
        ? Math.round(bounded)
        : bounded
    }
    case "toggle":
      return typeof raw === "boolean" ? raw : field.default
    case "select":
      return typeof raw === "string" && field.options.some((option) => option.value === raw)
        ? raw
        : field.default
    case "list": {
      if (!Array.isArray(raw) || !raw.every((item) => typeof item === "string")) {
        return field.default ?? []
      }
      return [...new Set(raw.map((item) => item.trim()).filter((item) => item !== ""))]
    }
    case "origins":
      return Array.isArray(raw)
        ? [...new Set(raw.filter((item) => typeof item === "string" && isWebOrigin(item)))]
        : []
  }
}

/**
 * The values of the settings `refs` read from `raw` (what the core keeps: defaults, then saved,
 * then what the project fixes), typed. Pure, and never a failure: a text is trimmed, empty it is
 * its default or `null`; an address that is not http(s) is its default or `null`; a number that is
 * not one is its default, then kept within `min` and `max`, then whole when `step` is; a list is
 * trimmed, its empty and repeated items left out, absent its default or none; a toggle is a
 * boolean; a choice outside the options is its default; any value that does not decode is its
 * default. Secrets are left out.
 */
export const valuesOf = <R extends AnySettingRefs>(
  refs: R,
  raw: Readonly<Record<string, unknown>>,
): SettingsValuesOf<R> =>
  Object.fromEntries(
    Object.entries(refs).flatMap(([key, ref]) =>
      ref._tag === "SecretRef"
        ? []
        : [
            [
              key,
              fieldValueOf(ref.field, Object.hasOwn(raw, ref.name) ? raw[ref.name] : undefined),
            ],
          ],
    ),
  ) as SettingsValuesOf<R>
