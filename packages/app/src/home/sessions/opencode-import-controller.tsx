import type { SessionInfo } from "@opencode/client/promise"
import { useDialog } from "@opencode/ui/context/dialog"
import { useQueryClient } from "@tanstack/solid-query"
import { batches } from "@opencode/util/session-import"
import { createSignal, onCleanup, untrack } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { errorMessage } from "@/shell/layout/helpers"
import { createProjectSessionActions } from "@/shell/tabs/project-sessions"
import { showToast } from "@/shell/notifications/toast"
import { OpenCodeImportDialog } from "./import-dialog"
import {
  INITIAL_OPENCODE_IMPORT_STATE,
  transitionOpenCodeImport,
  type OpenCodeImportEffect,
  type OpenCodeImportEvent,
  type OpenCodeImportState,
  type OpenCodeImportTarget,
} from "./opencode-import-machine"

const OPENCODE_IMPORT_PAGE_SIZE = 250
const OPENCODE_IMPORT_MAX_BATCH_BYTES = 8 * 1024 * 1024

/** The default destination for an import started outside Home: the server's latest project, then its path. */
export function openCodeImportDirectory(ctx: ServerCtx | undefined): string | undefined {
  if (!ctx) return undefined

  return (
    ctx.projects.last()?.worktree ||
    ctx.projects.unique()[0]?.worktree ||
    ctx.sync.data.project[0]?.worktree ||
    ctx.sync.data.path.directory ||
    ctx.sync.data.path.worktree ||
    ctx.sync.data.path.home ||
    undefined
  )
}

