/**
 * What Vite tells the code it builds (`import.meta.env`): the Devtools read whether the interface
 * is a development build, whose numbers the tab "Speed" refuses. Absent where Vite did not build.
 */
interface ImportMetaEnv {
  readonly DEV: boolean
}

interface ImportMeta {
  readonly env?: ImportMetaEnv
}
