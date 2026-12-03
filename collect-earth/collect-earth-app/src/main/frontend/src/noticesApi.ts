import { ApiError, apiGet, apiPost } from "./apiClient";
import type { Notice } from "./notices";

export const readNotices = (signal?: AbortSignal) => apiGet<{ notices: Notice[] }>("notices", signal).then((r) => r.notices);

/**
 * Answers a notice; one answered already (by another page: 404) is gone, which is no error for this page. Any other
 * failure rejects: the notice was not answered.
 */
export const answerNotice = (id: string, option: string) => apiPost<void>("notices/" + encodeURIComponent(id) + "/answer", { option })
  .catch((e) => { if (!(e instanceof ApiError && e.status === 404)) throw e; });
