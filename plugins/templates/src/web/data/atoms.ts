import { type NavBadge, type PluginClient, pluginClient, watchAtom } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import type { RpcGroup } from "effect/rpc"
import { TemplatesMessages } from "../../messages.ts"
import { TemplatesPlugin } from "../../shared/plugin.ts"
import type { Subject, TemplatesRpcs } from "../../shared/rpcs.ts"

/** The plugin's id: its pages are under `/p/templates`. */
export const PLUGIN_ID = TemplatesPlugin.id

/** The client of this plugin's RPCs. Its type is written: inferred, it is more than a declaration holds. */
export const TemplatesClient: PluginClient<RpcGroup.Rpcs<typeof TemplatesRpcs>> =
  pluginClient(TemplatesPlugin)

/** My templates, followed live. */
export const templatesAtom = watchAtom(TemplatesClient, "WatchTemplates", undefined).pipe(
  Atom.keepAlive,
)

/** The sidebar's count: my templates; a mark while they cannot be read. */
export const templatesBadgeAtom = Atom.make((get): NavBadge | null => {
  const result = get(templatesAtom)
  if (AsyncResult.isSuccess(result)) return { count: result.value.length, tone: "neutral" }
  return AsyncResult.isFailure(result)
    ? { count: 0, tone: "neutral", unreadable: TemplatesMessages.text("page.error") }
    : null
})

/** My scripts, for what gives a template its data. */
export const dataScriptsAtom = watchAtom(TemplatesClient, "WatchDataScripts", undefined)

export const draftsAtom = watchAtom(TemplatesClient, "WatchDrafts", undefined).pipe(Atom.keepAlive)
export const createDraftAtom = TemplatesClient.mutation("CreateDraft")
export const discardDraftAtom = TemplatesClient.mutation("DiscardDraft")
export const saveDraftAtom = TemplatesClient.mutation("SaveDraft")
export const createWithClaudeAtom = TemplatesClient.mutation("CreateWithClaude")
export const deleteTemplateAtom = TemplatesClient.mutation("DeleteTemplate")
export const writeFileAtom = TemplatesClient.mutation("WriteFile")
export const compileAtom = TemplatesClient.mutation("CompileTemplate")
export const openAuthorAtom = TemplatesClient.mutation("OpenAuthor")

/** The key of what an editor shows: `draft:<id>` or `template:<name>`. */
export const subjectKey = (subject: Subject): string =>
  "draft" in subject ? `draft:${subject.draft}` : `template:${subject.template}`

const subjectOf = (key: string): Subject =>
  key.startsWith("draft:")
    ? { draft: key.slice("draft:".length) }
    : { template: key.slice("template:".length) }

/** The folder an editor shows (`subjectKey`), followed live. */
export const sourceAtom = Atom.family((key: string) =>
  watchAtom(TemplatesClient, "WatchSource", { subject: subjectOf(key) }),
)

/** The code of digest `digest` of what an editor shows, compiled for its preview. */
export const previewAtom = Atom.family((key: string) => {
  const [digest = "", ...subject] = key.split(" ")
  return TemplatesClient.query("ListPreview", { subject: subjectOf(subject.join(" ")), digest })
})

/** The declarations of the packages `names` (sorted, a space between them), for the editor. */
export const packageTypesAtom = Atom.family((names: string) =>
  TemplatesClient.query("ListPackageTypes", { names: names === "" ? [] : names.split(" ") }),
)

/** What a Markdown template has instead: nothing to compile. */
export const noPreviewAtom: typeof previewAtom extends (key: string) => infer A ? A : never =
  Atom.readable(() => AsyncResult.initial())

/** What a run of a form or a page shows, and my answer to it. */
export const formRenderAtom = Atom.family((run: string) =>
  TemplatesClient.query("ListFormRender", { run }),
)
export const answerFormAtom = TemplatesClient.mutation("AnswerForm")

/** The view of a call of `render`. */
export const renderAtom = Atom.family((id: string) => TemplatesClient.query("ListRender", { id }))
