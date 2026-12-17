/**
 * A checker of JSON values against the usual subset of JSON Schema, for `claude.ask`: what a model
 * gives is checked here and its mistakes told back to it. Pure. A keyword outside the subset
 * (`format`, `dependencies`, `if`/`then`…) is ignored; a `$ref` outside the schema's own
 * `$defs` / `definitions` is a problem of the schema (`schemaProblems`), not of the value.
 */

type Schema = { readonly [keyword: string]: unknown }

const isObject = (value: unknown): value is { readonly [key: string]: unknown } =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const typeOf = (value: unknown): string =>
  value === null
    ? "null"
    : Array.isArray(value)
      ? "array"
      : typeof value === "number" && Number.isInteger(value)
        ? "integer"
        : typeof value

const matchesType = (value: unknown, type: string): boolean =>
  type === "number" ? typeof value === "number" : typeOf(value) === type

const MAX_DEPTH = 40

const refOf = (root: Schema, ref: string): Schema | null => {
  if (!ref.startsWith("#/")) return null
  let at: unknown = root
  for (const part of ref.slice(2).split("/")) {
    const key = part.replaceAll("~1", "/").replaceAll("~0", "~")
    if (!isObject(at) || !Object.hasOwn(at, key)) return null
    at = at[key]
  }
  return isObject(at) ? at : null
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** What is wrong with `value` against `schema`, one sentence per problem, with its path. */
export const valueProblems = (root: unknown, value: unknown): ReadonlyArray<string> => {
  const problems: Array<string> = []
  const walk = (schema: unknown, at: unknown, path: string, depth: number): void => {
    if (schema === true || schema === undefined) return
    if (schema === false) {
      problems.push(`${path}: no value is allowed here`)
      return
    }
    if (!isObject(schema) || depth > MAX_DEPTH) return
    const where = path === "" ? "the answer" : path
    if (typeof schema.$ref === "string") {
      const target = refOf(isObject(root) ? root : {}, schema.$ref)
      if (target !== null) walk(target, at, path, depth + 1)
      return
    }
    const types =
      typeof schema.type === "string"
        ? [schema.type]
        : Array.isArray(schema.type)
          ? schema.type
          : null
    if (types !== null && !types.some((one) => typeof one === "string" && matchesType(at, one))) {
      problems.push(`${where} must be ${types.join(" or ")}, not ${typeOf(at)}`)
      return
    }
    if (Array.isArray(schema.enum) && !schema.enum.some((one) => same(one, at))) {
      problems.push(
        `${where} must be one of ${schema.enum.map((one) => JSON.stringify(one)).join(", ")}`,
      )
    }
    if ("const" in schema && !same(schema.const, at)) {
      problems.push(`${where} must be ${JSON.stringify(schema.const)}`)
    }
    if (Array.isArray(schema.allOf)) {
      for (const part of schema.allOf) walk(part, at, path, depth + 1)
    }
    if (Array.isArray(schema.anyOf)) {
      const fits = schema.anyOf.some((part) => valueProblemsAt(part, at, depth + 1).length === 0)
      if (!fits) problems.push(`${where} fits none of the allowed shapes`)
    }
    if (Array.isArray(schema.oneOf)) {
      const count = schema.oneOf.filter(
        (part) => valueProblemsAt(part, at, depth + 1).length === 0,
      ).length
      if (count !== 1)
        problems.push(`${where} must fit exactly one of the allowed shapes (fits ${count})`)
    }
    if (typeof at === "string") {
      if (typeof schema.minLength === "number" && at.length < schema.minLength) {
        problems.push(`${where} must have at least ${schema.minLength} characters`)
      }
      if (typeof schema.maxLength === "number" && at.length > schema.maxLength) {
        problems.push(`${where} must have at most ${schema.maxLength} characters`)
      }
      if (typeof schema.pattern === "string") {
        try {
          if (!new RegExp(schema.pattern, "u").test(at)) {
            problems.push(`${where} must match the pattern ${schema.pattern}`)
          }
        } catch {
          // A pattern JavaScript cannot read is a problem of the schema: not held against the value.
        }
      }
    }
    if (typeof at === "number") {
      if (typeof schema.minimum === "number" && at < schema.minimum) {
        problems.push(`${where} must be at least ${schema.minimum}`)
      }
      if (typeof schema.maximum === "number" && at > schema.maximum) {
        problems.push(`${where} must be at most ${schema.maximum}`)
      }
      if (typeof schema.exclusiveMinimum === "number" && at <= schema.exclusiveMinimum) {
        problems.push(`${where} must be more than ${schema.exclusiveMinimum}`)
      }
      if (typeof schema.exclusiveMaximum === "number" && at >= schema.exclusiveMaximum) {
        problems.push(`${where} must be less than ${schema.exclusiveMaximum}`)
      }
    }
    if (Array.isArray(at)) {
      if (typeof schema.minItems === "number" && at.length < schema.minItems) {
        problems.push(`${where} must have at least ${schema.minItems} items`)
      }
      if (typeof schema.maxItems === "number" && at.length > schema.maxItems) {
        problems.push(`${where} must have at most ${schema.maxItems} items`)
      }
      if (
        schema.uniqueItems === true &&
        new Set(at.map((one) => JSON.stringify(one))).size < at.length
      ) {
        problems.push(`${where} must have no duplicate`)
      }
      const prefix = Array.isArray(schema.prefixItems) ? schema.prefixItems : []
      const tuple = Array.isArray(schema.items) ? schema.items : prefix
      at.forEach((item, index) => {
        const own = tuple[index]
        if (own !== undefined) walk(own, item, `${path}[${index}]`, depth + 1)
        else if (!Array.isArray(schema.items))
          walk(schema.items, item, `${path}[${index}]`, depth + 1)
      })
    }
    if (isObject(at)) {
      const properties = isObject(schema.properties) ? schema.properties : {}
      if (Array.isArray(schema.required)) {
        for (const name of schema.required) {
          if (typeof name === "string" && !Object.hasOwn(at, name)) {
            problems.push(`${where} lacks the property ${name}`)
          }
        }
      }
      for (const [name, item] of Object.entries(at)) {
        const child = path === "" ? name : `${path}.${name}`
        if (Object.hasOwn(properties, name)) walk(properties[name], item, child, depth + 1)
        else if (schema.additionalProperties === false) {
          problems.push(`${where} has the property ${name}, which is not allowed`)
        } else if (isObject(schema.additionalProperties)) {
          walk(schema.additionalProperties, item, child, depth + 1)
        }
      }
    }
  }
  /** The problems of `at` against one alternative, without keeping them. */
  const valueProblemsAt = (schema: unknown, at: unknown, depth: number) => {
    const before = problems.length
    walk(schema, at, "", depth)
    return problems.splice(before)
  }
  walk(root, value, "", 0)
  return problems
}

/**
 * What is wrong with the schema itself: not a schema, or a `$ref` the checker cannot follow.
 * Said once, before any question is asked.
 */
export const schemaProblems = (root: unknown): ReadonlyArray<string> => {
  if (typeof root === "boolean") return []
  if (!isObject(root)) return ["The schema must be a JSON Schema object."]
  const problems: Array<string> = []
  const visit = (schema: unknown, depth: number): void => {
    if (depth > MAX_DEPTH) return
    if (Array.isArray(schema)) {
      for (const one of schema) visit(one, depth + 1)
      return
    }
    if (!isObject(schema)) return
    if (typeof schema.$ref === "string" && refOf(root, schema.$ref) === null) {
      problems.push(
        `The schema's $ref ${schema.$ref} points nowhere: only #/$defs/… and #/definitions/… are followed.`,
      )
    }
    for (const value of Object.values(schema)) visit(value, depth + 1)
  }
  visit(root, 0)
  return problems
}

/**
 * A value that fits `schema`, as plausible as can be made from it: what a test of `claude.ask`
 * answers. The first of an `enum`, a `const`, an example or default when the schema gives one.
 */
export const exampleOf = (root: unknown, depth = 0): unknown => {
  const walk = (schema: unknown, level: number): unknown => {
    if (!isObject(schema) || level > 8) return null
    if (typeof schema.$ref === "string") {
      const target = refOf(isObject(root) ? root : {}, schema.$ref)
      return target === null ? null : walk(target, level + 1)
    }
    if ("const" in schema) return schema.const
    if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0]
    if (Array.isArray(schema.examples) && schema.examples.length > 0) return schema.examples[0]
    if ("default" in schema) return schema.default
    for (const key of ["anyOf", "oneOf"] as const) {
      const options = schema[key]
      if (Array.isArray(options) && options.length > 0) return walk(options[0], level + 1)
    }
    const type = Array.isArray(schema.type)
      ? schema.type.find((one) => one !== "null")
      : schema.type
    switch (type) {
      case "string":
        return "Simulated answer."
      case "integer":
      case "number":
        return typeof schema.minimum === "number" ? schema.minimum : 0
      case "boolean":
        return true
      case "null":
        return null
      case "array": {
        const min = typeof schema.minItems === "number" ? schema.minItems : 0
        return Array.from({ length: Math.min(min, 3) }, () => walk(schema.items, level + 1))
      }
      default: {
        const properties = isObject(schema.properties) ? schema.properties : {}
        const required = Array.isArray(schema.required) ? schema.required : Object.keys(properties)
        return Object.fromEntries(
          required
            .filter((name): name is string => typeof name === "string")
            .map((name) => [name, walk(properties[name], level + 1)]),
        )
      }
    }
  }
  return walk(root, depth)
}

/**
 * The JSON value in a model's answer: the whole text, or a fenced block, or the first object or
 * array it contains. `undefined` when there is none.
 */
export const jsonIn = (text: string): unknown => {
  const attempts: Array<string> = [text.trim()]
  const fenced = /```(?:json)?\s*\n?([\s\S]*?)```/i.exec(text)
  if (fenced?.[1] !== undefined) attempts.push(fenced[1].trim())
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt)
    } catch {
      // Next attempt.
    }
  }
  // The first balanced object or array, quotes taken into account.
  for (let start = 0; start < text.length; start++) {
    const open = text[start]
    if (open !== "{" && open !== "[") continue
    const close = open === "{" ? "}" : "]"
    let depth = 0
    let inString = false
    for (let index = start; index < text.length; index++) {
      const char = text[index]
      if (inString) {
        if (char === "\\") index++
        else if (char === '"') inString = false
      } else if (char === '"') inString = true
      else if (char === open) depth++
      else if (char === close && --depth === 0) {
        try {
          return JSON.parse(text.slice(start, index + 1))
        } catch {
          break
        }
      }
    }
  }
  return undefined
}
