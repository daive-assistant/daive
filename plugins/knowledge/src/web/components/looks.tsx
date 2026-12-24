import { useT } from "@daive/sdk/i18n/react"
import { Badge, type GraphShape, KindIcon, type LucideIcon, type Tint } from "@daive/sdk/ui"
import { useTargetKindIcon } from "@daive/sdk/web"
import { CircleDot, ShieldAlert, Sparkles, UserRound, Wrench } from "lucide-react"
import { KnowledgeMessages } from "../../messages.ts"
import {
  type Author,
  isOfTools,
  type Ontology,
  type OntologyType,
  type Proof,
  typeNamed,
} from "../../shared/index.ts"

/** How a type looks everywhere: its icon, its tint, and the shape that says whose its things are. */

/** Mine are round, those of my tools square, a relation is a diamond. */
export const SHAPES = {
  mine: "circle",
  tools: "square",
  relation: "diamond",
} as const satisfies Record<string, GraphShape>

export interface TypeLook {
  readonly icon: LucideIcon
  readonly tint: Tint
  readonly shape: GraphShape
}

/** The tints of the types, by their place in the ontology: two of the first eight never look alike. */
const TINTS: ReadonlyArray<Tint> = [
  "violet",
  "amber",
  "sky",
  "rose",
  "emerald",
  "fuchsia",
  "lime",
  "aqua",
]

/** The look of a type by its name; one the ontology lacks looks like one of mine. */
export const useTypeLook = (ontology: Ontology | null): ((name: string) => TypeLook) => {
  const iconOf = useTargetKindIcon()
  return (name) => {
    const type: OntologyType | undefined = ontology === null ? undefined : typeNamed(ontology, name)
    const place = ontology?.types.findIndex((one) => one.name === name) ?? -1
    const kind = type?.from?.[0]
    const ofTools = type !== undefined && isOfTools(type)
    return {
      icon: kind === undefined ? CircleDot : iconOf(kind),
      tint: TINTS[place % TINTS.length] ?? "stone",
      shape: ofTools ? SHAPES.tools : SHAPES.mine,
    }
  }
}

export const TypeIcon = ({
  look,
  name,
  size = 24,
}: {
  readonly look: TypeLook
  readonly name: string
  readonly size?: 20 | 24 | 36
}) => <KindIcon icon={look.icon} tint={look.tint} size={size} label={name} />

const AUTHOR_ICONS: Readonly<Record<Author, LucideIcon>> = {
  me: UserRound,
  claude: Sparkles,
  tool: Wrench,
}

/** Who wrote something, in a word and an icon. */
export const By = ({ by }: { readonly by: Author }) => {
  const t = useT(KnowledgeMessages)
  const Icon = AUTHOR_ICONS[by]
  return (
    <span className="inline-flex items-center gap-1">
      <Icon aria-hidden className="size-3 shrink-0" />
      {t(`by.${by}`)}
    </span>
  )
}

/** Written after a text anybody may have written. */
export const OutsideBadge = ({ proof }: { readonly proof: Pick<Proof, "trust"> }) => {
  const t = useT(KnowledgeMessages)
  return proof.trust === "outside" ? (
    <Badge tone="warning" icon={ShieldAlert}>
      {t("outside")}
    </Badge>
  ) : null
}
