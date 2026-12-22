// @vitest-environment happy-dom
import { type ReactNode, useEffect, useState } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { byText, cleanup, click, key, render, typeInto } from "../internal/testRender.tsx"
import { FormActionBar } from "./FormActionBar.tsx"
import { mergedStatus } from "./FormSection.tsx"
import { useWizard, Wizard, type WizardStep } from "./Wizard.tsx"

afterEach(async () => {
  await cleanup()
  sessionStorage.clear()
  lives.length = 0
})

const IDS = ["identity", "work", "review"] as const
type Id = (typeof IDS)[number]

/** Tools of the page, mounted and unmounted, and a word it has not taken yet: its own, not the page's. */
const lives: Array<string> = []
const Tools = () => {
  const [word, setWord] = useState("")
  useEffect(() => {
    lives.push("on")
    return () => {
      lives.push("off")
    }
  }, [])
  return <input aria-label="tool" value={word} onChange={(e) => setWord(e.target.value)} />
}

/** A form of three steps, which holds its own values, as a page does. */
const Page = ({
  intent = "create",
  keptAs = null,
  onSave = () => {},
  ids = IDS,
}: {
  readonly intent?: "create" | "edit"
  readonly keptAs?: string | null
  readonly onSave?: () => void
  readonly ids?: readonly [Id, ...ReadonlyArray<Id>]
}) => {
  const wizard = useWizard<Id>(ids, keptAs)
  const [name, setName] = useState("")
  const [folder, setFolder] = useState("")
  const all: Readonly<Record<Id, WizardStep<Id>>> = {
    identity: {
      id: "identity",
      title: "Identity",
      summary: name,
      sections: [
        {
          id: "s-name",
          title: "Its identity",
          status: name === "" ? "pending" : "done",
          children: (
            <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} />
          ),
        },
      ],
    },
    work: {
      id: "work",
      title: "Work",
      description: "What it does.",
      sections: [
        { id: "s-tools", title: "Tools", status: "empty", children: <Tools /> },
        {
          id: "s-folder",
          title: "Folder",
          status: folder === "bad" ? { issues: 2 } : "done",
          children: (
            <div data-field="folder">
              <input
                aria-label="folder"
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              />
            </div>
          ),
        },
      ],
    },
    review: { id: "review", title: "Review", children: <p>In short</p> },
  }
  return (
    <>
      <button type="button" onClick={() => wizard.reveal("work", "[data-field=folder]")}>
        show the problem
      </button>
      <button type="button" onClick={wizard.forget}>
        forget
      </button>
      <Wizard
        {...wizard}
        steps={ids.map((id) => all[id])}
        intent={intent}
        footer={({ previous, next, acts }): ReactNode => (
          <FormActionBar
            persistent
            saveWhenClean
            dirty={name !== ""}
            previous={previous}
            next={next}
            showSave={acts}
            saveLabel="Create"
            onSave={onSave}
            onDiscard={() => {}}
          />
        )}
      />
    </>
  )
}

const shownStep = (root: ParentNode) =>
  [...root.querySelectorAll("[data-wizard-step]:not([hidden])")]
    .map((one) => one.getAttribute("data-wizard-step"))
    .join(" ")
/** The line of steps. */
const list = (root: ParentNode) => root.querySelector('nav[aria-label="Steps"]')
const button = (root: ParentNode, label: string) =>
  root.querySelector(`button[aria-label="${label}"]`)

