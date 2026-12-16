import {
  Bot,
  CircleX,
  Eye,
  FileText,
  GitMerge,
  GitPullRequestArrow,
  ListTodo,
  Play,
  Rocket,
  ShieldCheck,
  SquareTerminal,
  TriangleExclamationPoint,
} from "lucide-react"
import { useState } from "react"
import {
  Avatar,
  AvatarStack,
  Badge,
  BrandMark,
  Button,
  Dot,
  EditorLayout,
  Field,
  FilterButton,
  FormActionBar,
  FormOutline,
  FormSection,
  Input,
  IssueList,
  List,
  ListSkeleton,
  Pill,
  PreviewCard,
  RelativeTime,
  Row,
  Section,
  SectionHeader,
  SeeAll,
  StatCard,
  StatGrid,
  Step,
  Steps,
  Tagline,
  Textarea,
} from "../../src/ui/index.ts"
import { useT } from "../../src/ui/internal/i18n.tsx"
import { MoreGalleryMessages } from "./messages.ts"

const NOW = Date.now()

/**
 * v0's blocks (2026-12): the overview's figures and section headers, quick filters, people, a
 * row's anatomy, the skeleton of a list, and the guided editor (sections, outline, action bar).
 */
export const V0Section = () => {
  const t = useT(MoreGalleryMessages)
  const [filter, setFilter] = useState<"all" | "mr" | "issue" | "failed">("all")
  const [name, setName] = useState("review")
  const [instructions, setInstructions] = useState("")
  const dirty = name !== "review" || instructions !== ""
  const nameIssues = name === "review" ? [t("nameIssue")] : []
  return (
    <Section title={t("v0")}>
      <div className="flex flex-col gap-10">
        <div className="flex flex-col gap-3">
          <SectionHeader title={t("brand")} />
          <div className="flex items-center gap-4">
            <BrandMark size="sm" />
            <BrandMark />
            <BrandMark size="lg" />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader title={t("v0Overview")} />
          <StatGrid>
            <StatCard
              href="#mine"
              label={t("statMine")}
              icon={GitMerge}
              tint="emerald"
              value={4}
              hint={t("statMineHint")}
            />
            <StatCard
              href="#review"
              label={t("statReview")}
              icon={Eye}
              tint="sky"
              value={0}
              hint={t("statReviewHint")}
            />
            <StatCard label={t("statIssues")} icon={ListTodo} tint="indigo" value={null} />
            <StatCard label={t("statSessions")} icon={SquareTerminal} tint="amber" failed />
          </StatGrid>
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader
            title={t("blocked")}
            count={2}
            actions={<SeeAll href="#merge-requests" />}
          />
          <List
            aria-label={t("blocked")}
            items={["102", "42"]}
            getKey={(id) => id}
            renderRow={(id) => (
              <Row
                href={`#mr-${id}`}
                leading={
                  id === "42" ? (
                    <CircleX aria-hidden className="size-4 text-danger-dot" />
                  ) : (
                    <GitPullRequestArrow aria-hidden className="size-4 text-danger-dot" />
                  )
                }
                title={id === "42" ? "Add signature webhooks" : "Webhooks, step 2"}
                badges={id === "42" ? <Badge>Draft</Badge> : undefined}
                meta={[
                  <span key="ref" className="font-mono">{`team/api!${id}`}</span>,
                  <span key="why" className="text-danger">
                    {t("conflict")}
                  </span>,
                  id === "42" ? t("unresolved") : null,
                ]}
                trailing={
                  <>
                    <RelativeTime at={id === "42" ? NOW - 2 * 3_600_000 : NOW - 5 * 60_000} />
                    <Button size="sm" variant="danger" icon={Play}>
                      {t("filterFailed")}
                    </Button>
                  </>
                }
              />
            )}
          />
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader title={t("filters")} />
          <div className="flex flex-wrap items-center gap-2">
            <FilterButton
              label={t("filterAll")}
              count={10}
              active={filter === "all"}
              onClick={() => setFilter("all")}
            />
            <FilterButton
              label={t("filterMr")}
              icon={GitMerge}
              count={3}
              active={filter === "mr"}
              onClick={() => setFilter("mr")}
            />
            <FilterButton
              label={t("filterIssue")}
              icon={ListTodo}
              count={1}
              active={filter === "issue"}
              onClick={() => setFilter("issue")}
            />
            <FilterButton
              label={t("filterFailed")}
              icon={TriangleExclamationPoint}
              count={2}
              danger
              active={filter === "failed"}
              onClick={() => setFilter("failed")}
            />
            <Pill>12</Pill>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader title={t("people")} />
          <div className="flex flex-wrap items-center gap-6">
            <Avatar name="Ana Lopez" size="sm" />
            <Avatar name="Ana Lopez" />
            <Avatar name="Bob Martin" size="lg" />
            <Avatar name="Camille Durand" size="xl" />
            <AvatarStack
              people={[
                { name: "Ana Lopez", mark: "approved" },
                { name: "Bob Martin", mark: "changes" },
                { name: "Camille Durand" },
                { name: "Dan Brown" },
                { name: "Eve Moreau" },
                { name: "Farid Ali" },
              ]}
            />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader title={t("rowAnatomy")} />
          <List
            aria-label={t("rowAnatomy")}
            items={["current", "external", "plain"]}
            getKey={(key) => key}
            renderRow={(key) => (
              <Row
                href={key === "plain" ? undefined : `#${key}`}
                chevron={key === "external" ? "external" : undefined}
                current={key === "current"}
                leading={<Bot aria-hidden className="size-4 text-accent" />}
                title={
                  key === "current"
                    ? t("rowCurrent")
                    : key === "external"
                      ? t("rowExternal")
                      : "review-security"
                }
                badges={key === "current" ? <Pill>3</Pill> : undefined}
                meta={["sonnet", "effort medium"]}
                details={key === "plain" ? ["team/api", "main"] : undefined}
                trailing={<RelativeTime at={NOW - 40 * 60_000} />}
              />
            )}
          />
          <p className="flex items-center gap-1.5 text-small text-secondary">
            team/api
            <Dot />
            main
            <Dot />
            <Tagline>effort high</Tagline>
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader title={t("syncs")} />
          <ListSkeleton rows={3} />
        </div>

        <div className="flex flex-col gap-3">
          <SectionHeader title={t("guided")} />
          <EditorLayout
            aside={
              <>
                <FormOutline
                  sections={[
                    {
                      id: "gallery-identity",
                      title: t("sectionIdentity"),
                      status: nameIssues.length > 0 ? { issues: nameIssues.length } : "done",
                    },
                    {
                      id: "gallery-instructions",
                      title: t("sectionInstructions"),
                      status: instructions === "" ? "pending" : "done",
                    },
                    { id: "gallery-limits", title: t("sectionLimits"), status: "empty" },
                  ]}
                />
                <PreviewCard title={t("atLaunch")} icon={Rocket}>
                  <Steps>
                    <Step number={1} title={t("stepInputs")}>
                      {t("stepInputsBody")}
                    </Step>
                    <Step number={2} title={t("stepProject")}>
                      {t("stepProjectBody")}
                    </Step>
                    <Step number={3} title={t("stepScript")} muted>
                      {t("stepScriptBody")}
                    </Step>
                    <Step number={4} title={t("stepClaude")} muted={instructions === ""}>
                      <span className="flex flex-wrap gap-1">
                        <Tagline>auto</Tagline>
                        <Tagline>sonnet</Tagline>
                      </span>
                    </Step>
                  </Steps>
                </PreviewCard>
              </>
            }
          >
            <FormSection
              variant="step"
              id="gallery-identity"
              icon={FileText}
              step={1}
              title={t("sectionIdentity")}
              description={t("sectionIdentityHelp")}
              status={nameIssues.length > 0 ? { issues: nameIssues.length } : "done"}
              docs={<p>{t("docsBody")}</p>}
            >
              <Field label={t("nameLabel")}>
                {(ids) => (
                  <Input
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    data-invalid={nameIssues.length > 0 ? "" : undefined}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                )}
              </Field>
              <IssueList issues={nameIssues} />
            </FormSection>
            <FormSection
              variant="step"
              id="gallery-instructions"
              icon={Bot}
              step={2}
              title={t("sectionInstructions")}
              description={t("sectionInstructionsHelp")}
              status={instructions === "" ? "pending" : "done"}
            >
              <Field label={t("instructionsLabel")}>
                {(ids) => (
                  <Textarea
                    id={ids.id}
                    aria-describedby={ids.describedBy}
                    mono
                    value={instructions}
                    onChange={(event) => setInstructions(event.target.value)}
                  />
                )}
              </Field>
            </FormSection>
            <FormSection
              variant="step"
              id="gallery-limits"
              icon={ShieldCheck}
              step={3}
              optional
              title={t("sectionLimits")}
              description={t("sectionLimitsHelp")}
              status="empty"
            >
              <span className="text-small text-secondary">{t("stepScriptBody")}</span>
            </FormSection>
            <FormActionBar
              persistent
              width="full"
              dirty={dirty}
              issueCount={nameIssues.length}
              onShowIssues={() => document.getElementById("gallery-identity")?.scrollIntoView()}
              idleHint={t("newHint")}
              saveLabel={t("create")}
              saveWhenClean
              closeHref="#gallery"
              onSave={() => {}}
              onDiscard={() => {
                setName("review")
                setInstructions("")
              }}
            />
          </EditorLayout>
        </div>
      </div>
    </Section>
  )
}
