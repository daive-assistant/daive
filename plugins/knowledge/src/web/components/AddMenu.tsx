import { useT } from "@daive/sdk/i18n/react"
import { Button, Menu } from "@daive/sdk/ui"
import { hrefOf } from "@daive/sdk/web"
import { Import, Plus } from "lucide-react"
import { useState } from "react"
import { KnowledgeMessages } from "../../messages.ts"
import { isOfTools, type Ontology } from "../../shared/index.ts"
import { newThingRoute } from "../model/addresses.ts"
import { mineOf } from "../model/thing.ts"
import { AddTargetsDialog } from "./AddTargetsDialog.tsx"
import { useTypeLook } from "./looks.tsx"

/** What comes in the base by my hand: a thing of a type of mine, or things of my tools. */
export const AddMenu = ({ ontology }: { readonly ontology: Ontology }) => {
  const t = useT(KnowledgeMessages)
  const lookOf = useTypeLook(ontology)
  const [bringing, setBringing] = useState(false)
  const mine = mineOf(ontology)
  const hasTools = ontology.types.some(isOfTools)
  return (
    <>
      <Menu
        align="end"
        width="wide"
        trigger={
          <Button variant="primary" icon={Plus}>
            {t("add")}
          </Button>
        }
        items={[
          ...mine.map((one) => ({
            key: one.name,
            label: one.name,
            description: one.description,
            icon: lookOf(one.name).icon,
            tint: lookOf(one.name).tint,
            href: hrefOf(newThingRoute(one.name)),
          })),
          ...(hasTools
            ? [
                ...(mine.length === 0 ? [] : [{ type: "separator" as const, key: "tools" }]),
                {
                  key: "bring",
                  label: t("bring.title"),
                  icon: Import,
                  onSelect: () => setBringing(true),
                },
              ]
            : []),
        ]}
      />
      {bringing ? (
        <AddTargetsDialog ontology={ontology} onClose={() => setBringing(false)} />
      ) : null}
    </>
  )
}