/** Drives the OpenCode session picker and uploads the chosen transcript through the desktop bridge. */
export function createOpenCodeImportController(options: { readonly dialogId: string }) {
  const dialog = useDialog()
  const language = useLanguage()
  const platform = usePlatform()
  const queryClient = useQueryClient()
  const global = useGlobal()
  const sessions = createProjectSessionActions()

  const [importState, setImportState] = createSignal<OpenCodeImportState>(INITIAL_OPENCODE_IMPORT_STATE)
  const importQueue: OpenCodeImportEvent[] = []
  const importRuns = new Map<number, { cancelled: boolean }>()
  const importDialogs = new Map<number, AbortController>()

  const dispatchImport = (event: OpenCodeImportEvent) =>
    untrack(() => {
      importQueue.push(event)
      if (importQueue.length === 1) drainImport()
    })

  function drainImport() {
    while (importQueue.length > 0) {
      const event = importQueue[0]!

      try {
        const previous = importState()
        const next = transitionOpenCodeImport(previous, event)

        if (next.state !== previous) setImportState(next.state)
        next.effects.forEach((effect) => {
          Promise.try(() => runImportEffect(effect)).catch((cause: unknown) =>
            console.error("[opencode.import]", cause),
          )
        })
      } finally {
        importQueue.shift()
      }
    }
  }

  function runImportEffect(effect: OpenCodeImportEffect) {
    if (effect.type === "dialog.open") {
      const controller = new AbortController()

      importDialogs.set(effect.attempt, controller)
      void dialog.show(
        () => <OpenCodeImportDialog state={importState()} dispatch={dispatchImport} />,
        () => {
          importDialogs.delete(effect.attempt)
          dispatchImport({ type: "dialog.dismissed", attempt: effect.attempt })
        },
        options.dialogId,
        controller.signal,
      )

      return
    }

    if (effect.type === "dialog.close") {
      importDialogs.get(effect.attempt)?.abort()
      importDialogs.delete(effect.attempt)
      dialog.close(options.dialogId)

      return
    }

    const bridge = platform.opencodeImport

    if (effect.type === "list.load") {
      if (!bridge) {
        dispatchImport({
          type: "list.failed",
          attempt: effect.attempt,
          cause: new Error(language.t("home.sessions.import.loadFailedFallback")),
        })

        return
      }

      void bridge.list().then(
        (list) => dispatchImport({ type: "list.succeeded", attempt: effect.attempt, list }),
        (cause: unknown) => dispatchImport({ type: "list.failed", attempt: effect.attempt, cause }),
      )

      return
    }

    if (effect.type === "prepare.run") {
      if (!bridge) {
        dispatchImport({
          type: "prepare.failed",
          attempt: effect.attempt,
          cause: new Error(language.t("home.sessions.import.loadFailedFallback")),
        })

        return
      }

      void bridge
        .prepare({
          database: effect.session.database,
          sessionID: effect.session.id,
          directory: effect.target.directory,
        })
        .then(
          (prepared) =>
            dispatchImport({
              type: "prepare.succeeded",
              attempt: effect.attempt,
              token: prepared.token,
              info: prepared.info,
              title: prepared.title,
              total: prepared.total,
            }),
          (cause: unknown) => dispatchImport({ type: "prepare.failed", attempt: effect.attempt, cause }),
        )

      return
    }

    if (effect.type === "import.run") {
      const ctx = global.serverCtx(ServerConnection.key(effect.target.conn))

      if (!ctx) {
        dispatchImport({
          type: "import.failed",
          attempt: effect.attempt,
          cause: new Error(language.t("home.sessions.import.serverUnavailable")),
        })

        return
      }

      if (!bridge) {
        dispatchImport({
          type: "import.failed",
          attempt: effect.attempt,
          cause: new Error(language.t("home.sessions.import.loadFailedFallback")),
        })

        return
      }

      const run = { cancelled: false }

      importRuns.set(effect.attempt, run)
      void uploadImport(effect, ctx, bridge, run)

      return
    }

    if (effect.type === "import.cancel") {
      const run = importRuns.get(effect.attempt)

      if (run) run.cancelled = true

      return
    }

    if (effect.type === "token.release") {
      if (bridge) void bridge.release(effect.token).catch(() => undefined)

      return
    }

    if (effect.type === "session.cleanup") {
      void cleanupImportedSession(effect.target, effect.sessionID)

      return
    }

    if (effect.type === "session.imported") {
      void queryClient.invalidateQueries({ queryKey: ["home-sessions", effect.target.conn], exact: true })
      sessions.openProjectSession(effect.target.conn, effect.target.directory, effect.session)

      return
    }

    if (effect.type === "toast.success") {
      showToast({
        variant: "success",
        title: language.plural("home.sessions.import.success", effect.count, { title: effect.title }),
      })

      return
    }

    if (effect.type === "toast.failed") {
      const detail = errorMessage(effect.cause, "")

      showToast({
        variant: "error",
        title: language.t("home.sessions.import.failedTitle"),
        ...(detail ? { description: detail } : {}),
      })
    }
  }

  async function uploadImport(
    effect: Extract<OpenCodeImportEffect, { type: "import.run" }>,
    ctx: ServerCtx,
    bridge: NonNullable<typeof platform.opencodeImport>,
    run: { cancelled: boolean },
  ) {
    const api = ctx.sdk.api.experimental.session

    try {
      let imported: SessionInfo | undefined
      let offset: number | undefined = 0
      let done = 0

      while (offset !== undefined) {
        if (run.cancelled) return
        const page = await bridge.page({ token: effect.token, offset, limit: OPENCODE_IMPORT_PAGE_SIZE })
        if (run.cancelled) return

        const chunks = batches(page.messages, {
          maxMessages: OPENCODE_IMPORT_PAGE_SIZE,
          maxBytes: OPENCODE_IMPORT_MAX_BATCH_BYTES,
        })

        for (const chunk of chunks) {
          if (run.cancelled) return
          // SAFETY: desktop main encodes every message with the schema the server import endpoint accepts.
          // oxlint-disable-next-line anti-slop/require-safety-comment-for-type-assertion -- see SAFETY above
          const messages = chunk as Parameters<typeof api.import>[0]["messages"]

          if (!imported) {
            // SAFETY: desktop main builds the import info with the schema the server import endpoint accepts.
            // oxlint-disable-next-line anti-slop/require-safety-comment-for-type-assertion -- see SAFETY above
            const info = effect.info as Parameters<typeof api.import>[0]["info"]
            const created = await api.import({ info, messages, location: { directory: effect.target.directory } })

            if (run.cancelled) {
              await cleanupImportedSession(effect.target, created.id)

              return
            }

            imported = created
            dispatchImport({ type: "import.created", attempt: effect.attempt, session: created })
          } else {
            await api.importAppend({ sessionID: imported.id, messages })
          }

          if (run.cancelled) return
          done += chunk.length
          dispatchImport({ type: "import.progress", attempt: effect.attempt, done })
        }

        offset = page.next !== undefined && page.next > offset ? page.next : undefined
      }

      if (run.cancelled) return
      if (!imported) {
        // Like the TUI, a session with no messages still lands as an empty session instead of being dropped.
        // SAFETY: desktop main builds the import info with the schema the server import endpoint accepts.
        // oxlint-disable-next-line anti-slop/require-safety-comment-for-type-assertion -- see SAFETY above
        const info = effect.info as Parameters<typeof api.import>[0]["info"]
        const created = await api.import({ info, messages: [], location: { directory: effect.target.directory } })

        if (run.cancelled) {
          await cleanupImportedSession(effect.target, created.id)

          return
        }

        imported = created
        dispatchImport({ type: "import.created", attempt: effect.attempt, session: created })
      }

      dispatchImport({ type: "import.succeeded", attempt: effect.attempt, session: imported })
    } catch (cause) {
      if (run.cancelled) return
      dispatchImport({ type: "import.failed", attempt: effect.attempt, cause })
    } finally {
      importRuns.delete(effect.attempt)
    }
  }

  async function cleanupImportedSession(target: OpenCodeImportTarget, sessionID: string) {
    const ctx = global.serverCtx(ServerConnection.key(target.conn))

    if (ctx) await ctx.data.session.remove(sessionID).catch(() => undefined)
    await queryClient
      .invalidateQueries({ queryKey: ["home-sessions", target.conn], exact: true })
      .catch(() => undefined)
  }

  onCleanup(() => dispatchImport({ type: "disposed" }))

  return {
    state: importState,
    start: (target: OpenCodeImportTarget) => dispatchImport({ type: "import.requested", target }),
  }
}
