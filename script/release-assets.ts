#!/usr/bin/env bun
// Assembles and verifies the files attached to a GitHub release.
//
// Inputs (produced by the build workflow and downloaded by the release workflow):
//   installer/dist/NodeCode-Setup.exe
//   installer/dist/NodeCode-Portable.zip
//   packages/cli/dist-cli/cli-windows-x64-baseline/bin/opencode.exe
//   packages/cli/dist-cli-linux/cli-linux-x64-baseline/bin/opencode
//   packages/cli/dist-cli-linux/cli-linux-arm64/bin/opencode
//   packages/cli/dist-cli-darwin/cli-darwin-x64-baseline/bin/opencode
//   packages/cli/dist-cli-darwin/cli-darwin-arm64/bin/opencode
//     (built by the build workflow; required when the corresponding
//     LARPCODE_REQUIRE_LINUX_CLI / LARPCODE_REQUIRE_DARWIN_CLI is 1)
//   script/install-cli.ps1
//   script/install-cli.sh
//
// Output: dist/release/
//   NodeCode-Setup.exe
//   NodeCode-Portable.zip
//   larpcode.exe
//   larpcode-linux-x64, larpcode-linux-arm64
//   larpcode-darwin-x64, larpcode-darwin-arm64 (when the macOS CLIs were built)
//   install-cli.ps1
//   install-cli.sh
//   LarpCode-<version>-source.zip
//   update.json
//   cli.json
//   SHA256SUMS
//
// The script fails if an input is missing or implausibly small, if a generated
// manifest is invalid, or if the Windows CLI does not report the expected
// version when probed on Windows.
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { copyFile, mkdir, readFile, readdir, rm, stat } from "node:fs/promises"
import path from "node:path"
import { $ } from "bun"

const root = path.resolve(import.meta.dir, "..")
process.chdir(root)

const version = (await readFile("VERSION", "utf8")).trim()
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`VERSION must be semver-like, got ${version}`)

const tag = process.env.LARPCODE_TAG || `v${version}`
if (tag !== `v${version}`) throw new Error(`LARPCODE_TAG ${tag} does not match VERSION v${version}`)

const repository = process.env.GITHUB_REPOSITORY || "OmniNodeCo/NodeCode"
const updateUrl =
  process.env.LARPCODE_UPDATE_URL || `https://github.com/${repository}/releases/latest/download/NodeCode-Setup.exe`
if (!updateUrl.startsWith("https://")) throw new Error(`LARPCODE_UPDATE_URL must be https, got ${updateUrl}`)

const installer = "installer/dist/NodeCode-Setup.exe"
const portable = "installer/dist/NodeCode-Portable.zip"
const cli = "packages/cli/dist-cli/cli-windows-x64-baseline/bin/opencode.exe"
// Keyed by `${process.platform}-${process.arch}`, which is what the
// standalone updater looks up, so `larpcode upgrade` works on Linux and macOS
// with no client change.
const unixClis = [
  {
    key: "linux-x64",
    os: "linux",
    source: "packages/cli/dist-cli-linux/cli-linux-x64-baseline/bin/opencode",
    name: "larpcode-linux-x64",
  },
  {
    key: "linux-arm64",
    os: "linux",
    source: "packages/cli/dist-cli-linux/cli-linux-arm64/bin/opencode",
    name: "larpcode-linux-arm64",
  },
  {
    key: "darwin-x64",
    os: "darwin",
    source: "packages/cli/dist-cli-darwin/cli-darwin-x64-baseline/bin/opencode",
    name: "larpcode-darwin-x64",
  },
  {
    key: "darwin-arm64",
    os: "darwin",
    source: "packages/cli/dist-cli-darwin/cli-darwin-arm64/bin/opencode",
    name: "larpcode-darwin-arm64",
  },
] as const
const requireLinuxClis = process.env.LARPCODE_REQUIRE_LINUX_CLI === "1"
const requireDarwinClis = process.env.LARPCODE_REQUIRE_DARWIN_CLI === "1"
const installScript = "script/install-cli.ps1"
const unixInstallScript = "script/install-cli.sh"
const release = path.join(root, "dist", "release")
const installerName = "NodeCode-Setup.exe"
const portableName = "NodeCode-Portable.zip"
const cliName = "larpcode.exe"
const sourceName = `LarpCode-${version}-source.zip`

async function exists(target: string) {
  try {
    await stat(target)
    return true
  } catch {
    return false
  }
}

async function require(file: string, label: string, minimum: number) {
  if (!(await exists(file))) throw new Error(`${label} is missing: ${file}`)
  const size = (await stat(file)).size
  if (size < minimum) throw new Error(`${label} is suspiciously small: ${file} (${size} bytes)`)
}

function sha256(file: string) {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash("sha256")
    createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")))
  })
}

await require(installer, "installer", 50 * 1024 * 1024)
await require(portable, "portable package", 50 * 1024 * 1024)
await require(cli, "standalone Windows CLI", 20 * 1024 * 1024)
await require(installScript, "CLI install script", 1024)
await require(unixInstallScript, "Linux/macOS CLI install script", 1024)
// The Unix binaries are built and smoke-tested on their native runners by the
// build workflow; here we only check they exist and are plausibly compiled
// CLIs, then publish them under stable asset names.
const includedUnixClis: (typeof unixClis)[number][] = []
for (const unixCli of unixClis) {
  if (await exists(unixCli.source)) {
    await require(unixCli.source, `Standalone CLI (${unixCli.key})`, 20 * 1024 * 1024)
    includedUnixClis.push(unixCli)
  } else if (unixCli.os === "linux" ? requireLinuxClis : requireDarwinClis) {
    throw new Error(`Standalone CLI is missing: ${unixCli.source}`)
  } else {
    console.warn(`warning: ${unixCli.source} not found; release will not include ${unixCli.name}`)
  }
}

