import { ExternalLink, Maximize2 } from "lucide-react"
import { useState } from "react"
import {
  Button,
  DataList,
  Diff,
  type DiffRange,
  Disclosure,
  diffHunks,
  IconButton,
  parsePatch,
  ScrollArea,
  Section,
  SegmentedControl,
  SplitPane,
  WorkingEdge,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"
import { SAMPLE_PATCH } from "./samples.ts"

const HUNKS = parsePatch(SAMPLE_PATCH)
const EDIT = diffHunks(
  "const limit = 20\nconst page = 1\nexport const list = () => fetch(url)\n",
  "const limit = 50\nconst page = 1\nexport const list = (cursor: string) => fetch(url, { cursor })\n",
  { firstLine: 40 },
)

/** Disclosure, ScrollArea, SplitPane. */
export const LayoutSection = () => {
  const t = useT(MoreGalleryMessages)
  return (
    <Section title={t("layoutMore")}>
      <div className="grid gap-8 lg:grid-cols-2">
        <div className="flex flex-col gap-3">
          <span className="text-caption text-tertiary">{t("disclosure")}</span>
          <Disclosure title={t("seeCall")} meta={t("seeCallMeta")} defaultOpen>
            <DataList
              items={[
                { key: "file_path", value: "src/auth/redirect.ts", mono: true },
                { key: "old_string", value: "if (target === null) return routes.home", mono: true },
                { key: "replace_all", value: "false", mono: true },
              ]}
            />
          </Disclosure>
          <Disclosure title={t("advancedLabel")} meta={t("seeCallMeta")}>
            <p className="text-small text-secondary">{t("splitDetail")}</p>
          </Disclosure>
        </div>
        <div className="flex flex-col gap-3">
          <span className="text-caption text-tertiary">{t("scroll")}</span>
          <ScrollArea
            fades
            aria-label={t("scroll")}
            className="h-44 rounded-lg border border-default bg-raised"
          >
            <ul className="flex flex-col p-2">
              {Array.from({ length: 24 }, (_, index) => (
                <li
                  key={index}
                  className="flex h-8 items-center rounded-md px-2 text-body hover:bg-hover"
                >
                  <span className="font-mono text-mono text-tertiary">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="ml-3">{`${t("mr1")} (${index + 1})`}</span>
                </li>
              ))}
            </ul>
          </ScrollArea>
        </div>
        <div className="flex flex-col gap-3 lg:col-span-2">
          <span className="text-caption text-tertiary">{t("split")}</span>
          {/* Narrower than 560 px, the list lies over the detail, which stays mounted. */}
          <SplitPane
            id="gallery"
            cover={560}
            className="h-48 rounded-lg border border-default bg-raised"
            panes={[
              {
                id: "list",
                label: t("listPane"),
                min: 200,
                max: 360,
                default: 260,
                children: <p className="p-4 text-small text-secondary">{t("splitList")}</p>,
              },
              {
                id: "detail",
                label: t("detailPane"),
                min: 320,
                default: "fill",
                children: <p className="p-4 text-small text-secondary">{t("splitDetail")}</p>,
              },
            ]}
          />
        </div>
        <div className="flex flex-col gap-3">
          <span className="text-caption text-tertiary">{t("workingEdge")}</span>
          <div className="relative flex h-28 w-72 animate-tile-in items-start justify-between rounded-xl border border-default bg-raised p-3 shadow-lg shadow-brand-from/15">
            <WorkingEdge />
            <span className="text-body text-primary">{t("workingTile")}</span>
            <IconButton size="xs" icon={Maximize2} label={t("tileButton")} />
          </div>
        </div>
      </div>
    </Section>
  )
}

/** Diff in its modes. */
export const DiffSection = () => {
  const t = useT(MoreGalleryMessages)
  const [mode, setMode] = useState<"unified" | "split">("unified")
  const [commented, setCommented] = useState<DiffRange | null>(null)
  return (
    <Section title={t("diffs")}>
      <div className="flex flex-col gap-2">
        <span className="text-caption text-tertiary">{t("diffCommented")}</span>
        <Diff
          hunks={HUNKS}
          path="src/auth/redirect.ts"
          onComment={setCommented}
          maxLines={12}
          below={
            commented === null
              ? undefined
              : new Map([
                  [
                    `${commented.side}:${commented.end}`,
                    <p key="note" className="text-small text-secondary">
                      {t("diffNoteOn", { start: commented.start, end: commented.end })}
                    </p>,
                  ],
                ])
          }
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-caption text-tertiary">{t("diffUnified")}</span>
        <Diff
          hunks={HUNKS}
          path="src/auth/redirect.ts"
          mode={mode}
          actions={
            <>
              <SegmentedControl
                size="sm"
                aria-label={t("diffs")}
                value={mode}
                onChange={setMode}
                options={[
                  { value: "unified", label: "Unified" },
                  { value: "split", label: "Split" },
                ]}
              />
              <Button size="sm" variant="ghost" icon={ExternalLink} href="#/mr/42">
                {t("openOnForge")}
              </Button>
            </>
          }
          truncated={t("diffCut")}
        />
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-caption text-tertiary">{t("diffSplit")}</span>
        <Diff hunks={EDIT} path="src/api/list.ts" mode="split" />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <span className="text-caption text-tertiary">{t("diffBare")}</span>
          <Diff hunks={EDIT} numbered={false} />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-caption text-tertiary">empty</span>
          <Diff hunks={[]} path="README.md" />
        </div>
      </div>
    </Section>
  )
}
