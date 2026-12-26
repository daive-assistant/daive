import { type PermissionGroup, pageField } from "@daive/sdk/contracts"
import { useT } from "@daive/sdk/i18n/react"
import {
  AsyncContent,
  Button,
  EmptyState,
  ListSkeleton,
  SearchField,
  SegmentedControl,
} from "@daive/sdk/ui"
import {
  loadableOf,
  paramsOf,
  type QueryCodec,
  searchOf,
  usePageContext,
  useRouteQuery,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { ListFilter } from "lucide-react"
import { SettingsFrame } from "../../settings/index.ts"
import { SectionCard } from "../components/SectionCard.tsx"
import { useSections } from "../components/useSections.ts"
import { permissionsAtom } from "../data/permissions.ts"
import { PermissionsWebMessages } from "../messages.ts"
import { countsOf, filterSections, KEEPS, type PermissionFilter } from "../model/sections.ts"

const NO_FILTER: PermissionFilter = { query: "", keep: "all" }

const CODEC: QueryCodec<PermissionFilter> = {
  decode: (params) => ({
    query: params.get("q") ?? "",
    keep: KEEPS.find((one) => one === params.get("show")) ?? "all",
  }),
  encode: ({ query, keep }) => searchOf(paramsOf({ q: query, show: keep === "all" ? null : keep })),
}

const Sections = ({ groups }: { readonly groups: ReadonlyArray<PermissionGroup> }) => {
  const t = useT(PermissionsWebMessages)
  const [filter, update] = useRouteQuery(CODEC)
  const sections = useSections(groups)
  const counts = countsOf(sections)
  const shown = filterSections(sections, filter)
  return (
    <div className="flex min-w-0 flex-col gap-8">
      <div className="flex flex-wrap items-center gap-3">
        <SearchField
          pageSearch
          value={filter.query}
          onChange={(query) => update((now) => ({ ...now, query }))}
          placeholder={t("search")}
          className="min-w-56 flex-1"
        />
        <SegmentedControl
          aria-label={t("keep")}
          value={filter.keep}
          onChange={(keep) => update((now) => ({ ...now, keep }))}
          options={KEEPS.map((keep) => ({
            value: keep,
            label: t(`keep.${keep}`),
            count: counts[keep],
          }))}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState
          icon={ListFilter}
          title={t("noMatch")}
          primary={
            <Button variant="secondary" onClick={() => update(() => NO_FILTER)}>
              {t("clear")}
            </Button>
          }
        />
      ) : (
        shown.map((section) => <SectionCard key={section.id} section={section} />)
      )}
    </div>
  )
}

/**
 * `/settings/permissions`: everything that acts in my name (Claude, the plugins, my scripts,
 * workflows, agents and tools, the automations), each asking me first or not, changed in place.
 * It keeps nothing of its own: each line writes where its truth is.
 */
const PermissionsTab = () => {
  usePageContext({
    owner: "core",
    kind: "page",
    fields: { page: pageField.technical("settings.permissions") },
  })
  const t = useT(PermissionsWebMessages)
  const groups = loadableOf(useAtomValue(permissionsAtom))
  return (
    <SettingsFrame title={t("title")} description={t("intro")}>
      <AsyncContent state={groups} skeleton={<ListSkeleton rows={10} />} errorTitle={t("error")}>
        {(value) => <Sections groups={value} />}
      </AsyncContent>
    </SettingsFrame>
  )
}

export default PermissionsTab
