import { GitBranch, GitPullRequest, Hand, ListChecks, ShieldOff, Sparkles, Zap } from "lucide-react"
import { useCallback, useState } from "react"
import {
  actionIconOf,
  BUTTON_COLORS,
  Button,
  ButtonColorPicker,
  Combobox,
  type ComboboxOption,
  EventPicker,
  IconPicker,
  RadioGroup,
  SearchField,
  Section,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"
import { BRANCHES, PROJECTS } from "./samples.ts"

const OPEN =
  typeof location === "undefined" ? null : new URLSearchParams(location.search).get("open")

/** Combobox (single, multiple, searched), RadioGroup (list, cards), SearchField. */
export const PickersSection = () => {
  const t = useT(MoreGalleryMessages)
  const [branch, setBranch] = useState<string | null>("feat/login-redirect")
  const [labels, setLabels] = useState<ReadonlyArray<string>>(["frontend", "security"])
  const [project, setProject] = useState<string | null>(null)
  const [autonomy, setAutonomy] = useState<string | null>("auto")
  const [mode, setMode] = useState<string | null>("ask")
  const [query, setQuery] = useState("")
  const [icon, setIcon] = useState<string | null>("git-branch")
  const [color, setColor] = useState<string | null>("sky")
  const [events, setEvents] = useState<ReadonlyArray<string>>(["forge.merge_request.toReview"])
  const branchOptions: ReadonlyArray<ComboboxOption<string>> = BRANCHES.map((name) => ({
    value: name,
    label: name,
    icon: GitBranch,
    meta: name === "main" ? t("protected") : undefined,
    disabledReason: name === "main" ? t("lockedBranch") : undefined,
  }))
  const labelOptions: ReadonlyArray<ComboboxOption<string>> = [
    "frontend",
    "backend",
    "security",
    "documentation",
    "performance",
    "bug",
  ].map((name) => ({ value: name, label: name }))
  const searchProjects = useCallback(
    (search: string, signal: AbortSignal) =>
      new Promise<ReadonlyArray<ComboboxOption<string>>>((resolve, reject) => {
        const timer = setTimeout(() => {
          const wanted = search.trim().toLowerCase()
          resolve(
            PROJECTS.filter((name) => name.includes(wanted)).map((name) => ({
              value: name,
              label: name,
              description: name.split("/")[0],
            })),
          )
        }, 400)
        signal.addEventListener("abort", () => {
          clearTimeout(timer)
          reject(new Error("aborted"))
        })
      }),
    [],
  )
  return (
    <Section title={t("pickers")}>
      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-tertiary">{t("comboSingle")}</span>
          <Combobox
            aria-label={t("branchLabel")}
            options={branchOptions}
            value={branch}
            onChange={setBranch}
            placeholder={t("comboPlaceholder")}
            mono
            defaultOpen={OPEN === "combobox"}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-tertiary">{t("comboMany")}</span>
          <Combobox
            multiple
            aria-label={t("labelsLabel")}
            options={labelOptions}
            value={labels}
            onChange={setLabels}
            placeholder={t("labelsPlaceholder")}
            creatable={(typed) => typed.toLowerCase()}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-tertiary">{t("comboAsync")}</span>
          <Combobox
            aria-label={t("project")}
            options={searchProjects}
            value={project}
            onChange={setProject}
            placeholder={t("projectPlaceholder")}
            mono
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-tertiary">{t("searchField")}</span>
          <SearchField
            value={query}
            onChange={setQuery}
            placeholder={t("searchSessions")}
            count={query === "" ? undefined : t("matches")}
          />
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <span id="gallery-icon-picker" className="text-caption text-tertiary">
            {t("iconPickerCaption")}
          </span>
          <IconPicker value={icon} onChange={setIcon} aria-labelledby="gallery-icon-picker" />
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <span id="gallery-color-picker" className="text-caption text-tertiary">
            {t("colorPickerCaption")}
          </span>
          <ButtonColorPicker
            value={color}
            onChange={setColor}
            aria-labelledby="gallery-color-picker"
          />
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <span className="text-caption text-tertiary">{t("coloredButtons")}</span>
          <div className="flex flex-wrap gap-2">
            {BUTTON_COLORS.map((one) => (
              <Button
                key={one.name}
                variant="primary"
                fill={one.name}
                size="sm"
                icon={actionIconOf(one.name === color ? icon : null)}
              >
                {one.name}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-caption text-tertiary">{`${t("radios")} · list`}</span>
          <RadioGroup
            aria-label={t("autonomy")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "ask", label: t("ask"), description: t("askHelp") },
              { value: "auto", label: t("auto"), description: t("autoHelp") },
              { value: "bypass", label: t("bypass"), disabledReason: t("bypassReason") },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5 lg:col-span-2">
          <span className="text-caption text-tertiary">{`${t("radios")} · cards`}</span>
          <RadioGroup
            aria-label={t("autonomy")}
            variant="cards"
            columns={3}
            value={autonomy}
            onChange={setAutonomy}
            options={[
              { value: "ask", label: t("ask"), description: t("askHelp"), icon: Hand },
              { value: "auto", label: t("auto"), description: t("autoHelp"), icon: Zap },
              { value: "plan", label: t("plan"), description: t("planHelp"), icon: ListChecks },
              {
                value: "bypass",
                label: t("bypass"),
                icon: ShieldOff,
                disabledReason: t("bypassReason"),
              },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5 lg:col-span-2">
          <span className="text-caption text-tertiary">{t("eventPicker")}</span>
          <EventPicker
            aria-label={t("eventPicker")}
            selected={events}
            onChange={setEvents}
            groups={[
              {
                id: "mrs",
                label: t("eventGroupMrs"),
                icon: GitPullRequest,
                kinds: [
                  {
                    value: "forge.merge_request.toReview",
                    label: t("eventToReview"),
                    description: t("eventToReviewHelp"),
                    fields: [{ name: "author", type: "text" }],
                  },
                  {
                    value: "forge.merge_request.pipelineFailed",
                    label: t("eventPipelineFailed"),
                    fields: [
                      { name: "sourceBranch", type: "text" },
                      { name: "targetBranch", type: "text" },
                      { name: "pipeline", type: "number" },
                    ],
                  },
                ],
              },
              {
                id: "mine",
                label: t("eventGroupMine"),
                icon: Sparkles,
                kinds: [{ value: "custom.deploy.done", label: t("eventDeployDone"), fields: [] }],
              },
            ]}
          />
        </div>
      </div>
    </Section>
  )
}
