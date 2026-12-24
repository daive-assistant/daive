import type { PlacedField, Section } from "../../shared/store.ts"

/** The gestures of the editor of a form or a page: each gives the sections as they become. Pure. */

type Sections = ReadonlyArray<Section>

const onSection = (sections: Sections, at: number, change: (section: Section) => Section) =>
  sections.map((one, index) => (index === at ? change(one) : one))

/** Puts `field` in the section `to`, at `index` or last; taken from where it was. */
export const place = (
  sections: Sections,
  field: PlacedField,
  to: number,
  index?: number,
): Sections =>
  onSection(
    sections.map((one) => ({
      ...one,
      fields: one.fields.filter((held) => held.field !== field.field),
    })),
    to,
    (section) => ({ ...section, fields: section.fields.toSpliced(index ?? Infinity, 0, field) }),
  )

export const takeOut = (sections: Sections, field: string): Sections =>
  sections.map((one) => ({ ...one, fields: one.fields.filter((held) => held.field !== field) }))

/** A field on half a line, or on a whole one. */
export const widen = (sections: Sections, field: string, half: boolean): Sections =>
  sections.map((one) => ({
    ...one,
    fields: one.fields.map((held) =>
      held.field !== field ? held : half ? { field, width: "half" as const } : { field },
    ),
  }))

/** The words of a section and its column; an empty text says nothing. */
export const retitle = (
  sections: Sections,
  at: number,
  change: { readonly title?: string; readonly description?: string; readonly aside?: boolean },
): Sections =>
  onSection(sections, at, (section) => {
    const { title, description, aside, fields } = {
      ...section,
      ...change,
    }
    return {
      ...(title === undefined || title === "" ? {} : { title }),
      ...(description === undefined || description === "" ? {} : { description }),
      ...(aside === true ? { aside: true as const } : {}),
      fields,
    }
  })

export const addSection = (sections: Sections): Sections => [...sections, { fields: [] }]

export const removeSection = (sections: Sections, at: number): Sections => sections.toSpliced(at, 1)

/** A section one place up (`-1`) or down (`1`). */
export const shiftSection = (sections: Sections, at: number, by: -1 | 1): Sections => {
  const moved = sections[at]
  const to = at + by
  return moved === undefined || to < 0 || to >= sections.length
    ? sections
    : sections.toSpliced(at, 1).toSpliced(to, 0, moved)
}
