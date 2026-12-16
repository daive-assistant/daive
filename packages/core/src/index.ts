/**
 * What a project is written with: `defineConfig` for its `daive.config.ts`, and `loadProject` for
 * a program that is not written with Effect (a launcher, a build script). The web build is
 * `@daive/core/vite`.
 */
export { loadProject } from "./loadProject.ts"
export {
  defineConfig,
  type ProjectConfig,
  type ProjectDescriptor,
  type ProjectProblem,
  ProjectRefused,
} from "./project/index.ts"
