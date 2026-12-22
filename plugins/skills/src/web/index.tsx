import { defineWebPlugin, type PaletteItem, pluginRoute } from "@daive/sdk/web"
import { AsyncResult, Atom } from "effect/reactivity"
import { Plus, Sparkles, WandSparkles } from "lucide-react"
import { SkillsMessages } from "../messages.ts"
import { SkillsPlugin } from "../shared/plugin.ts"
import { PLUGIN_ID, sessionCompletionsAtom, skillsAtom, skillsBadgeAtom } from "./data/atoms.ts"
import { editorPath, skillKey } from "./model/list.ts"
import { asksToCreate, paletteMatches } from "./model/palette.ts"
import {
  MineSkillPage,
  PluginSkillPage,
  SkillDraftPage,
  WorkspaceSkillPage,
} from "./pages/SkillEditorPage.tsx"
import { SkillsPage } from "./pages/SkillsPage.tsx"
import { StartingPointsPage } from "./pages/StartingPointsPage.tsx"

/** The palette's entries for `query`: the skills that match it, then making a new one. */
const searchSkills = Atom.family((query: string) =>
  Atom.map(skillsAtom, (result) =>
    AsyncResult.map(result, (state): ReadonlyArray<PaletteItem> => {
      const skills = paletteMatches(state.skills, query).map(
        (skill): PaletteItem => ({
          key: `skill:${skillKey(skill)}`,
          title: `/${skill.command}`,
          ...(skill.description === null ? {} : { meta: skill.description }),
          icon: WandSparkles,
          keywords: [skill.command, skill.description ?? ""],
          href: pluginRoute(PLUGIN_ID, editorPath(skill)),
        }),
      )
      const creating: ReadonlyArray<PaletteItem> = [
        {
          key: "create-with-claude",
          title: SkillsMessages.text("palette.createWithClaude"),
          icon: Sparkles,
          keywords: ["skill", "claude", "create"],
          href: `${pluginRoute(PLUGIN_ID)}?create=claude`,
        },
        {
          key: "new",
          title: SkillsMessages.text("palette.new"),
          icon: Plus,
          keywords: ["skill", "new"],
          href: pluginRoute(PLUGIN_ID, "/new"),
        },
      ]
      return asksToCreate(query) ? [...skills, ...creating] : skills
    }),
  ),
)

export default defineWebPlugin(SkillsPlugin, {
  pages: [
    { path: "/", component: SkillsPage, title: SkillsMessages.text("page.title") },
    // One page: a new skill's editor stays as it is when its draft is made and gets its address.
    {
      path: "/new",
      component: SkillDraftPage,
      title: SkillsMessages.text("editor.newTitle"),
      frame: "draft",
    },
    {
      path: "/d/:id",
      component: SkillDraftPage,
      title: SkillsMessages.text("editor.newTitle"),
      frame: "draft",
    },
    {
      path: "/starting-points",
      component: StartingPointsPage,
      title: SkillsMessages.text("start.title"),
    },
    { path: "/mine/*", component: MineSkillPage, title: SkillsMessages.text("page.title") },
    {
      path: "/w/:workspace/*",
      component: WorkspaceSkillPage,
      title: SkillsMessages.text("page.title"),
    },
    {
      path: "/plugin/:plugin/*",
      component: PluginSkillPage,
      title: SkillsMessages.text("page.title"),
    },
  ],
  navigation: [
    {
      label: SkillsMessages.text("nav"),
      icon: WandSparkles,
      order: 25,
      badge: skillsBadgeAtom,
    },
  ],
  composerCompletions: [
    {
      id: "skills.commands",
      trigger: "/",
      label: SkillsMessages.text("composer.label"),
      hint: SkillsMessages.text("composer.hint"),
      items: (session) => sessionCompletionsAtom(`${session.id}|${session.workspace ?? ""}`),
    },
  ],
  palette: [
    {
      id: "skills.skills",
      group: SkillsMessages.text("palette.group"),
      icon: WandSparkles,
      minQuery: 1,
      search: searchSkills,
    },
  ],
})
