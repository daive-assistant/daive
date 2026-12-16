# @daive/website

The daive website: the landing page and the documentation, built with
[Astro](https://astro.build) and [Starlight](https://starlight.astro.build).

```sh
pnpm install
pnpm dev      # http://localhost:4321/daive/
pnpm build    # static site in dist/
```

- The landing page is `src/content/docs/index.mdx`.
- Documentation pages live in `src/content/docs/docs/` and are served under `/docs/`.
- The product name, URL and base path are in `src/site.ts` ("daive" is a code name).

Pushes to `main` that touch `website/` deploy the site to GitHub Pages
(`.github/workflows/website.yml`).
