import { TextView, useT } from "@daive/sdk/i18n/react"
import { Badge, Banner, Button, Card, CodeBlock, Dialog, Disclosure, KindIcon } from "@daive/sdk/ui"
import { causeTextOf, navigate, usePluginActive } from "@daive/sdk/web"
import { useAtomSet } from "@effect/atom-react"
import { Exit } from "effect"
import { ArrowUpFromLine, BookOpen, Wrench } from "lucide-react"
import { type ReactNode, useState } from "react"
import { ToolsMessages } from "../../messages.ts"
import type { ToolsState } from "../../shared/rpcs.ts"
import { toolNameFor } from "../../shared/tool.ts"
import { saveScriptAtom, saveToolAtom } from "../data/atoms.ts"
import { EXAMPLES, freeScriptName, type ToolExample } from "../model/examples.ts"
import { promoteRoute, toolRoute } from "../routes.ts"

const ExampleCard = ({
  example,
  state,
  onClose,
}: {
  readonly example: ToolExample
  readonly state: ToolsState
  readonly onClose: () => void
}) => {
  const t = useT(ToolsMessages)
  const saveScript = useAtomSet(saveScriptAtom, { mode: "promiseExit" })
  const saveTool = useAtomSet(saveToolAtom, { mode: "promiseExit" })
  // Asked for every example: a hook is never conditional.
  const active = usePluginActive(example.needs?.plugin ?? "")
  const available = example.needs === null || active
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState<ReactNode>(null)

  const use = async () => {
    if (pending) return
    setPending(true)
    setFailure(null)
    const script = freeScriptName(example.id, new Set(state.scripts.map((one) => one.script.name)))
    const saved = await saveScript({
      payload: {
        previous: null,
        name: script,
        file: example.file,
        code: example.code,
        base: null,
        force: false,
      },
    })
    if (Exit.isFailure(saved)) {
      setPending(false)
      setFailure(<TextView text={causeTextOf(saved.cause)} />)
      return
    }
    const promoted = await saveTool({
      payload: {
        previous: null,
        name: toolNameFor(script, new Set(state.tools.map((one) => one.name))),
        document: { ...example.tool, script },
        base: null,
      },
    })
    setPending(false)
    if (Exit.isFailure(promoted)) {
      setFailure(
        <>
          {t("examples.savedOnly", { script })} <TextView text={causeTextOf(promoted.cause)} />{" "}
          <Button variant="link" size="sm" onClick={() => navigate(promoteRoute(script))}>
            {t("suggest.promote")}
          </Button>
        </>,
      )
      return
    }
    onClose()
    navigate(toolRoute(promoted.value.name))
  }

  const writes = example.file.writes ?? []
  return (
    <Card data-testid={`tools-example-${example.id}`}>
      <div className="flex flex-col gap-3">
        <div className="flex items-start gap-3">
          <KindIcon icon={Wrench} tint="violet" label={t("nav")} />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 truncate font-medium text-primary">
                <TextView text={example.label} />
              </h3>
              {example.needs === null ? null : (
                <Badge tone="neutral" variant="outline">
                  {t("examples.needs", { plugin: example.needs.name })}
                </Badge>
              )}
            </div>
            <p className="text-small text-secondary">
              <TextView text={example.description} />
            </p>
          </div>
        </div>
        <Disclosure title={t("examples.showCode")}>
          <CodeBlock code={example.code} language="ts" filename="script.ts" maxLines={24} />
        </Disclosure>
        <p className="text-caption text-tertiary">
          {writes.length === 0
            ? t("examples.approves")
            : t("examples.writes", { writes: writes.join(", ") })}
        </p>
        {failure === null ? null : (
          <Banner tone="danger" onDismiss={() => setFailure(null)}>
            {failure}
          </Banner>
        )}
        <div className="flex justify-end">
          <Button
            variant="secondary"
            size="sm"
            icon={ArrowUpFromLine}
            pending={pending}
            disabledReason={
              available || example.needs === null
                ? undefined
                : t("examples.unavailable", { plugin: example.needs.name })
            }
            onClick={() => void use()}
          >
            {t("examples.use")}
          </Button>
        </div>
      </div>
    </Card>
  )
}

/** « Start from an example »: each a script saved among mine, then its promotion. */
export const ExamplesDialog = ({
  state,
  onClose,
}: {
  readonly state: ToolsState
  readonly onClose: () => void
}) => {
  const t = useT(ToolsMessages)
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      size="lg"
      tile={<KindIcon icon={BookOpen} tint="violet" size={32} label={t("examples.title")} />}
      title={t("examples.title")}
      description={t("examples.help")}
    >
      <ul className="flex flex-col gap-3">
        {EXAMPLES.map((example) => (
          <li key={example.id}>
            <ExampleCard example={example} state={state} onClose={onClose} />
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
