import { identityOf, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import { Button, Card, CodeBlock, CopyChip, PageHeader, SegmentedControl } from "@daive/sdk/ui"
import {
  catalogAtom,
  DockedPage,
  hrefOf,
  namedSchemasAtom,
  type PageProps,
  printType,
  TypeOutline,
  usePageContext,
  usePluginName,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { Copy } from "lucide-react"
import { useState } from "react"
import { SchemaColumns, SchemaIcon, TryValue, UsedBy, useUses } from "../components/SchemaBits.tsx"
import { useRowLabel } from "../components/SchemaRowView.tsx"
import {
  SchemaLoading,
  SchemaNotFound,
  SchemasFailed,
  useSchemaBreadcrumb,
} from "../components/SchemaStates.tsx"
import { SchemasWebMessages } from "../messages.ts"
import { newRoute } from "../model/addresses.ts"

/** `/schemas/from/:name`: a schema a plugin or Daive gives, to read and to duplicate. */
const ProvidedSchemaPage = ({ params }: PageProps) => {
  const name = params.name ?? ""
  usePageContext({
    owner: "core",
    kind: "page",
    fields: {
      page: pageField.technical("schemas.provided"),
      schema: pageField.reference(name),
    },
  })
  const t = useT(SchemasWebMessages)
  const pluginName = usePluginName()
  const labelOf = useRowLabel()
  const breadcrumb = useSchemaBreadcrumb()
  const catalog = useAtomValue(catalogAtom)
  const schema = useAtomValue(namedSchemasAtom).find((one) => one.name === name)
  const uses = useUses(name)
  const [view, setView] = useState<"fields" | "json">("fields")
  if (AsyncResult.isInitial(catalog)) return <SchemaLoading />
  if (AsyncResult.isFailure(catalog)) return <SchemasFailed cause={catalog.cause} />
  if (schema === undefined) return <SchemaNotFound why="given.missing" />
  const identity = identityOf(schema)
  const title = labelOf({ _tag: "Provided", key: name, schema })
  return (
    <DockedPage
      dock={null}
      header={
        <PageHeader
          title={title}
          documentTitle={title}
          size="detail"
          sticky={false}
          breadcrumb={breadcrumb}
          leading={<SchemaIcon type={schema.type} mine={false} size={36} />}
          chips={<CopyChip value={name} label={t("given.copyName")} />}
          description={t("given.from", { plugin: pluginName(schema.plugin) })}
          actions={
            <Button variant="primary" icon={Copy} href={hrefOf(newRoute({ from: name }))}>
              {t("given.duplicate")}
            </Button>
          }
        />
      }
    >
      <SchemaColumns
        aside={
          <>
            <UsedBy uses={uses} />
            <TryValue key={name} type={schema.type} />
          </>
        }
      >
        {schema.description === "" ? null : (
          <p className="max-w-prose text-body text-secondary">{schema.description}</p>
        )}
        <Card>
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-heading font-semibold text-primary">{t("given.shape")}</h2>
              <SegmentedControl
                aria-label={t("given.view")}
                size="sm"
                value={view}
                onChange={setView}
                options={[
                  { value: "fields", label: t("given.fields") },
                  { value: "json", label: t("given.json") },
                ]}
              />
            </div>
            {identity === null ? null : (
              <dl className="flex flex-wrap gap-x-6 gap-y-1 text-small">
                {(["key", "label"] as const).map((role) => (
                  <div key={role} className="flex gap-1.5">
                    <dt className="text-tertiary">{t(`given.${role}`)}</dt>
                    <dd className="font-mono text-mono-sm text-primary">
                      {identity[role] ?? t(`given.${role}None`)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
            {view === "fields" ? (
              <TypeOutline type={schema.type} />
            ) : (
              <CodeBlock language="json" code={printType(schema.type)} />
            )}
          </div>
        </Card>
      </SchemaColumns>
    </DockedPage>
  )
}

export default ProvidedSchemaPage
