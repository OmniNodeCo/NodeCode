import { app } from "electron"

type Channel = "local" | "dev" | "beta" | "prod"

const raw = import.meta.env.OPENCODE_CHANNEL

// NodeCode: default to "local" so the User-Agent sent to opencode.ai matches
// the standalone CLI build (opencode/local/<ver>/opencode-cli).
export const CHANNEL: Channel = raw === "local" || raw === "dev" || raw === "beta" || raw === "prod" ? raw : "local"

export const VERSION = app.isPackaged ? app.getVersion() : (process.env.OPENCODE_VERSION ?? app.getVersion())

// Drives app.setName(), which feeds the Windows taskbar/Alt-Tab tooltip and
// the macOS Dock/menu bar label. Must match electron-builder productName.
const appNames: Record<string, string> = {
  local: "NodeCode",
  dev: "NodeCode Dev",
  beta: "NodeCode Beta",
  prod: "NodeCode",
}

// NodeCode's own app-data folder, separate from OpenCode and the older
// ai.larpcode.desktop profiles. configureApplication places non-portable
// userData (and its sidecar XDG roots) here.
const appDataNames: Record<string, string> = {
  local: "NodeCode Dev",
  dev: "NodeCode Dev",
  beta: "NodeCode Beta",
  prod: "NodeCode",
}

export const APP_DATA_NAME = appDataNames[CHANNEL] ?? "NodeCode"

const appIDs: Record<string, string> = {
  local: "ai.larpcode.desktop.dev",
  dev: "ai.larpcode.desktop.dev",
  beta: "ai.larpcode.desktop.beta",
  prod: "ai.larpcode.desktop",
}

// Local renderer/server mode keeps the dev application identity. Fallback
// covers any unexpected CHANNEL value so app.setName never receives undefined.
const isProduction =
  app.isPackaged ||
  CHANNEL === "prod" ||
  (!process.env.OPENCODE_DESKTOP_CLI_DEV && !process.env.ELECTRON_RENDERER_URL && CHANNEL !== "local" && CHANNEL !== "dev")

export const APP_NAME = isProduction ? (appNames[CHANNEL] ?? "NodeCode") : "NodeCode"

export const APP_ID = isProduction ? (appIDs[CHANNEL] ?? "ai.larpcode.desktop") : (appIDs[CHANNEL] ?? "ai.larpcode.desktop.dev")
