import { conversation, defineSandboxPlugin, type SeedContext, step } from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path } from "effect"
import { pageText } from "../shared/page.ts"
import { PagesPlugin } from "../shared/plugin.ts"
import { PAGES, releaseNote, TELL, TELL_FOLDER, TELL_VIEW } from "./samples.ts"

export * from "./samples.ts"

/**
 * Writes three pages as the project would hold them, and the template and the script of « Tell my
 * team » in the folders of Templates and Scripts, beside this one: a page only joins them. The
 * script is not approved, as after a `git pull`: my click still launches it, as it writes nothing.
 */
const writePages = (seed: SeedContext<typeof PagesPlugin>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const project = path.dirname(seed.authoredDirectory)
    const write = (file: string, content: string) =>
      fs
        .makeDirectory(path.dirname(file), { recursive: true })
        .pipe(Effect.andThen(fs.writeFileString(file, content)))
    for (const { path: file, content } of TELL_VIEW) {
      yield* write(path.join(project, "templates", TELL, file), content)
    }
    for (const [file, content] of Object.entries(TELL_FOLDER)) {
      yield* write(path.join(project, "scripts", TELL, file), content)
    }
    for (const [name, document] of Object.entries(PAGES)) {
      yield* write(path.join(seed.authoredDirectory, `${name}.json`), pageText(document))
    }
  })

/** What Claude writes of a page, as steps, in the draft it works in. */
const writeDraft = (breaking: boolean) => {
  const { page, view, script } = releaseNote(breaking)
  return [
    step.writeFile("page.json", pageText(page)),
    ...view.map((file) => step.writeFile(`view/${file.path}`, file.content)),
    ...Object.entries(script).map(([file, content]) => step.writeFile(`script/${file}`, content)),
    step.callDaive(PagesPlugin.tools.check, {}),
  ]
}

/**
 * Claude writing a page with me, as every session of the author plays it: a form and its script,
 * then, at my second message, one more field in both.
 */
export const PAGE_AUTHOR = conversation("page-author", {
  plays: { origin: { plugin: PagesPlugin.id, kind: "author" } },
  turns: [
    [
      step.callDaive(PagesPlugin.tools.find_parts, {}),
      step.say("A form with a version and its changes, and a script that writes the note."),
      ...writeDraft(false),
      step.say(
        "The page is ready: it writes nothing outside of Daive. Try the form beside, then save the page.",
      ),
    ],
    [
      step.say("I add a box for a breaking change, to the form and to the script."),
      ...writeDraft(true),
      step.say("The note now says when a change is breaking."),
    ],
  ],
})

export default defineSandboxPlugin(PagesPlugin, {
  seed: (seed) => (seed.profile === "ready" ? writePages(seed) : Effect.void),
  conversations: [PAGE_AUTHOR],
})
