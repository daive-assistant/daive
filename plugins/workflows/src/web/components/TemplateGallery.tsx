import { type CatalogSnapshot, subjectKey } from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import { Button, Chip } from "@daive/sdk/ui"
import { hrefOf, useTargetKindIcon } from "@daive/sdk/web"
import { LayoutTemplate, TriangleAlert } from "lucide-react"
import { WorkflowsMessages } from "../../messages.ts"
import { allSteps } from "../../shared/document.ts"
import { TEMPLATES, type WorkflowTemplate } from "../../shared/templates.ts"
import { newRoute } from "../routes.ts"

/** The actions and functions a template calls that this project does not have, by their keys. */
const missingOf = (template: WorkflowTemplate, catalog: CatalogSnapshot): ReadonlyArray<string> => {
  const has = new Set([
    ...catalog.launchables.map((one) => subjectKey(one.subject)),
    ...catalog.functions.map((one) => one.id),
  ])
  const called = allSteps(template.document.steps).flatMap(({ step }) =>
    step.kind === "action" ? [step.action] : step.kind === "function" ? [step.function] : [],
  )
  return [...new Set(called)].filter((one) => !has.has(one))
}

/** The workflows to start from, each a card; one that calls what I do not have says so. */
export const TemplateGallery = ({ catalog }: { readonly catalog: CatalogSnapshot | null }) => {
  const t = useT(WorkflowsMessages)
  const text = useText()
  const iconOf = useTargetKindIcon()
  return (
    <ul className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
      {TEMPLATES.map((template) => {
        const missing = catalog === null ? [] : missingOf(template, catalog)
        const kinds = [...new Set((template.document.bindings ?? []).map((one) => one.kind))]
        return (
          <li
            key={template.id}
            className="flex flex-col gap-3 rounded-xl border border-default bg-raised p-4 shadow-xs"
          >
            <div className="flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-tint-sky text-tint-sky-fg">
                <LayoutTemplate aria-hidden className="size-[18px]" />
              </span>
              <div className="min-w-0">
                <h3 className="text-body font-medium text-primary">
                  <TextView text={template.label} />
                </h3>
                <p className="text-small text-secondary">
                  <TextView text={template.description} />
                </p>
              </div>
            </div>
            <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
              {kinds.map((kind) => {
                const info = catalog?.targetKinds.find((one) => one.kind === kind)
                return (
                  <Chip key={kind} icon={iconOf(kind)}>
                    {info === undefined ? kind : text(info.label)}
                  </Chip>
                )
              })}
              <span className="px-0.5 text-small text-tertiary">
                {t("list.steps", { count: allSteps(template.document.steps).length })}
              </span>
              {missing.length === 0 ? null : (
                <Chip icon={TriangleAlert} tone="warning" title={missing.join(", ")}>
                  {t("list.needs", { what: missing.join(", ") })}
                </Chip>
              )}
            </div>
            <Button
              className="self-end"
              variant="secondary"
              size="sm"
              href={hrefOf(newRoute({ template: template.id }))}
            >
              {t("list.useTemplate")}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