describe("Wizard", () => {
  it("shows one step, says which one it is, and moves with Next and Previous", async () => {
    const { container } = await render(<Page />)
    expect(shownStep(container)).toBe("identity")
    expect(container.textContent).toContain("Step 1 of 3")
    expect(container.querySelector('[aria-label="folder"]')).toBeNull()
    expect(byText(container, "button", "Previous")).toBeNull()

    await click(button(container, "Next: Work"))
    expect(shownStep(container)).toBe("work")
    expect(button(container, "Previous: Identity")).not.toBeNull()
    await click(button(container, "Next: Review"))
    expect(container.textContent).toContain("In short")
    expect(byText(container, "button", "Next")).toBeNull()
  })

  it("reaches any step at once from the list, which marks the current one", async () => {
    const { container } = await render(<Page />)
    expect(list(container)?.querySelector("[aria-current=step]")?.textContent).toContain("Identity")
    await click(byText(list(container) as Element, "button", "Review"))
    expect(shownStep(container)).toBe("review")
    expect(list(container)?.querySelectorAll("[aria-current=step]").length).toBe(1)
    expect(list(container)?.querySelector("[aria-current=step]")?.textContent).toContain("Review")
  })

  it("says in words where each step stands, its sections counted together", async () => {
    const { container } = await render(<Page />)
    expect(list(container)?.textContent).toContain("Identity to fill in")
    await typeInto(container.querySelector('[aria-label="name"]'), "review")
    expect(list(container)?.textContent).toContain("Identity Complete")
    await click(button(container, "Next: Work"))
    await typeInto(container.querySelector('[aria-label="folder"]'), "bad")
    expect(list(container)?.textContent).toContain("2 problems")
  })

  it("keeps what I typed as I move, the page holding it", async () => {
    const { container } = await render(<Page />)
    await typeInto(container.querySelector('[aria-label="name"]'), "review")
    await click(button(container, "Next: Work"))
    await click(button(container, "Previous: Identity"))
    expect(container.querySelector<HTMLInputElement>('[aria-label="name"]')?.value).toBe("review")
  })

  it("keeps what a step holds itself, mounted once and hidden, until the form closes", async () => {
    const { container, unmount } = await render(<Page />)
    expect(lives).toEqual([])
    await click(button(container, "Next: Work"))
    await typeInto(container.querySelector('[aria-label="tool"]'), "gre")
    await click(button(container, "Next: Review"))
    expect(shownStep(container)).toBe("review")
    expect(container.querySelector("[data-wizard-step=work]")?.hasAttribute("hidden")).toBe(true)
    await click(button(container, "Previous: Work"))
    expect(container.querySelector<HTMLInputElement>('[aria-label="tool"]')?.value).toBe("gre")
    expect(lives).toEqual(["on"])
    await unmount()
    expect(lives).toEqual(["on", "off"])
  })

  it("names the current step in a narrow place, and marks what is to fill in by its shape", async () => {
    const { container } = await render(<Page />)
    const [identity, work] = [...(list(container)?.querySelectorAll("button") ?? [])]
    expect(identity?.querySelector("span.sr-only.flex-col")).toBeNull()
    expect(work?.querySelector("span.sr-only.flex-col")?.textContent).toContain("Work")
    await click(work ?? null)
    expect(work?.querySelector("span.sr-only.flex-col")).toBeNull()
    expect(identity?.querySelector("span.sr-only.flex-col")?.textContent).toContain(
      "Identity to fill in",
    )
    expect(identity?.querySelector(".border-dashed")).not.toBeNull()
    await typeInto(container.querySelector('[aria-label="name"]'), "review")
    expect(identity?.querySelector(".border-dashed")).toBeNull()
  })

  it("gives the focus to the title of the step shown, never as the page opens", async () => {
    const { container } = await render(<Page />)
    expect(document.activeElement).toBe(document.body)
    await click(button(container, "Next: Work"))
    expect(document.activeElement?.textContent).toBe("Work")
    expect(document.activeElement?.tagName).toBe("H2")
    // A step of one section: its title is the step's.
    await click(button(container, "Previous: Identity"))
    expect(document.activeElement?.textContent).toBe("Its identity")
    expect(document.activeElement?.tagName).toBe("H2")
  })

  it("leads to a problem in another step, the focus in its field", async () => {
    const { container } = await render(<Page />)
    await click(byText(container, "button", "show the problem"))
    expect(shownStep(container)).toBe("work")
    expect(document.activeElement?.getAttribute("aria-label")).toBe("folder")
    // Again from the same step, once I looked elsewhere.
    container.querySelector<HTMLElement>("button")?.focus()
    await click(byText(container, "button", "show the problem"))
    expect(document.activeElement?.getAttribute("aria-label")).toBe("folder")
  })

  it("creates from its last step, whose recap leads back to the others", async () => {
    const onSave = vi.fn()
    const { container } = await render(<Page onSave={onSave} />)
    const recap = () =>
      [...container.querySelectorAll("[data-wizard-step=review] li")].map((one) => one.textContent)
    expect(byText(container, "button", "Create")).toBeNull()
    await click(byText(list(container) as Element, "button", "Review"))
    expect(recap()).toEqual(["1IdentityTo completeEdit", "WorkEdit"])
    await click(button(container, "Edit: Identity"))
    expect(shownStep(container)).toBe("identity")
    await typeInto(container.querySelector('[aria-label="name"]'), "review")
    await click(byText(list(container) as Element, "button", "Review"))
    expect(recap()[0]).toBe("IdentityreviewEdit")
    await click(byText(container, "button", "Create"))
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it("still saves with the keyboard from any step", async () => {
    const onSave = vi.fn()
    const { container } = await render(<Page onSave={onSave} />)
    await typeInto(container.querySelector('[aria-label="name"]'), "review")
    await key(document.body, "s", { ctrlKey: true })
    await key(document.body, "s", { metaKey: true })
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it("saves something that exists from any step", async () => {
    const { container } = await render(<Page intent="edit" />)
    expect(byText(container, "button", "Create")).not.toBeNull()
  })

  it("finds its step again after a reload, until it is forgotten", async () => {
    const first = await render(<Page keptAs="draft:1" />)
    await click(button(first.container, "Next: Work"))
    await first.unmount()
    const again = await render(<Page keptAs="draft:1" />)
    expect(shownStep(again.container)).toBe("work")
    await click(byText(again.container, "button", "forget"))
    expect(shownStep(again.container)).toBe("work")
    await again.unmount()
    const other = await render(<Page keptAs="draft:1" />)
    expect(shownStep(other.container)).toBe("identity")
  })

  it("goes back to the first step when the one shown is no more", async () => {
    sessionStorage.setItem("daive.wizard.draft:1", "work")
    const { container } = await render(<Page keptAs="draft:1" ids={["identity", "review"]} />)
    expect(shownStep(container)).toBe("identity")
  })
})

describe("mergedStatus", () => {
  it("counts every problem, then what is to complete, then what is complete", () => {
    expect(mergedStatus(["done", { issues: 1 }, "pending", { issues: 2 }])).toEqual({ issues: 3 })
    expect(mergedStatus(["done", "pending", "empty"])).toBe("pending")
    expect(mergedStatus(["empty", "done"])).toBe("done")
    expect(mergedStatus(["empty", "empty"])).toBe("empty")
    expect(mergedStatus([])).toBe("empty")
  })
})
