import { describe, expect, it } from "vitest"
import { copyIssues } from "../src/i18n/index.ts"
import { GalleryMessages } from "./messages.ts"
import { MoreGalleryMessages } from "./sections/messages.ts"

describe("gallery catalogs", () => {
  it("follow the copy rules of the components", () => {
    expect([GalleryMessages, MoreGalleryMessages].flatMap(copyIssues)).toEqual([])
  })
})
