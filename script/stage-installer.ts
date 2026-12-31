#!/usr/bin/env bun
// Stages the Windows installer tree under installer/ and optionally runs Inno
// Setup. Called by .github/workflows/build.yml after the CLI and desktop
// builds finish; also usable locally.
//
// Layout produced (matches installer/NodeCode-Setup.iss):
//   installer/app/electron/electron.exe
//   installer/app/desktop-pkg/{package.json,out,resources,node_modules}
//   installer/app/shortcuts/{NodeCode.vbs,nodecode.cmd}
//   installer/deps/warp/{wireproxy.exe,wgcf.exe,usque.exe,LICENSE.wireproxy,LICENSE.wgcf,LICENSE.usque}
//   installer/deps/tor/{tor.exe,geoip,geoip6,lyrebird.exe,conjure-client.exe,pt_config.json}
//   installer/deps/impersonate/{curl-impersonate.exe,LICENSE}
//   installer/deps/electron/electron.exe (or a node_modules fallback)
//
// Outputs:
//   installer/dist/NodeCode-Setup.exe    (Inno Setup installer)
//   installer/dist/NodeCode-Portable.zip (GUI-only portable build; no CLI
//                                         launcher, shortcuts folder, or PATH
//                                         integration)
//
// Tor, curl-impersonate, wireproxy, wgcf, usque, and Electron are third-party
// binaries and are never committed. The build workflow downloads them into
// installer/deps before this runs (script/fetch-installer-deps.ts and
// script/fetch-electron.ts).
import { $ } from "bun"
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { installerDepsExpectations, verifyInstallerDeps } from "../packages/util/src/larpcode-installer-deps"

const root = path.resolve(import.meta.dir, "..")
process.chdir(root)

const version = (await readFile("VERSION", "utf8")).trim()
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`VERSION must be semver-like, got ${version}`)

const tag = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME : undefined
if (tag && tag !== `v${version}`) throw new Error(`tag ${tag} does not match VERSION v${version}`)

const stage = path.join(root, "installer", "app")
const pkgDir = path.join(stage, "desktop-pkg")

async function exists(target: string) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

for (const required of ["packages/desktop/out/main/index.js", "packages/desktop/resources/icons/icon.ico"]) {
  if (!(await exists(required))) throw new Error(`${required} is missing; run the desktop build first`)
}

// Tor, curl-impersonate, and the userspace WARP helpers are release inputs,
// not source. Fail loudly rather than ship an installer whose reset/egress
// paths silently fall back.
const deps: Array<[string, string]> = [
  ["installer/deps/warp/wireproxy.exe", "wireproxy.exe"],
  ["installer/deps/warp/wgcf.exe", "wgcf.exe"],
  ["installer/deps/warp/usque.exe", "usque.exe"],
  ["installer/deps/warp/LICENSE.wireproxy", "wireproxy LICENSE"],
  ["installer/deps/warp/LICENSE.wgcf", "wgcf LICENSE"],
  ["installer/deps/warp/LICENSE.usque", "usque LICENSE"],
  ["installer/deps/tor/tor.exe", "tor.exe"],
  ["installer/deps/tor/geoip", "geoip"],
  ["installer/deps/tor/lyrebird.exe", "lyrebird.exe"],
  ["installer/deps/tor/conjure-client.exe", "conjure-client.exe"],
  ["installer/deps/impersonate/curl-impersonate.exe", "curl-impersonate.exe"],
  ["installer/deps/impersonate/LICENSE", "curl-impersonate LICENSE"],
]
const missing = []
for (const [file, label] of deps) if (!(await exists(file))) missing.push(`${label} (${file})`)
if (missing.length > 0) {
  throw new Error(
    [
      "installer deps are missing:",
      ...missing.map((item) => `  - ${item}`),
      "Run script/fetch-installer-deps.ts or place the binaries manually (see installer/deps/README.md).",
    ].join("\n"),
  )
}

const problems = await verifyInstallerDeps("installer/deps", installerDepsExpectations("windows-x64"))
if (problems.length > 0) {
  throw new Error(
    [
      "installer deps failed verification:",
      ...problems.map((item) => `  - ${item}`),
      "Re-run script/fetch-installer-deps.ts (the pinned manifest hashes must match).",
    ].join("\n"),
  )
}

