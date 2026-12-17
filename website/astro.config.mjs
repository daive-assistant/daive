// @ts-check
import starlight from "@astrojs/starlight"
import { defineConfig } from "astro/config"
import { site } from "./src/site.ts"

export default defineConfig({
  site: site.url,
  base: site.base,
  integrations: [
    starlight({
      title: site.name,
      description: site.tagline,
      social: [{ icon: "github", label: "GitHub", href: site.repository }],
      editLink: { baseUrl: `${site.repository}/edit/main/website/` },
      customCss: ["./src/styles/custom.css"],
      sidebar: [
        {
          label: "Start here",
          items: [
            { label: "Introduction", slug: "docs" },
            { label: "Getting started", slug: "docs/getting-started" },
          ],
        },
        { label: "Write a plugin", items: [{ autogenerate: { directory: "docs/guides" } }] },
        { label: "Concepts", items: [{ autogenerate: { directory: "docs/concepts" } }] },
        { label: "Reference", items: [{ autogenerate: { directory: "docs/reference" } }] },
      ],
    }),
  ],
})
