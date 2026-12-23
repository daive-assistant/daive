import {
  issueText,
  pageField,
  parseTargetKey,
  type TargetRef,
  targetKey,
} from "@daive/sdk/contracts"
import { TextView, useT, useText } from "@daive/sdk/i18n/react"
import {
  Banner,
  Button,
  ErrorState,
  IconButton,
  IssueList,
  KindIcon,
  Menu,
  Page,
  PageHeader,
  Skeleton,
} from "@daive/sdk/ui"
import {
  catalogValueAtom,
  causeTextOf,
  hrefOf,
  navigate,
  type PageProps,
  TargetChip,
  usePageContext,
  useQuery,
} from "@daive/sdk/web"
import { useAtomRefresh, useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import {
  Crosshair,
  EllipsisVertical,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import { useState } from "react"
import { PagesMessages } from "../../messages.ts"
import { viewInputsOf } from "../../shared/link.ts"
import { titleOf } from "../../shared/page.ts"
import { PagesPlugin } from "../../shared/plugin.ts"
import type { PageEntry } from "../../shared/rpcs.ts"
import { DeletePage } from "../components/DeletePage.tsx"
import { OpenedView } from "../components/OpenedView.tsx"
import { Loading, Missing, NotCompiled } from "../components/states.tsx"
import { useEditWithClaude } from "../components/useEditWithClaude.ts"
import { pagesAtom, prefillAtom, viewAtom } from "../data/atoms.ts"
import { lookOf } from "../model/look.ts"
import { listRoute, settingsRoute } from "../routes.ts"

/** The page's body once its view is compiled and what the target gives it is read. */
const Body = ({
  entry,
  target,
}: {
  readonly entry: PageEntry
  readonly target: TargetRef | null
}) => {
  const state = useAtomValue(pagesAtom)
  const view = useAtomValue(viewAtom(`${entry.view?.digest ?? ""} ${entry.name}`))
  if (AsyncResult.isFailure(view)) {
    return (
      <Banner tone="danger" icon={TriangleAlert}>
        <TextView text={causeTextOf(view.cause)} />
      </Banner>
    )
  }
  const { document } = entry
  const file = entry.view?.file ?? null
  if (!AsyncResult.isSuccess(view) || document === null || file === null) {
    return <Skeleton className="h-80 w-full rounded-xl" />
  }
  if (view.value._tag === "Failed") return <NotCompiled failed={view.value} />
  const shared = {
    entry,
    code: view.value.code,
    scripts: AsyncResult.isSuccess(state) ? state.value.scripts : [],
  }
  return target === null ? (
    <Filled {...shared} target={null} values={{}} />
  ) : (
    <OnTarget {...shared} target={target} />
  )
}

type FilledProps = Pick<Parameters<typeof OpenedView>[0], "code" | "scripts" | "target"> & {
  readonly entry: PageEntry
  readonly values: Parameters<typeof viewInputsOf>[2]
}

const prefillKey = (entry: PageEntry, target: TargetRef) =>
  `${entry.name} ${entry.digest} ${target.kind} ${target.id}`

/** The target the page opened on, by its own reference once it was read. */
const OpenedOn = ({ entry, target }: { readonly entry: PageEntry; readonly target: TargetRef }) => {
  const read = useAtomValue(prefillAtom(prefillKey(entry, target)))
  const label = AsyncResult.isSuccess(read) ? read.value.target.label : undefined
  return <TargetChip target={target} {...(label === undefined ? {} : { label })} />
}

const OnTarget = (
  props: Omit<FilledProps, "values" | "target"> & { readonly target: TargetRef },
) => {
  const t = useT(PagesMessages)
  const { entry, target } = props
  const atom = prefillAtom(prefillKey(entry, target))
  const read = useAtomValue(atom)
  const again = useAtomRefresh(atom)
  if (AsyncResult.isFailure(read)) {
    return (
      <Banner
        tone="danger"
        icon={TriangleAlert}
        actions={
          <Button size="sm" onClick={again}>
            {t("page.retry")}
          </Button>
        }
      >
        <TextView text={causeTextOf(read.cause)} />
      </Banner>
    )
  }
  return AsyncResult.isSuccess(read) ? (
    <Filled {...props} values={read.value.values} />
  ) : (
    <Skeleton className="h-80 w-full rounded-xl" />
  )
}

const Filled = ({ entry, values, target, code, scripts }: FilledProps) => {
  const t = useT(PagesMessages)
  const { document } = entry
  const view = entry.view?.file ?? null
  if (document === null || view === null) return null
  const { inputs, issues } = viewInputsOf(document, view, values)
  return issues.length > 0 ? (
    <Banner tone="danger" icon={TriangleAlert}>
      {t("page.inputs")}
      <IssueList issues={issues.map((one, at) => <TextView key={at} text={issueText(one)} />)} />
    </Banner>
  ) : (
    <OpenedView
      title={titleOf(entry.name, document)}
      document={document}
      view={view}
      code={code}
      script={entry.script}
      scripts={scripts}
      inputs={inputs}
      target={target}
    />
  )
}

/** `/p/pages/v/:name`: a page of mine, open; `?on=` the target it opened on. */
export const OpenPage = ({ params }: PageProps) => {
  const t = useT(PagesMessages)
  const text = useText()
  const { name = "" } = params
  const on = parseTargetKey(useQuery().get("on") ?? "")
  const state = useAtomValue(pagesAtom)
  const kinds = useAtomValue(catalogValueAtom)?.targetKinds ?? []
  const { edit, pending } = useEditWithClaude()
  const [deleting, setDeleting] = useState(false)
  usePageContext({
    owner: PagesPlugin.id,
    kind: "page",
    fields: {
      page: pageField.technical("page"),
      name: pageField.reference(name),
      ...(on === null ? {} : { target: pageField.reference(targetKey(on)) }),
    },
  })
  if (AsyncResult.isInitial(state)) return <Loading />
  if (!AsyncResult.isSuccess(state)) {
    return (
      <Page>
        <ErrorState
          title={t("list.error")}
          message={AsyncResult.isFailure(state) ? <TextView text={causeTextOf(state.cause)} /> : ""}
        />
      </Page>
    )
  }
  const entry = state.value.pages.find((one) => one.name === name)
  if (entry === undefined) return <Missing />
  const { document, issues } = entry
  const title = titleOf(name, document)
  const look = lookOf(document)
  const wanted = document?.target
  const kind = kinds.find((one) => one.kind === wanted)
  const target = on !== null && on.kind === wanted ? on : null
  const settings = hrefOf(settingsRoute(name))
  return (
    <Page
      header={
        <PageHeader
          size="detail"
          title={title}
          documentTitle={title}
          description={document?.description.trim() || undefined}
          leading={<KindIcon icon={look.icon} tint={look.tint} size={36} label={t("page.kind")} />}
          chips={target === null ? undefined : <OpenedOn entry={entry} target={target} />}
          actions={
            <>
              {document === null ? null : (
                <Button
                  variant="secondary"
                  icon={Sparkles}
                  pending={pending}
                  onClick={() => void edit(name)}
                >
                  {t("edit.withClaude")}
                </Button>
              )}
              <Menu
                aria-label={t("list.actions", { name: title })}
                align="end"
                trigger={
                  <IconButton icon={EllipsisVertical} label={t("list.actions", { name: title })} />
                }
                items={[
                  ...(document === null
                    ? []
                    : [
                        {
                          key: "settings",
                          label: t("edit.settings"),
                          icon: SlidersHorizontal,
                          href: settings,
                        },
                      ]),
                  {
                    key: "delete",
                    label: t("delete.confirm"),
                    icon: Trash2,
                    tone: "danger" as const,
                    onSelect: () => setDeleting(true),
                  },
                ]}
              />
            </>
          }
        />
      }
    >
      {issues.length > 0 ? (
        <Banner
          tone="danger"
          icon={TriangleAlert}
          actions={
            document === null ? undefined : (
              <Button size="sm" href={settings}>
                {t("edit.settings")}
              </Button>
            )
          }
        >
          <span className="font-medium">{t("page.broken")}</span>
          <IssueList
            issues={issues.map((one, at) => <TextView key={at} text={issueText(one)} />)}
          />
        </Banner>
      ) : wanted !== undefined && target === null ? (
        <Banner tone="info" icon={Crosshair}>
          {t("page.needsTarget", { kind: kind === undefined ? wanted : text(kind.label) })}
        </Banner>
      ) : (
        // Another target, or the page changed: what was filled in was for the one before.
        <Body
          key={`${name} ${entry.digest} ${entry.view?.digest ?? ""} ${target === null ? "" : targetKey(target)}`}
          entry={entry}
          target={target}
        />
      )}
      <DeletePage
        entry={deleting ? entry : null}
        onClose={() => setDeleting(false)}
        onDeleted={() => navigate(listRoute(), { replace: true })}
      />
    </Page>
  )
}
