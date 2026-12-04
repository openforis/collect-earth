import type { MessageKey } from "./i18n";
import type { SaveState } from "./store";

/** Where a record is (GET /api/cloud/recordSync) */
export type RecordSync = "local" | "pending" | "sent" | "failed";

export type SaveIcon = "saving" | "edit" | "saved" | "waiting" | "sent" | "notSent" | "error";
export interface SaveView { key: MessageKey; icon: SaveIcon; color: "default" | "success" | "warning" | "error" }

/**
 * The save message of the form. Saved is "on this computer" until the cloud's sending says more: waiting, sent (the only
 * state that says "sent", and the only cloud-done icon), or not sent yet. `cloud` null: the project's mode is not known.
 */
export function saveView(state: SaveState, retrying: boolean, cloud: boolean | null, sync: RecordSync | null): SaveView {
  if (state === "saving") return { key: "entry.save.saving", icon: "saving", color: "default" };
  if (state === "error") return { key: retrying ? "entry.save.retrying" : "entry.save.error", icon: "error", color: "error" };
  if (state !== "saved") return { key: state === "unsaved" ? "entry.save.unsaved" : "entry.save.idle", icon: "edit", color: "default" };
  if (cloud && sync === "sent") return { key: "entry.save.sent", icon: "sent", color: "success" };
  if (cloud && sync === "failed") return { key: "entry.save.notSent", icon: "notSent", color: "warning" };
  if (cloud && sync !== null) return { key: "entry.save.waiting", icon: "waiting", color: "default" };
  return { key: "entry.save.saved", icon: "saved", color: "success" };
}