// The release workflow runs on Linux, where the Windows executable cannot be
// spawned. The build workflow verifies both Windows CLI binaries before upload.
if (process.platform === "win32") {
  const probe = Bun.spawnSync([path.resolve(cli), "--version"])
  if (probe.exitCode !== 0) {
    throw new Error(`larpcode.exe --version failed: ${probe.stderr.toString().trim() || `exit ${probe.exitCode}`}`)
  }
  const reported = probe.stdout.toString().trim()
  if (reported !== `larpcode v${version}`) {
    throw new Error(`larpcode.exe --version reported ${JSON.stringify(reported)}, expected "larpcode v${version}"`)
  }
}

await rm(release, { recursive: true, force: true })
await mkdir(release, { recursive: true })

await copyFile(installer, path.join(release, installerName))
await copyFile(portable, path.join(release, portableName))
await copyFile(cli, path.join(release, cliName))
for (const unixCli of includedUnixClis) await copyFile(unixCli.source, path.join(release, unixCli.name))
await copyFile(installScript, path.join(release, "install-cli.ps1"))
// Normalize to LF: install-cli.sh must not carry CRLF even if the checkout on
// the assembly runner handed us a CRLF file.
await Bun.write(
  path.join(release, "install-cli.sh"),
  (await readFile(unixInstallScript, "utf8")).replaceAll("\r\n", "\n"),
)
await $`git archive --format=zip --prefix=LarpCode-${version}/ -o ${path.join(release, sourceName)} HEAD`

const installerSha = await sha256(path.join(release, installerName))
const cliSha = await sha256(path.join(release, cliName))
const unixCliShas = new Map<string, string>()
for (const unixCli of includedUnixClis)
  unixCliShas.set(unixCli.key, await sha256(path.join(release, unixCli.name)))

await Bun.write(
  path.join(release, "update.json"),
  JSON.stringify({ version, url: updateUrl, sha256: installerSha, notes: "" }, null, 2) + "\n",
)
await Bun.write(
  path.join(release, "cli.json"),
  JSON.stringify(
    {
      version,
      assets: {
        "win32-x64": {
          url: `https://github.com/${repository}/releases/download/${tag}/${cliName}`,
          sha256: cliSha,
        },
        ...Object.fromEntries(
          includedUnixClis.map((unixCli) => [
            unixCli.key,
            {
              url: `https://github.com/${repository}/releases/download/${tag}/${unixCli.name}`,
              sha256: unixCliShas.get(unixCli.key)!,
            },
          ]),
        ),
      },
    },
    null,
    2,
  ) + "\n",
)

const names = (await readdir(release, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== "SHA256SUMS")
  .map((entry) => entry.name)
  .sort()
const sums = await Promise.all(names.map(async (name) => `${await sha256(path.join(release, name))}  ${name}`))
await Bun.write(path.join(release, "SHA256SUMS"), sums.join("\n") + "\n")

// Read the manifests back so a typo cannot ship a feed the CLIs reject.
const update = (await Bun.file(path.join(release, "update.json")).json()) as {
  version?: string
  url?: string
  sha256?: string
}
if (update.version !== version) throw new Error("update.json has the wrong version")
if (update.url !== updateUrl) throw new Error("update.json has the wrong url")
if (update.sha256 !== installerSha) throw new Error("update.json has the wrong installer sha256")

const manifest = (await Bun.file(path.join(release, "cli.json")).json()) as {
  version?: string
  assets?: Record<string, { url?: string; sha256?: string }>
}
if (manifest.version !== version) throw new Error("cli.json has the wrong version")
if (manifest.assets?.["win32-x64"]?.sha256 !== cliSha) throw new Error("cli.json has the wrong CLI sha256")
if (!manifest.assets?.["win32-x64"]?.url?.endsWith(`/${tag}/${cliName}`)) {
  throw new Error("cli.json has the wrong CLI url")
}
for (const unixCli of includedUnixClis) {
  if (manifest.assets?.[unixCli.key]?.sha256 !== unixCliShas.get(unixCli.key))
    throw new Error(`cli.json has the wrong ${unixCli.key} CLI sha256`)
  if (!manifest.assets?.[unixCli.key]?.url?.endsWith(`/${tag}/${unixCli.name}`)) {
    throw new Error(`cli.json has the wrong ${unixCli.key} CLI url`)
  }
}

const shippedInstallScript = await readFile(path.join(release, "install-cli.sh"), "utf8")
if (shippedInstallScript.includes("\r")) throw new Error("install-cli.sh must ship with LF line endings")

console.log(`release assets for LarpCode ${version} (${tag}):`)
for (const line of sums) {
  const [hash, name] = line.split("  ")
  const size = (await stat(path.join(release, name!))).size
  console.log(`  ${name}  ${(size / 1024 / 1024).toFixed(1)} MB  ${hash!.slice(0, 12)}…`)
}