await rm(stage, { recursive: true, force: true })
await mkdir(pkgDir, { recursive: true })

await cp("packages/desktop/out", path.join(pkgDir, "out"), { recursive: true })
await cp("packages/desktop/resources", path.join(pkgDir, "resources"), { recursive: true })

// The staged package.json is what Electron reads for app.getVersion(). Do not
// ship the workspace manifest: it carries devDependencies and workspace links.
const manifest = (await Bun.file("packages/desktop/package.json").json()) as {
  type?: string
  dependencies?: Record<string, string>
}
await writeFile(
  path.join(pkgDir, "package.json"),
  JSON.stringify(
    {
      name: "larpcode-desktop",
      productName: "NodeCode",
      version,
      type: manifest.type ?? "module",
      main: "./out/main/index.js",
      dependencies: manifest.dependencies ?? {},
    },
    null,
    2,
  ) + "\n",
)

// Runtime dependencies are the five standalone packages in the manifest.
// Workspace code is already bundled into out/ by electron-vite.
await $`bun install --cwd ${pkgDir} --production --ignore-scripts --no-save`

// Electron itself is copied verbatim so the launcher can run
// `electron.exe <install>/desktop-pkg`. The build workflow stages a verified
// download under installer/deps/electron; the node_modules locations remain as
// fallbacks for local builds. Bun's isolated install may leave only the virtual
// store copy, so scan that too.
async function findElectronRuntime() {
  const candidates = [
    process.env.LARPCODE_ELECTRON_DIR,
    "installer/deps/electron",
    "packages/desktop/node_modules/electron/dist",
    "node_modules/electron/dist",
  ].filter((dir): dir is string => Boolean(dir))

  for (const dir of candidates) if (await exists(path.join(dir, "electron.exe"))) return dir

  try {
    for (const entry of await readdir(path.join("node_modules", ".bun"))) {
      if (!entry.startsWith("electron@")) continue
      const dir = path.join("node_modules", ".bun", entry, "node_modules", "electron", "dist")
      if (await exists(path.join(dir, "electron.exe"))) return dir
    }
  } catch {}

  return undefined
}

const electronDir = await findElectronRuntime()
if (!electronDir) {
  throw new Error(
    [
      "Electron runtime not found.",
      "Run `bun run script/fetch-electron.ts` (distribution builds) or `bun install` in packages/desktop.",
      "Searched:",
      "  - $LARPCODE_ELECTRON_DIR",
      "  - installer/deps/electron",
      "  - packages/desktop/node_modules/electron/dist",
      "  - node_modules/electron/dist",
      "  - node_modules/.bun/electron@*/node_modules/electron/dist",
    ].join("\n"),
  )
}
await cp(electronDir, path.join(stage, "electron"), { recursive: true })

await cp("shortcuts", path.join(stage, "shortcuts"), { recursive: true })

console.log(`staged NodeCode ${version} into installer/app`)

// Portable build: same GUI runtime and bundled deps as the installer, but a
// self-contained extracted folder with no terminal launcher, no shortcuts
// folder, no Start Menu integration, and no PATH changes. The desktop app
// detects portable.flag / LARPCODE_PORTABLE_DIR and stores its data inside the
// extracted folder.
async function zipFolder(parent: string, folder: string, destination: string) {
  await rm(destination, { force: true })
  const sevenZipCandidates = [
    process.env.SEVEN_ZIP,
    "C:/Program Files/7-Zip/7z.exe",
    "C:/Program Files (x86)/7-Zip/7z.exe",
  ].filter((value): value is string => Boolean(value))
  let sevenZip: string | undefined
  for (const candidate of sevenZipCandidates) {
    if (await exists(candidate)) {
      sevenZip = candidate
      break
    }
  }
  const run = (command: string[]) => {
    const result = Bun.spawnSync(command, { cwd: parent, stdout: "pipe", stderr: "pipe" })
    if (result.exitCode !== 0) {
      throw new Error(
        `${command[0]} failed (${result.exitCode}): ${result.stderr.toString().trim() || result.stdout.toString().trim()}`,
      )
    }
  }
  if (sevenZip) {
    run([sevenZip, "a", "-tzip", "-mx=5", "-mmt=on", "-bd", "-bso0", "-bsp0", "-y", destination, folder])
    return
  }
  // Windows 10+ ships bsdtar, which chooses zip from the .zip extension.
  run([process.env.TAR || "tar.exe", "-a", "-c", "-f", destination, "-C", parent, folder])
}

