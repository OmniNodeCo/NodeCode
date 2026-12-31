import { Button } from "@opencode/ui/button"
import { Dialog, DialogBody, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Loader } from "@opencode/ui/loader"
import { createMemo, For, Show } from "solid-js"
import { useLanguage } from "@opencode/app/desktop"
import type { CredentialImportOffer } from "./credential-import-machine"

/**
 * First-run offer to copy the sign-ins and sessions an installed OpenCode
 * already saved. The source databases stay read-only; importing copies data
 * into NodeCode and leaves any account NodeCode already selected in place.
 */
export function CredentialImportDialog(props: {
  readonly offer: CredentialImportOffer
  readonly busy: boolean
  readonly onImport: () => void
  readonly onManual: () => void
}) {
  const language = useLanguage()
  const credentials = createMemo(() => props.offer.credentials)
  const sessions = createMemo(() => props.offer.sessions)
  const integrations = createMemo(() => [...new Set(credentials().credentials.map((credential) => credential.integrationID))])

  const errors = createMemo(() => [
    ...(props.offer.credentialsAvailable ? credentials().errors : []),
    ...(props.offer.sessionsAvailable ? sessions().errors : []),
  ])

  return (
    <Dialog preventBackdropDismiss={props.busy} fit>
      <DialogHeader hideClose={props.busy}>
        <DialogTitleGroup
          title={language.t(
            props.offer.sessionsAvailable ? "larpcode.opencodeImport.title" : "larpcode.credentialImport.title",
          )}
          description={language.t(
            props.offer.sessionsAvailable
              ? props.offer.credentialsAvailable
                ? "larpcode.opencodeImport.description"
                : "larpcode.opencodeImport.sessionsDescription"
              : "larpcode.credentialImport.description",
          )}
        />
      </DialogHeader>
      <DialogBody class="gap-3 px-4 pb-1">
        <Show when={props.offer.credentialsAvailable}>
          <div class="flex flex-col gap-1">
            <span class="text-[13px] leading-5 font-[530] text-v2-text-text-base">
              {language.plural("larpcode.credentialImport.summary", credentials().credentials.length)}
            </span>
            <span class="text-[13px] leading-5 text-v2-text-text-muted">
              {language.plural("larpcode.credentialImport.profiles", credentials().databases.length)}
            </span>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <For each={integrations()}>
              {(integration) => (
                <span class="rounded-md border border-v2-border-border-muted bg-v2-background-bg-layer-02 px-2 py-0.5 text-[11px] leading-4 text-v2-text-text-muted">
                  {integration}
                </span>
              )}
            </For>
          </div>
        </Show>
        <Show when={props.offer.sessionsAvailable}>
          <div class="flex flex-col gap-1">
            <span class="text-[13px] leading-5 font-[530] text-v2-text-text-base">
              {language.plural("larpcode.opencodeImport.sessions", sessions().sessions.length)}
            </span>
            <Show when={sessions().legacySessions > 0}>
              <span class="text-[13px] leading-5 text-v2-text-text-muted">
                {language.plural("home.sessions.import.legacyNotice", sessions().legacySessions)}
              </span>
            </Show>
          </div>
        </Show>
        <Show when={errors().length > 0}>
          <div class="rounded-md border border-v2-border-border-muted bg-v2-background-bg-layer-02 px-3 py-2 text-[12px] leading-4 text-v2-text-text-muted">
            {language.plural("larpcode.credentialImport.skippedSources", errors().length, {
              error: errors()[0] ?? "",
            })}
          </div>
        </Show>
        <Show when={props.busy}>
          <div class="flex items-center gap-2 text-[13px] leading-5 text-v2-text-text-muted">
            <Loader />
            <span>{language.t("larpcode.credentialImport.importing")}</span>
          </div>
        </Show>
      </DialogBody>
      <DialogFooter>
        <div class="flex w-full items-end justify-center gap-3">
          <Button
            variant="neutral"
            disabled={props.busy}
            title={
              props.offer.credentialsAvailable
                ? language.t("larpcode.credentialImport.manualDescription")
                : undefined
            }
            onClick={props.onManual}
          >
            {language.t(
              props.offer.credentialsAvailable ? "larpcode.credentialImport.manual" : "larpcode.opencodeImport.notNow",
            )}
          </Button>
          <div class="flex flex-col items-center gap-1">
            <Show when={props.offer.credentialsAvailable}>
              <span class="text-[11px] leading-4 font-[530] text-v2-state-fg-success">
                {language.t("larpcode.credentialImport.recommended")}
              </span>
            </Show>
            <Button
              variant="contrast"
              disabled={props.busy || (!props.offer.credentialsAvailable && !props.offer.sessionsAvailable)}
              onClick={props.onImport}
            >
              {language.t("larpcode.credentialImport.import")}
            </Button>
          </div>
        </div>
      </DialogFooter>
    </Dialog>
  )
}
