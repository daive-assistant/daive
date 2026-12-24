import { isRequiredField, type RecordType } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  Badge,
  Button,
  Card,
  IconButton,
  Input,
  List,
  Menu,
  type MenuEntry,
  movedTo,
  Row,
  Switch,
} from "@daive/sdk/ui"
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Columns2,
  EllipsisVertical,
  EyeOff,
  Plus,
  Square,
  Trash2,
} from "lucide-react"
import { StoresMessages } from "../../../messages.ts"
import { placed, unplacedIn } from "../../../shared/layout.ts"
import { fieldAt, pathsOf, type Shapes } from "../../../shared/paths.ts"
import type { PlacedField, Section } from "../../../shared/store.ts"
import {
  addSection,
  place,
  removeSection,
  retitle,
  shiftSection,
  takeOut,
  widen,
} from "../../model/arrange.ts"
import { FieldAdder } from "./FieldAdder.tsx"

type Sections = ReadonlyArray<Section>

/**
 * The sections of a form or of a page: their fields in order, moved by hand or by their menu. A
 * field that must hold a value cannot leave a form.
 */
export const SectionsEditor = ({
  type,
  shapes,
  what,
  sections,
  onChange,
}: {
  readonly type: RecordType
  readonly shapes: Shapes
  readonly what: "form" | "page"
  readonly sections: Sections
  readonly onChange: (sections: Sections) => void
}) => {
  const t = useT(StoresMessages)
  const hidden = unplacedIn(type, sections)
  const calledOf = (path: string) => fieldAt(type, path, shapes)?.label ?? path
  // A form holds the fields of the item; a page shows what they hold and point to as well.
  const inPlace = new Set(sections.flatMap((one) => one.fields.map(({ field }) => field)))
  const paths = what === "form" ? [] : pathsOf(type, shapes).filter((path) => !inPlace.has(path))
  const add = (field: PlacedField) =>
    onChange(
      sections.length === 0 ? [{ fields: [field] }] : place(sections, field, sections.length - 1),
    )
  const nameOf = (section: Section, at: number) =>
    section.title ?? t("arrange.section", { n: at + 1 })

  const fieldMenu = (name: string, at: number, half: boolean): ReadonlyArray<MenuEntry> => [
    {
      key: "width",
      label: t(half ? "arrange.whole" : "arrange.half"),
      icon: half ? Square : Columns2,
      onSelect: () => onChange(widen(sections, name, !half)),
    },
    ...sections.flatMap((other, to) =>
      to === at
        ? []
        : [
            {
              key: `to-${to}`,
              label: t("arrange.moveTo", { name: nameOf(other, to) }),
              icon: ArrowRight,
              onSelect: () =>
                onChange(
                  place(sections, half ? { field: name, width: "half" } : { field: name }, to),
                ),
            },
          ],
    ),
    ...(what === "form" && isRequiredField(type, name)
      ? []
      : [
          { type: "separator" as const, key: "last" },
          {
            key: "hide",
            label: t("arrange.hide"),
            icon: EyeOff,
            onSelect: () => onChange(takeOut(sections, name)),
          },
        ]),
  ]

  return (
    <div className="flex flex-col gap-4">
      {sections.map((section, at) => {
        const label = nameOf(section, at)
        const names = section.fields.map((one) => one.field)
        // Deleting a section hides its fields: a form cannot lose one it must have.
        const kept = what === "form" && names.some((name) => isRequiredField(type, name))
        return (
          <Card key={at} padding="none">
            <section aria-label={label} className="flex flex-col gap-3 p-3">
              <div className="flex items-center gap-2">
                <Input
                  size="sm"
                  className="min-w-0 flex-1"
                  aria-label={t("arrange.title", { name: label })}
                  placeholder={t("arrange.untitled")}
                  value={section.title ?? ""}
                  onChange={({ target }) =>
                    onChange(retitle(sections, at, { title: target.value }))
                  }
                />
                <Menu
                  align="end"
                  aria-label={t("arrange.actions", { name: label })}
                  trigger={
                    <IconButton
                      size="sm"
                      icon={EllipsisVertical}
                      label={t("arrange.actions", { name: label })}
                    />
                  }
                  items={[
                    {
                      key: "up",
                      label: t("arrange.up"),
                      icon: ArrowUp,
                      disabled: at === 0,
                      onSelect: () => onChange(shiftSection(sections, at, -1)),
                    },
                    {
                      key: "down",
                      label: t("arrange.down"),
                      icon: ArrowDown,
                      disabled: at === sections.length - 1,
                      onSelect: () => onChange(shiftSection(sections, at, 1)),
                    },
                    { type: "separator", key: "last" },
                    {
                      key: "remove",
                      label: t("arrange.remove"),
                      icon: Trash2,
                      tone: "danger",
                      ...(kept ? { disabled: true, description: t("arrange.removeKept") } : {}),
                      onSelect: () => onChange(removeSection(sections, at)),
                    },
                  ]}
                />
              </div>
              <Input
                size="sm"
                aria-label={t("arrange.description", { name: label })}
                placeholder={t("arrange.noDescription")}
                value={section.description ?? ""}
                onChange={({ target }) =>
                  onChange(retitle(sections, at, { description: target.value }))
                }
              />
              {what === "page" ? (
                <Switch
                  label={t("arrange.aside")}
                  checked={section.aside === true}
                  onChange={(aside) => onChange(retitle(sections, at, { aside }))}
                />
              ) : null}
              {section.fields.length === 0 ? (
                <p className="text-small text-tertiary">{t("arrange.empty")}</p>
              ) : (
                <List
                  aria-label={label}
                  items={section.fields}
                  getKey={(one) => one.field}
                  sortable={{
                    nameOf: (one) => calledOf(one.field),
                    onMove: async (moving, to) => {
                      const order = movedTo(names, moving, to.index)
                      onChange(
                        sections.map((one, index) =>
                          index === at
                            ? {
                                ...one,
                                fields: order.flatMap((name) =>
                                  one.fields.filter((held) => held.field === name),
                                ),
                              }
                            : one,
                        ),
                      )
                      return null
                    },
                  }}
                  renderRow={(one, { sort }) => {
                    const name = calledOf(one.field)
                    const half = one.width === "half"
                    return (
                      <Row
                        leading={sort?.handle}
                        title={name}
                        badges={
                          half && section.aside !== true ? (
                            <Badge>{t("arrange.halfBadge")}</Badge>
                          ) : undefined
                        }
                        controls={
                          <Menu
                            align="end"
                            aria-label={t("arrange.fieldActions", { name })}
                            trigger={
                              <IconButton
                                size="sm"
                                icon={EllipsisVertical}
                                label={t("arrange.fieldActions", { name })}
                              />
                            }
                            items={[...(sort?.menu ?? []), ...fieldMenu(one.field, at, half)]}
                          />
                        }
                      />
                    )
                  }}
                />
              )}
            </section>
          </Card>
        )
      })}
      <div>
        <Button size="sm" icon={Plus} onClick={() => onChange(addSection(sections))}>
          {t("arrange.add")}
        </Button>
      </div>
      {hidden.length === 0 ? null : (
        <section aria-label={t("arrange.hidden")} className="flex flex-col gap-2">
          <h3 className="text-label font-medium text-primary">{t("arrange.hidden")}</h3>
          <p className="text-small text-secondary">{t("arrange.hiddenHelp")}</p>
          <div className="flex flex-wrap gap-2">
            {hidden.map((name) => (
              <Button key={name} size="sm" icon={Plus} onClick={() => add(placed(type, name))}>
                {calledOf(name)}
              </Button>
            ))}
          </div>
        </section>
      )}
      <FieldAdder
        type={type}
        shapes={shapes}
        paths={paths}
        label={t("arrange.addInside")}
        onAdd={(field) => add({ field })}
      />
    </div>
  )
}
