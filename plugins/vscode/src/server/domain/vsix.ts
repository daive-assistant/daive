import { crc32 } from "node:zlib"

/**
 * A `.vsix`, the package VS Code installs: a zip without compression (`stored`), whose entries are
 * `[Content_Types].xml`, `extension.vsixmanifest` and the extension's files under `extension/`. No
 * dependency: the `crc32` of `node:zlib`, and the same bytes for the same files (no date). Pure.
 */

/** What the extension's own `package.json` says that its `.vsix` repeats. */
interface Identity {
  readonly name: string
  readonly publisher: string
  readonly version: string
  readonly displayName: string
  readonly engine: string
}

const escapeXml = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")

const identityOf = (files: ReadonlyMap<string, string>): Identity => {
  const raw = files.get("package.json")
  if (raw === undefined) throw new Error("A .vsix needs the extension's package.json")
  const json = JSON.parse(raw) as {
    readonly name?: unknown
    readonly publisher?: unknown
    readonly version?: unknown
    readonly displayName?: unknown
    readonly engines?: { readonly vscode?: unknown }
  }
  const text = (value: unknown, fallback: string) =>
    typeof value === "string" && value !== "" ? value : fallback
  return {
    name: text(json.name, "extension"),
    publisher: text(json.publisher, "local"),
    version: text(json.version, "0.0.0"),
    displayName: text(json.displayName, text(json.name, "extension")),
    engine: text(json.engines?.vscode, "*"),
  }
}

/** The extensions of the files, each once, as `[Content_Types].xml` lists them. */
const contentTypesOf = (paths: ReadonlyArray<string>): string => {
  const types: Readonly<Record<string, string>> = {
    ".json": "application/json",
    ".js": "application/javascript",
    ".cjs": "application/javascript",
    ".vsixmanifest": "text/xml",
  }
  const extensions = new Set([".vsixmanifest"])
  for (const path of paths) {
    const extension = /\.[^./]+$/.exec(path)?.[0]
    if (extension !== undefined) extensions.add(extension)
  }
  const defaults = [...extensions]
    .sort()
    .map(
      (extension) =>
        `<Default Extension="${escapeXml(extension)}" ContentType="${escapeXml(types[extension] ?? "application/octet-stream")}"/>`,
    )
  return `<?xml version="1.0" encoding="utf-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">${defaults.join("")}</Types>\n`
}

const manifestOf = (identity: Identity): string =>
  [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">',
    "  <Metadata>",
    `    <Identity Language="en-US" Id="${escapeXml(identity.name)}" Version="${escapeXml(identity.version)}" Publisher="${escapeXml(identity.publisher)}"/>`,
    `    <DisplayName>${escapeXml(identity.displayName)}</DisplayName>`,
    "    <Properties>",
    `      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${escapeXml(identity.engine)}"/>`,
    '      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="workspace"/>',
    "    </Properties>",
    "  </Metadata>",
    '  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>',
    "  <Dependencies/>",
    '  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>',
    "</PackageManifest>",
    "",
  ].join("\n")

/** 1980-01-01 00:00, the zip's first day: the same bytes at every build. */
const DOS_DATE = (1 << 5) | 1
/** The name of an entry is UTF-8 (general purpose flag, bit 11). */
const UTF8_NAMES = 0x0800

/**
 * The `.vsix` of an extension whose files are `files` (paths from the extension's folder, its
 * `package.json` among them).
 */
export const vsixOf = (files: ReadonlyMap<string, string>): Uint8Array => {
  const identity = identityOf(files)
  const own = [...files.keys()].sort()
  const entries: ReadonlyArray<readonly [string, string]> = [
    ["[Content_Types].xml", contentTypesOf(own)],
    ["extension.vsixmanifest", manifestOf(identity)],
    ...own.map((path) => [`extension/${path}`, files.get(path) ?? ""] as const),
  ]
  const locals: Array<Buffer> = []
  const centrals: Array<Buffer> = []
  let offset = 0
  for (const [name, text] of entries) {
    const nameBytes = Buffer.from(name, "utf8")
    const data = Buffer.from(text, "utf8")
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(UTF8_NAMES, 6)
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(0, 10)
    local.writeUInt16LE(DOS_DATE, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(UTF8_NAMES, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(0, 12)
    central.writeUInt16LE(DOS_DATE, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(data.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, data)
    centrals.push(central, nameBytes)
    offset += local.length + nameBytes.length + data.length
  }
  const directory = Buffer.concat(centrals)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...locals, directory, end]))
}