async function buildPortable() {
  const portableParent = path.join(root, "installer", "portable")
  const portableName = "NodeCode-Portable"
  const portableApp = path.join(portableParent, portableName)
  await rm(portableApp, { recursive: true, force: true })
  await mkdir(portableApp, { recursive: true })

  await cp(path.join(stage, "electron"), path.join(portableApp, "electron"), { recursive: true })
  await cp(path.join(stage, "desktop-pkg"), path.join(portableApp, "desktop-pkg"), { recursive: true })
  for (const folder of ["warp", "tor", "impersonate"]) {
    await cp(path.join("installer", "deps", folder), path.join(portableApp, "deps", folder), { recursive: true })
  }

  // Read by configureApplication() to keep userData/XDG state inside the
  // portable folder, skip protocol registration, and disable the Inno updater.
  await writeFile(path.join(portableApp, "portable.flag"), "")
  await writeFile(
    path.join(portableApp, "NodeCode.vbs"),
    [
      "' NodeCode portable launcher. portable.flag next to this script keeps",
      "' all app data inside the data folder beside it.",
      "Option Explicit",
      "Dim shell, scriptDir, appRoot, electronExe, desktopPkg",
      'Set shell = CreateObject("WScript.Shell")',
      'scriptDir = Left(WScript.ScriptFullName, InStrRev(WScript.ScriptFullName, "\\"))',
      "appRoot = Left(scriptDir, Len(scriptDir) - 1)",
      'electronExe = appRoot & "\\electron\\electron.exe"',
      'desktopPkg = appRoot & "\\desktop-pkg"',
      'shell.Run """" & electronExe & """ """ & desktopPkg & """", 1, False',
      "",
    ].join("\r\n"),
  )

  const required = [
    "electron/electron.exe",
    "desktop-pkg/out/main/index.js",
    "desktop-pkg/resources/opencode-cli.exe",
    "deps/tor/tor.exe",
    "deps/warp/wireproxy.exe",
    "deps/impersonate/curl-impersonate.exe",
    "portable.flag",
    "NodeCode.vbs",
  ]
  for (const file of required) {
    if (!(await exists(path.join(portableApp, file)))) throw new Error(`portable package is missing ${file}`)
  }
  for (const forbidden of ["shortcuts", "nodecode.cmd"]) {
    if (await exists(path.join(portableApp, forbidden))) {
      throw new Error(`portable package must not include ${forbidden}`)
    }
  }

  const zipPath = path.join(root, "installer", "dist", `${portableName}.zip`)
  await mkdir(path.dirname(zipPath), { recursive: true })
  await zipFolder(portableParent, portableName, zipPath)
  const zipSize = (await stat(zipPath)).size
  if (zipSize < 50 * 1024 * 1024) {
    throw new Error(`portable package is suspiciously small: ${zipPath} (${zipSize} bytes)`)
  }
  console.log(`portable package written to installer/dist/${portableName}.zip`)
}

await buildPortable()

if (process.env.LARPCODE_SKIP_ISCC === "1") process.exit(0)

const isccCandidates = [
  process.env.ISCC,
  "C:/Program Files (x86)/Inno Setup 6/ISCC.exe",
  "C:/Program Files/Inno Setup 6/ISCC.exe",
].filter(Boolean) as string[]
const iscc = (await Promise.all(isccCandidates.map(async (file) => ((await exists(file)) ? file : undefined)))).find(
  Boolean,
)
if (!iscc) throw new Error("ISCC.exe not found; install Inno Setup 6 or set ISCC")

await $`${iscc} /DAppVersion=${version} ${path.join("installer", "NodeCode-Setup.iss")}`
console.log(`installer written to installer/dist/NodeCode-Setup.exe`)
