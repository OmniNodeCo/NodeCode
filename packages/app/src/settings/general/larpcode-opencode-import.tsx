import { Button } from "@opencode/ui/button"
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { createOpenCodeImportController, openCodeImportDirectory } from "@/home/sessions/opencode-import-controller"
import {
  importOpenCodeCredentials,
  refreshCredentialProviders,
  type CredentialImportResult,
  type OpenCodeCredentialList,
} from "@/opencode-import/credentials"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"

type CredentialsPage =
  | { readonly status: "loading" }
  | { readonly status: "ready"; readonly list: OpenCodeCredentialList }
  | { readonly status: "error"; readonly message: string }

export function SettingsOpenCodeImport() {
  const language = useLanguage()
  const platform = usePlatform()
  const servers = useServers()
  const global = useGlobal()

  const sidecar = createMemo(() => servers.list.find(ServerConnection.builtin))
  const server = createMemo(() => {
    const conn = sidecar()
    return conn ? global.serverCtx(ServerConnection.key(conn)) : undefined
  })
  const target = createMemo(() => {
    const conn = sidecar()
    const directory = openCodeImportDirectory(server())
    return conn && directory ? { conn, directory } : undefined
  })

  const sessionImport = createOpenCodeImportController({ dialogId: "settings-opencode-import" })

  const [page, setPage] = createSignal<CredentialsPage>({ status: "loading" })
  const [importing, setImporting] = createSignal(false)
  let disposed = false
  let loadedFor: unknown

  onCleanup(() => {
    disposed = true
  })

  const loadCredentials = async (bridge: NonNullable<typeof platform.opencodeImport>) => {
    try {
      const list = await bridge.listCredentials()
      if (disposed) return
      setPage({ status: "ready", list })
    } catch (error) {
      if (disposed) return
      setPage({
        status: "error",
        message: errorMessage(error, language.t("larpcode.credentialImport.checkFailed")),
      })
    }
  }

  createEffect(() => {
    const bridge = platform.opencodeImport
    const ctx = server()

    if (!bridge) return
    if (!ctx) {
      if (loadedFor === "no-server") return
      loadedFor = "no-server"
      setPage({ status: "error", message: language.t("larpcode.credentialImport.serverUnavailable") })
      return
    }
    if (loadedFor === ctx) return
    loadedFor = ctx
    setPage({ status: "loading" })
    void loadCredentials(bridge)
  })

  const report = (result: CredentialImportResult) => {
    if (result.imported > 0) {
      showToast({
        variant: result.errors.length > 0 ? "error" : "success",
        title: language.t("larpcode.credentialImport.importedTitle"),
        description:
          result.skipped > 0
            ? language.plural("larpcode.credentialImport.importedWithSkipped", result.imported, {
                skipped: result.skipped,
              })
            : language.plural("larpcode.credentialImport.imported", result.imported),
        duration: 5_000,
      })

      if (result.errors.length > 0)
        showToast({
          variant: "error",
          title: language.t("larpcode.credentialImport.partialTitle"),
          description: result.errors[0],
          duration: 8_000,
        })

      return
    }

    if (result.errors.length > 0) {
      showToast({
        variant: "error",
        title: language.t("larpcode.credentialImport.errorTitle"),
        description: result.errors[0],
        duration: 8_000,
      })
      return
    }

    showToast({
      title: language.t("larpcode.credentialImport.noneTitle"),
      description: language.plural("larpcode.credentialImport.none", result.skipped),
      duration: 4_000,
    })
  }

  const importCredentials = async () => {
    const current = page()
    const ctx = server()

    if (importing() || current.status !== "ready" || !ctx) return
    setImporting(true)

    try {
      const existing = await ctx.sdk.api.credential.list()
      const result = await importOpenCodeCredentials({
        credentials: current.list.credentials,
        existing,
        create: (credential) => ctx.sdk.api.credential.create(credential),
      })

      report(result)
      if (result.imported > 0) await refreshCredentialProviders(ctx)
    } catch (error) {
      showToast({
        variant: "error",
        title: language.t("larpcode.credentialImport.importFailed"),
        description: errorMessage(error, ""),
        duration: 8_000,
      })
    } finally {
      if (!disposed) setImporting(false)
    }
  }

  const availableCredentials = () => {
    const current = page()

    return current.status === "ready" ? current.list.credentials : []
  }

  const credentialsDescription = () => {
    const current = page()

    if (current.status === "loading") return language.t("settings.opencodeImport.loading")
    if (current.status === "error") return current.message
    if (current.list.credentials.length === 0) return language.t("settings.opencodeImport.credentials.none")

    return language.plural("settings.opencodeImport.credentials.found", current.list.credentials.length)
  }

  const sessionsDescription = () =>
    target()
      ? language.t("settings.opencodeImport.sessions.description")
      : language.t("settings.opencodeImport.sessions.noTarget")

  return (
    <SettingsList>
      <SettingsRow
        title={language.t("settings.opencodeImport.credentials.title")}
        description={credentialsDescription()}
      >
        <Button
          variant="outline"
          size="small"
          disabled={importing() || availableCredentials().length === 0}
          data-action="settings-opencode-import-credentials"
          onClick={() => void importCredentials()}
        >
          {importing()
            ? language.t("settings.opencodeImport.credentials.importing")
            : language.t("settings.opencodeImport.credentials.import")}
        </Button>
      </SettingsRow>
      <SettingsRow
        title={language.t("settings.opencodeImport.sessions.title")}
        description={sessionsDescription()}
      >
        <Button
          variant="outline"
          size="small"
          disabled={!target() || sessionImport.state().status !== "idle"}
          data-action="settings-opencode-import-sessions"
          onClick={() => {
            const current = target()
            if (current) sessionImport.start(current)
          }}
        >
          {language.t("settings.opencodeImport.sessions.import")}
        </Button>
      </SettingsRow>
    </SettingsList>
  )
}
