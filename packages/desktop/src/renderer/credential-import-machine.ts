import type { OpenCodeCredentialList } from "../shared/ipc-rpc/credentials"
import type { OpenCodeSessionList } from "../shared/ipc-rpc/opencode"

/**
 * First-run offer to copy OpenCode sign-ins and sessions into NodeCode. The
 * source databases are owned by OpenCode, so the reader never writes them; this
 * flow only records the user's decision and, when accepted, copies data through
 * the server.
 */
export type CredentialDecision = "imported" | "declined" | "dismissed" | "already-connected" | "no-source"

export type CredentialImportResult = {
  readonly imported: number
  readonly skipped: number
  readonly errors: readonly string[]
  readonly integrations: readonly string[]
}

export type CredentialImportOffer = {
  readonly credentials: OpenCodeCredentialList
  readonly sessions: OpenCodeSessionList
  readonly credentialsAvailable: boolean
  readonly sessionsAvailable: boolean
}

export type CredentialImportState =
  | { readonly status: "waiting" }
  | { readonly status: "checking" }
  | { readonly status: "offer"; readonly offer: CredentialImportOffer }
  | { readonly status: "importing"; readonly offer: CredentialImportOffer }
  | { readonly status: "done"; readonly decision?: CredentialDecision }
  | { readonly status: "disposed" }

export type CredentialImportEvent =
  | { readonly type: "ready" }
  /** A prior decision means this install has already answered the offer. */
  | { readonly type: "skipped" }
  | {
      readonly type: "checked"
      readonly existing: number
      readonly credentials: OpenCodeCredentialList
      readonly sessions: OpenCodeSessionList
    }
  | { readonly type: "check.failed"; readonly error: unknown }
  | { readonly type: "accepted" }
  | { readonly type: "imported"; readonly result: CredentialImportResult }
  | { readonly type: "import.failed"; readonly error: unknown }
  | { readonly type: "declined" }
  | { readonly type: "dismissed" }
  /** Another dialog owns the screen; leave no decision so the offer returns on the next start. */
  | { readonly type: "postponed" }
  | { readonly type: "disposed" }

export type CredentialImportEffect =
  | { readonly type: "check" }
  | { readonly type: "open-offer"; readonly offer: CredentialImportOffer }
  | { readonly type: "import"; readonly offer: CredentialImportOffer }
  | { readonly type: "close-offer" }
  | { readonly type: "open-manual" }
  | { readonly type: "open-sessions" }
  | { readonly type: "record"; readonly decision: CredentialDecision }
  | { readonly type: "check-error"; readonly error: unknown }
  | { readonly type: "import-result"; readonly result: CredentialImportResult }
  | { readonly type: "import-error"; readonly error: unknown }
  | { readonly type: "refresh" }

export type CredentialImportTransition = {
  readonly state: CredentialImportState
  readonly effects: readonly CredentialImportEffect[]
}

const DONE: CredentialImportState = Object.freeze({ status: "done" })

const DISPOSED: CredentialImportState = Object.freeze({ status: "disposed" })

const unchanged = (state: CredentialImportState): CredentialImportTransition => ({ state, effects: [] })

export function transitionCredentialImport(
  state: CredentialImportState,
  event: CredentialImportEvent,
): CredentialImportTransition {
  if (state.status === "disposed") return unchanged(state)

  if (event.type === "disposed") return { state: DISPOSED, effects: [] }

  switch (event.type) {
    case "ready":
      if (state.status !== "waiting") return unchanged(state)

      return { state: { status: "checking" }, effects: [{ type: "check" }] }

    case "skipped":
      if (state.status !== "waiting") return unchanged(state)

      return { state: DONE, effects: [] }

    case "checked": {
      if (state.status !== "checking") return unchanged(state)

      const credentialsAvailable = event.existing === 0 && event.credentials.credentials.length > 0
      const sessionsAvailable = event.sessions.sessions.length > 0

      if (!credentialsAvailable && !sessionsAvailable) {
        return done(event.existing > 0 ? "already-connected" : "no-source")
      }

      const offer: CredentialImportOffer = {
        credentials: event.credentials,
        sessions: event.sessions,
        credentialsAvailable,
        sessionsAvailable,
      }

      return {
        state: { status: "offer", offer },
        effects: [{ type: "open-offer", offer }],
      }
    }

    case "check.failed":
      if (state.status !== "checking") return unchanged(state)

      // Leave no decision recorded so the offer returns on the next start.
      return { state: DONE, effects: [{ type: "check-error", error: event.error }] }

    case "accepted":
      if (state.status !== "offer") return unchanged(state)

      if (state.offer.credentialsAvailable) {
        return {
          state: { status: "importing", offer: state.offer },
          effects: [{ type: "import", offer: state.offer }],
        }
      }

      return {
        state: { status: "done", decision: "imported" },
        effects: [
          { type: "close-offer" },
          { type: "record", decision: "imported" },
          ...(state.offer.sessionsAvailable ? [{ type: "open-sessions" as const }] : []),
        ],
      }

    case "imported":
      if (state.status !== "importing") return unchanged(state)

      return {
        state: { status: "done", decision: "imported" },
        effects: [
          { type: "close-offer" },
          { type: "record", decision: "imported" },
          { type: "import-result", result: event.result },
          { type: "refresh" },
          ...(state.offer.sessionsAvailable ? [{ type: "open-sessions" as const }] : []),
        ],
      }

    case "import.failed":
      if (state.status !== "importing") return unchanged(state)

      return {
        state: { status: "offer", offer: state.offer },
        effects: [{ type: "import-error", error: event.error }],
      }

    case "declined":
      if (state.status !== "offer") return unchanged(state)

      return {
        state: { status: "done", decision: "declined" },
        effects: [
          { type: "close-offer" },
          ...(state.offer.credentialsAvailable ? [{ type: "open-manual" as const }] : []),
          { type: "record", decision: "declined" },
        ],
      }

    case "dismissed":
      if (state.status !== "offer") return unchanged(state)

      return { state: { status: "done", decision: "dismissed" }, effects: [{ type: "record", decision: "dismissed" }] }

    case "postponed":
      if (state.status !== "offer") return unchanged(state)

      return { state: DONE, effects: [] }
  }
}

function done(decision: CredentialDecision): CredentialImportTransition {
  return {
    state: { status: "done", decision },
    effects: [{ type: "record", decision }],
  }
}
