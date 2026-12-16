/**
 * What a plugin's tests are written with: the real app on a temporary home (`TestApp`), and
 * clients of the core's and a plugin's RPCs on it.
 */
export {
  coreClient,
  pluginClient,
  TestApp,
  type TestAppOptions,
} from "@daive/core/testing"
