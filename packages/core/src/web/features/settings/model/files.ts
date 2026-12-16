/** Where Daive keeps its settings in its state folder `home` (`settings.json`). */
export const settingsFileOf = (home: string): string => `${home}/settings.json`

/** Where Daive keeps its secrets in its state folder `home` (`secrets.json`). */
export const secretsFileOf = (home: string): string => `${home}/secrets.json`
