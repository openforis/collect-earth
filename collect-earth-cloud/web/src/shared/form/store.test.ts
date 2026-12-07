import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FieldInfo, FormModel } from "./model";
import { CLICK_DELAY, type FormServer, FormStore, MAX_AUTO_RETRIES, MAX_RETRY_DELAY, TYPING_DELAY, previousOf, retryDelay } from "./store";

// The store in node: the form's page and Collect Earth's answers stood in for, the saves held (fake timers)

/** Collect Earth's server, as its form page hands it in (collect-earth-app's src/form/main.tsx) */
const server: FormServer = {
  fetch: (path, init) => fetch(window.location.origin + "/earth/" + path, init),
  sendBeacon: (path, body) => navigator.sendBeacon(window.location.origin + "/earth/" + path, body),
};

const model: FormModel = {
  survey: "s", language: "en", keys: [], csvFields: [], unsupported: [],
  tabs: [{ id: "a", label: "A", items: [
    { kind: "field", name: "collect_code_lu", type: "code", label: "Land use",
      code: { layout: "buttons", items: [{ id: 1, code: "F", label: "Forest" }, { id: 2, code: "C", label: "Cropland" }] } },
    { kind: "field", name: "collect_boolean_trees", type: "boolean", label: "Trees" },
  ] }],
};

/** What the plots map is told by the form */
let posted: Record<string, unknown>[];
/** Collect Earth's answer to a save (save-data-expanded), and to an entity added */
let saved: Record<string, FieldInfo>;
/** Whether Collect Earth takes a submit (the plot valid) */
let accepted: boolean;
/** Collect Earth's answer to the training feedback of a plot submitted, and the plots it was asked about */
let trainingAnswer: Record<string, unknown>;
let trainingAsked: string[];

/** opened: Collect Earth's answer to opening the plot, null when it has no record of it */
function serve(opened: { activelySaved: boolean; infos: Record<string, FieldInfo> } | null) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    // Collect Earth's JSON API, which answers its pages only (the X-Collect-Earth header, ApiHeaderFilter)
    if (url.startsWith("http://localhost:8028/earth/api/cloud/training-feedback")) {
      if ((init?.headers as Record<string, string> | undefined)?.["X-Collect-Earth"] !== "1") return { ok: false, status: 403, json: async () => ({}) };
      trainingAsked.push(new URL(url).searchParams.get("plot") ?? "");
      return { ok: true, json: async () => trainingAnswer };
    }
    const path = url.replace("http://localhost:8028/earth/", "");
    const json = path === "surveyForm" ? model
      : path.startsWith("surveyForm/plot") ? { values: {} }
        : path.startsWith("placemark-info-expanded")
          ? opened ? { success: true, activelySaved: opened.activelySaved, inputFieldInfoByParameterName: opened.infos } : { success: false }
          : { success: true, activelySaved: accepted, inputFieldInfoByParameterName: saved };
    return { ok: true, json: async () => json };
  }));
}

beforeEach(() => {
  vi.useFakeTimers();
  posted = [];
  saved = {};
  accepted = false;
  trainingAnswer = { status: "none" };
  trainingAsked = [];
  const page: Record<string, unknown> = { location: { origin: "http://localhost:8028" } };
  page.parent = { postMessage: (m: Record<string, unknown>) => posted.push(m) };
  vi.stubGlobal("window", page);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const answered = { collect_code_lu: { value: "F" }, collect_boolean_trees: { value: "true" } };

async function opened(activelySaved: boolean, infos: Record<string, FieldInfo>, training = false): Promise<FormStore> {
  serve({ activelySaved, infos });
  const store = new FormStore(server, "p1", training);
  await store.load();
  return store;
}

const dirty = () => posted.filter((m) => m.type === "ce:dirty");

describe("a submitted plot", () => {
  it("stays submitted when an answer is given again as it was (a number key on the answer chosen)", async () => {
    const store = await opened(true, answered);
    expect(store.getState().submitted).toBe(true);
    store.setValue("collect_boolean_trees", "true");
    expect(store.getState().submitted).toBe(true);
    expect(store.getState().unsubmitted).toBe(false);
    expect(dirty()).toEqual([]);
  });
  it("is taken back by a change, and the plots map is told it was submitted", async () => {
    const store = await opened(true, answered);
    store.setValue("collect_boolean_trees", "false");
    expect(store.getState()).toMatchObject({ submitted: false, unsubmitted: true });
    expect(dirty()).toEqual([{ type: "ce:dirty", plotId: "p1", unsubmitted: true }]);
  });
  it("is taken back by an entity added, and the plots map is told so too", async () => {
    const store = await opened(true, answered);
    await store.addEntity("tree");
    expect(store.getState()).toMatchObject({ submitted: false, unsubmitted: true });
    expect(dirty()).toEqual([{ type: "ce:dirty", plotId: "p1", unsubmitted: true }]);
  });
});

describe("a code list of three levels", () => {
  it("a new land use clears the subdivision and the subdivision's subdivision", async () => {
    const items = model.tabs[0].items;
    items.push(
      { kind: "field", name: "collect_code_sub", type: "code", label: "Sub", code: { layout: "buttons", parent: "collect_code_lu",
        items: [{ id: 11, code: "dec", label: "Deciduous", parentId: 1 }] } },
      { kind: "field", name: "collect_code_subsub", type: "code", label: "Subsub", code: { layout: "buttons", parent: "collect_code_sub",
        items: [{ id: 111, code: "oak", label: "Oak", parentId: 11 }] } },
    );
    try {
      const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: {},
        collect_code_sub: { value: "dec" }, collect_code_subsub: { value: "oak" } });
      store.setValue("collect_code_lu", "C");
      expect(store.value("collect_code_sub")).toBe("");
      expect(store.value("collect_code_subsub")).toBe("");
    } finally {
      items.splice(2);
    }
  });
});

describe("a plot not submitted", () => {
  it("tells the plots map of a change, never as one that took a submission back", async () => {
    const store = await opened(false, { collect_code_lu: {}, collect_boolean_trees: {} });
    store.setValue("collect_code_lu", "C");
    expect(store.getState().unsubmitted).toBe(false);
    expect(dirty()).toEqual([{ type: "ce:dirty", plotId: "p1", unsubmitted: false }]);
  });
  it("submitted with a question left unanswered: the check of a new Submit is no change after a submission", async () => {
    const left = { collect_code_lu: { value: "F" }, collect_boolean_trees: { inError: true } };
    const store = await opened(true, left);
    expect(store.getState().incomplete).toBe(true);
    saved = left;
    expect(await store.submit()).toBe(false);
    expect(store.getState().unsubmitted).toBe(false);
    expect(dirty()).toEqual([{ type: "ce:dirty", plotId: "p1", unsubmitted: false }]);
  });
});

describe("a value typed (a text, a number, a date)", () => {
  // a date box gives a date for each digit of its year (0002, 0020, 0202, 2026): only the last one is saved
  it("is saved once, after the typing pause, or at once when the box is left", async () => {
    const store = await opened(false, { collect_code_lu: {}, collect_boolean_trees: {} });
    const saves = () => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("save-data-expanded")).length;
    for (const year of ["0002", "0020", "0202", "2026"]) store.setValue("collect_code_lu", year, TYPING_DELAY);
    await vi.advanceTimersByTimeAsync(TYPING_DELAY - 1);
    expect(saves()).toBe(0);
    // left: the same value again, at once
    store.setValue("collect_code_lu", "2026", 0);
    await vi.advanceTimersByTimeAsync(0);
    expect(saves()).toBe(1);
    await vi.advanceTimersByTimeAsync(TYPING_DELAY);
    expect(saves()).toBe(1);
  });
});

describe("required questions", () => {
  it("are those the server reports in error while empty, still marked once answered", async () => {
    const store = await opened(false, { collect_code_lu: { inError: true }, collect_boolean_trees: {} });
    expect(store.isRequired("collect_code_lu")).toBe(true);
    expect(store.isRequired("collect_boolean_trees")).toBe(false);
    store.setValue("collect_code_lu", "F");
    expect(store.isRequired("collect_code_lu")).toBe(true);
  });
});

describe("a plot with no record", () => {
  it("opens with nothing saved and nothing changed: the plots map is not told it is started", async () => {
    serve(null);
    saved = { collect_code_lu: {}, collect_boolean_trees: {} };
    const store = new FormStore(server, "p1");
    await store.load();
    expect(store.getState()).toMatchObject({ phase: "ready", saveState: "idle" });
    expect(store.getState().infos).toHaveProperty("collect_code_lu");
    expect(dirty()).toEqual([]);
  });
});

describe("a save that failed", () => {
  /** What Collect Earth does with each save, in turn: the last one again once they are used up */
  let saves: ("down" | "error" | "ok")[];
  let saveRequests: number;

  function serveSaves(...answers: ("down" | "error" | "ok")[]) {
    saves = answers;
    saveRequests = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = url.replace("http://localhost:8028/earth/", "");
      if (path === "surveyForm") return { ok: true, json: async () => model };
      if (path.startsWith("surveyForm/plot")) return { ok: true, json: async () => ({ values: {} }) };
      if (path.startsWith("placemark-info-expanded")) {
        return { ok: true, json: async () => ({ success: true, activelySaved: false, inputFieldInfoByParameterName: { collect_code_lu: {}, collect_boolean_trees: {} } }) };
      }
      const answer = saves[Math.min(saveRequests++, saves.length - 1)];
      if (answer === "down") throw new TypeError("Failed to fetch");
      if (answer === "error") return { ok: false, status: 500, json: async () => ({ success: false, message: "The database is locked" }) };
      return { ok: true, json: async () => ({ success: true, activelySaved: false, inputFieldInfoByParameterName: { collect_code_lu: { value: "F" } } }) };
    }));
  }

  async function answered(): Promise<FormStore> {
    const store = new FormStore(server, "p1");
    await store.load();
    store.setValue("collect_code_lu", "F");
    await vi.advanceTimersByTimeAsync(CLICK_DELAY);
    return store;
  }

  it("waits longer before each retry: 1, 2, 4, 8, 16 s, then 30 s at most", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(retryDelay)).toEqual([1000, 2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  });

  it("is tried again by itself, later each time, until it is saved", async () => {
    serveSaves("down", "down", "down", "ok");
    const store = await answered();
    expect(saveRequests).toBe(1);
    expect(store.getState()).toMatchObject({ saveState: "error", serverDown: true, saveError: null, retrying: true });
    await vi.advanceTimersByTimeAsync(999);
    expect(saveRequests).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(saveRequests).toBe(2);
    // then 2 s
    await vi.advanceTimersByTimeAsync(1999);
    expect(saveRequests).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(saveRequests).toBe(3);
    // then 4 s, and saved
    await vi.advanceTimersByTimeAsync(4000);
    expect(saveRequests).toBe(4);
    expect(store.getState()).toMatchObject({ saveState: "saved", serverDown: false, saveError: null, retrying: false });
    // nothing more is sent
    await vi.advanceTimersByTimeAsync(60000);
    expect(saveRequests).toBe(4);
  });

  it("an error of Collect Earth says its reason, and is tried again too", async () => {
    serveSaves("error", "ok");
    const store = await answered();
    expect(store.getState()).toMatchObject({ saveState: "error", serverDown: false, saveError: "The database is locked", retrying: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(saveRequests).toBe(2);
    expect(store.getState()).toMatchObject({ saveState: "saved", saveError: null });
  });

  it("is tried again at once when the network is back or the window has the focus, never twice at a time", async () => {
    serveSaves("down", "ok");
    const store = await answered();
    expect(saveRequests).toBe(1);
    // "online" and "focus" together: one save
    const online = store.retryOnEvent();
    const focus = store.retryOnEvent();
    await online;
    await focus;
    expect(saveRequests).toBe(2);
    expect(store.getState().saveState).toBe("saved");
    // the retry that was waiting is dropped
    await vi.advanceTimersByTimeAsync(30000);
    expect(saveRequests).toBe(2);
  });

  it("with nothing failed, the window's focus sends nothing", async () => {
    serveSaves("ok");
    const store = await answered();
    expect(saveRequests).toBe(1);
    await store.retryOnEvent();
    expect(saveRequests).toBe(1);
  });

  it("is tried again on the focus once per wait between retries at most", async () => {
    serveSaves("down");
    const store = await answered();
    expect(saveRequests).toBe(1);
    await store.retryOnEvent();
    expect(saveRequests).toBe(2);
    // focus again and again: nothing more until the wait after 2 failures (2 s) has passed
    await vi.advanceTimersByTimeAsync(500);
    await store.retryOnEvent();
    await store.retryOnEvent();
    expect(saveRequests).toBe(2);
    await vi.advanceTimersByTimeAsync(1500);
    expect(saveRequests).toBe(3); // the retry that was waiting
    await store.retryOnEvent();
    expect(saveRequests).toBe(3);
    await vi.advanceTimersByTimeAsync(4000);
    expect(saveRequests).toBe(4); // the retry at 4 s
    // 8 s, the wait after 4 failures, since the focus that sent one: it sends one again
    await vi.advanceTimersByTimeAsync(2000);
    await store.retryOnEvent();
    expect(saveRequests).toBe(5);
  });

  it("stops trying by itself after 10 failures in a row, and Retry still tries", async () => {
    serveSaves("down");
    const store = await answered();
    await vi.advanceTimersByTimeAsync(10 * MAX_RETRY_DELAY);
    expect(saveRequests).toBe(MAX_AUTO_RETRIES);
    expect(store.getState()).toMatchObject({ saveState: "error", retrying: false });
    await vi.advanceTimersByTimeAsync(10 * MAX_RETRY_DELAY);
    await store.retryOnEvent();
    expect(saveRequests).toBe(MAX_AUTO_RETRIES);
    serveSaves("ok");
    store.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(saveRequests).toBe(1);
    expect(store.getState().saveState).toBe("saved");
  });

  it("an error of Collect Earth with no reason is shown in the form's own words", async () => {
    serveSaves("error");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = url.replace("http://localhost:8028/earth/", "");
      if (path === "surveyForm") return { ok: true, json: async () => model };
      if (path.startsWith("surveyForm/plot")) return { ok: true, json: async () => ({ values: {} }) };
      if (path.startsWith("placemark-info-expanded")) {
        return { ok: true, json: async () => ({ success: true, activelySaved: false, inputFieldInfoByParameterName: {} }) };
      }
      return { ok: false, status: 500, json: async () => ({ success: false, message: "" }) };
    }));
    const store = await answered();
    expect(store.getState()).toMatchObject({ saveState: "error", serverDown: false, saveError: "" });
  });

  it("a row that could not be added says why, as an error of Collect Earth, not as Collect Earth not answering", async () => {
    serveSaves("error");
    const store = new FormStore(server, "p1");
    await store.load();
    await store.addEntity("tree");
    expect(store.getState()).toMatchObject({ serverDown: false,
      entityFailure: { entity: "tree", action: "add", message: "The database is locked" } });
  });

  it("a row added at the second try says saved again, so the keys move on to the next question", async () => {
    serveSaves("error", "ok");
    const store = new FormStore(server, "p1");
    await store.load();
    await store.addEntity("tree");
    expect(store.getState().saveState).toBe("error");
    await store.addEntity("tree");
    expect(store.getState()).toMatchObject({ saveState: "saved", entityFailure: null });
    await store.whenSaved();
  });

  it("a row added while an answer's save has failed keeps that error, and the answer is still retried and saved", async () => {
    serveSaves("down", "down", "ok");
    const store = await answered();
    // the add sends the answer first (it fails again), then the row (added)
    await store.addEntity("tree");
    expect(saveRequests).toBe(3);
    expect(store.getState().saveState).toBe("error");
    await vi.advanceTimersByTimeAsync(MAX_RETRY_DELAY);
    expect(saveRequests).toBe(4);
    expect(store.getState().saveState).toBe("saved");
  });

  it("Retry tries it again at once, and the backoff starts over once saved", async () => {
    serveSaves("down", "down", "ok", "down");
    const store = await answered();
    store.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(saveRequests).toBe(2);
    // the second failure waits 2 s
    await vi.advanceTimersByTimeAsync(1999);
    expect(saveRequests).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(saveRequests).toBe(3);
    expect(store.getState().saveState).toBe("saved");
    // a new failure after a save waits 1 s again
    store.setValue("collect_code_lu", "C");
    await vi.advanceTimersByTimeAsync(CLICK_DELAY);
    expect(saveRequests).toBe(4);
    await vi.advanceTimersByTimeAsync(1000);
    expect(saveRequests).toBe(5);
  });
});

describe("same as previous plot", () => {
  it("asks the plots map for the answers of the plot submitted before in its survey, as the plot opens", async () => {
    await opened(false, { collect_code_lu: {}, collect_boolean_trees: {} });
    expect(posted.filter((m) => m.type === "ce:ready")).toEqual([{ type: "ce:ready", plotId: "p1", survey: "s" }]);
  });
  it("tells the plots map the answers of a plot submitted, for the next one", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: {} });
    saved = { collect_code_lu: { value: "F" }, collect_boolean_trees: {} };
    accepted = true;
    expect(await store.submit()).toBe(true);
    expect(posted.filter((m) => m.type === "ce:saved"))
      .toEqual([{ type: "ce:saved", plotId: "p1", survey: "s", answers: { collect_code_lu: "F" } }]);
  });
  it("takes the answers the plots map sends back, from the plots map only, and never those of its own plot", async () => {
    const store = await opened(false, { collect_code_lu: {}, collect_boolean_trees: {} });
    const parent = (window as unknown as { parent: unknown }).parent;
    const origin = "http://localhost:8028";
    const data = { type: "ce:previous", plotId: "p0", survey: "s", answers: { collect_code_lu: "C" } };
    store.receive({ origin, source: {}, data });
    store.receive({ origin: "https://evil.example", source: parent, data });
    store.receive({ origin, source: parent, data: { ...data, survey: "other" } });
    expect(store.getState().previous).toBeNull();
    store.receive({ origin, source: parent, data });
    expect(store.getState().previous).toEqual({ plotId: "p0", answers: { collect_code_lu: "C" } });
  });
  it("reads the message of the plots map, nothing else", () => {
    const of = (data: unknown) => previousOf(data, "p1", "s");
    expect(of({ type: "ce:previous", plotId: "p1", survey: "s", answers: { a: "1" } })).toBeNull();
    expect(of({ type: "ce:previous", plotId: "p0", survey: "s", answers: {} })).toBeNull();
    expect(of({ type: "ce:previous", plotId: "p0", survey: "s", answers: { a: 1, b: "2" } })).toEqual({ plotId: "p0", answers: { b: "2" } });
    expect(of({ type: "ce:previous", plotId: "p0", survey: "t", answers: { a: "1" } })).toBeNull();
    expect(previousOf({ type: "ce:previous", plotId: "p0", survey: "s", answers: { a: "1" } }, "p1", null)).toBeNull();
    expect(of({ type: "ce:key", plotId: "p0" })).toBeNull();
    expect(of(null)).toBeNull();
  });
});

describe("a submit on its way", () => {
  /** The requests to Collect Earth that save, held until answered: where each went, and what it carried */
  let held: { path: string; values: (name: string) => string | null; answer: (r: { success: boolean; activelySaved?: boolean }) => void }[];
  let beacons: string[];

  async function openedHeld(activelySaved: boolean): Promise<FormStore> {
    held = [];
    beacons = [];
    vi.stubGlobal("navigator", { sendBeacon: (_: string, body: URLSearchParams) => { beacons.push(body.toString()); return true; } });
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
      const path = url.replace("http://localhost:8028/earth/", "");
      const now = (json: unknown) => Promise.resolve({ ok: true, json: async () => json });
      if (path === "surveyForm") return now(model);
      if (path.startsWith("surveyForm/plot")) return now({ values: {} });
      if (path.startsWith("placemark-info-expanded")) return now({ success: true, activelySaved, inputFieldInfoByParameterName: answered });
      const body = new URLSearchParams(String(init?.body));
      return new Promise((resolve) => held.push({ path, values: (name) => body.get(`values[${name}]`),
        answer: (r) => resolve({ ok: r.success, status: r.success ? 200 : 500,
          json: async () => ({ ...r, message: r.success ? undefined : "locked", inputFieldInfoByParameterName: answered }) }) }));
    }));
    const store = new FormStore(server, "p1");
    await store.load();
    return store;
  }
  const settle = () => vi.advanceTimersByTimeAsync(0);
  const submitted = (h: (typeof held)[number]) => h.values("collect_boolean_actively_saved");

  it("an answer given meanwhile, saved after it: the plot is shown not submitted, the plots map too", async () => {
    const store = await openedHeld(false);
    const submitting = store.submit();
    await settle();
    held[0].answer({ success: true, activelySaved: false });
    await settle();
    expect(submitted(held[1])).toBe("true");
    store.setValue("collect_boolean_trees", "false");
    await vi.advanceTimersByTimeAsync(CLICK_DELAY);
    held[1].answer({ success: true, activelySaved: true });
    expect(await submitting).toBe(false);
    expect(store.getState()).toMatchObject({ submitted: false, unsubmitted: true });
    expect(posted.filter((m) => m.type === "ce:saved")).toEqual([]);
    expect(dirty().at(-1)).toEqual({ type: "ce:dirty", plotId: "p1", unsubmitted: true });
    await settle();
    expect([submitted(held[2]), held[2].values("collect_boolean_trees")]).toEqual(["false", "false"]);
  });

  it("a plot submitted before is shown not submitted once the check took it back, also when the submit then fails", async () => {
    const store = await openedHeld(true);
    const submitting = store.submit();
    await settle();
    held[0].answer({ success: true, activelySaved: false });
    await settle();
    held[1].answer({ success: false });
    expect(await submitting).toBe(false);
    expect(store.getState().submitted).toBe(false);
    expect(dirty()).toEqual([{ type: "ce:dirty", plotId: "p1", unsubmitted: true }]);
  });

  it("the page left during the check sends what the check carried; during the submit, nothing", async () => {
    const store = await openedHeld(false);
    store.setValue("collect_code_lu", "C");
    const submitting = store.submit();
    await settle();
    store.saveOnLeave();
    expect(beacons.map((b) => new URLSearchParams(b).get("values[collect_code_lu]"))).toEqual(["C"]);
    held[0].answer({ success: true, activelySaved: false });
    await settle();
    store.saveOnLeave();
    expect(beacons).toHaveLength(1);
    held[1].answer({ success: true, activelySaved: true });
    await submitting;
  });

  it("an answer given while a row is added is saved once the row's answer is in", async () => {
    const store = await openedHeld(false);
    const adding = store.addEntity("tree");
    await settle();
    expect(held.map((h) => h.path)).toEqual(["create-entity"]);
    store.setValue("collect_code_lu", "C");
    await vi.advanceTimersByTimeAsync(CLICK_DELAY);
    expect(held).toHaveLength(1);
    held[0].answer({ success: true });
    await adding;
    await settle();
    expect(held.map((h) => h.path)).toEqual(["create-entity", "save-data-expanded"]);
  });
});

describe("a number box holding no number", () => {
  it("refuses Submit, listing it, without a request", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: { value: "true" } });
    const requests = (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    store.setDraftProblem("collect_boolean_trees", "entry.invalidInteger");
    expect(await store.submit()).toBe(false);
    expect(store.getState().submitErrors?.map((e) => [e.field.name, e.problem])).toEqual([["collect_boolean_trees", "entry.invalidInteger"]]);
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(requests);
    store.setDraftProblem("collect_boolean_trees", null);
    expect(store.getState().drafts).toEqual({});
  });
  it("keeps what it holds while another step takes the box away, until it holds a number again", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: { value: "10" } });
    store.setDraftProblem("collect_boolean_trees", "entry.invalidInteger", "10x");
    store.setDraftProblem("collect_boolean_trees", "entry.invalidInteger", "10xy");
    expect(store.draftTexts).toEqual({ collect_boolean_trees: "10xy" });
    expect(await store.submit()).toBe(false);
    store.setDraftProblem("collect_boolean_trees", null, "10");
    expect(store.draftTexts).toEqual({});
  });
  it("does not send the start of it typed before, which was a number", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: { value: "" } });
    store.setValue("collect_boolean_trees", "1", 1500);
    expect(store.getState().saveState).toBe("unsaved");
    store.setDraftProblem("collect_boolean_trees", "entry.invalidInteger");
    expect(store.value("collect_boolean_trees")).toBe("");
    expect(store.getState().saveState).toBe("idle");
    const requests = (fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    await vi.advanceTimersByTimeAsync(2000);
    expect((fetch as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(requests);
  });
});

describe("the training feedback of a plot submitted", () => {
  it("reads the server's answer, nothing for none or an odd one", async () => {
    const { toTrainingFeedback } = await import("./store");
    expect(toTrainingFeedback({ status: "none" })).toBeNull();
    expect(toTrainingFeedback(null)).toBeNull();
    expect(toTrainingFeedback({ status: "pending", set: "Week 1", attempt: 2 })).toEqual({ status: "pending", set: "Week 1", attempt: 2, plot: undefined });
    const scored = toTrainingFeedback({
      status: "scored",
      set: "Week 1",
      plot: { plot: "9001", right: false, answers: { compared: 2, agreeing: 1 }, note: "  ", questions: [{ key: "lu", label: "Land use", golden: "Forest (F)", given: "Grassland (G)", right: false }] },
    });
    expect(scored?.plot?.questions[0]).toEqual({ key: "lu", label: "Land use", golden: "Forest (F)", given: "Grassland (G)", right: false });
    expect(scored?.plot?.note).toBeNull();
  });
});

describe("a learning plot submitted", () => {
  it("asks Collect Earth how the answers compare with the golden ones, and forgets it once the plot changes", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: {} }, true);
    saved = { collect_code_lu: { value: "F" }, collect_boolean_trees: {} };
    accepted = true;
    trainingAnswer = { status: "scored", set: "Week 1", attempt: 1, plot: { plot: "p1", right: true, answers: { compared: 1, agreeing: 1 }, note: null, questions: [{ key: "collect_code_lu", label: "Land use", golden: "F", given: "F", right: true }] } };
    expect(await store.submit()).toBe(true);
    await vi.waitFor(() => expect(store.getState().training?.status).toBe("scored"));
    expect(trainingAsked).toEqual(["p1"]);
    expect(store.getState().training?.plot?.questions[0].right).toBe(true);
    store.setValue("collect_code_lu", "C");
    expect(store.getState().training).toBeNull();
  });
  it("shows nothing for a training plot the server does not know", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: {} }, true);
    saved = { collect_code_lu: { value: "F" }, collect_boolean_trees: {} };
    accepted = true;
    expect(await store.submit()).toBe(true);
    await vi.waitFor(() => expect(store.getState().trainingLoading).toBe(false));
    expect(store.getState().training).toBeNull();
  });
  it("does not ask for feedback when the plot file is no training set (the cloud is not polled for nothing)", async () => {
    const store = await opened(false, { collect_code_lu: { value: "F" }, collect_boolean_trees: {} });
    saved = { collect_code_lu: { value: "F" }, collect_boolean_trees: {} };
    accepted = true;
    expect(await store.submit()).toBe(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(trainingAsked).toEqual([]);
    expect(store.getState().trainingLoading).toBe(false);
  });
});

describe("the time spent on a plot", () => {
  /** A page whose use the test plays: its listeners, its visibility */
  function page(visible = true) {
    const listeners = new Map<string, () => void>();
    const win = {
      addEventListener: (type: string, f: () => void) => listeners.set(type, f),
      removeEventListener: (type: string) => listeners.delete(type),
      setInterval: (f: () => void, ms: number) => setInterval(f, ms),
      clearInterval: (id: number) => clearInterval(id),
      document: { visibilityState: visible ? "visible" : "hidden" },
    };
    return { win: win as unknown as Window, use: (type = "pointermove") => listeners.get(type)?.(), listeners };
  }
  const pings = () => (fetch as unknown as { mock: { calls: [string, RequestInit?][] } }).mock.calls
    .filter(([url]) => url.includes("plot-activity"));

  it("says the interpreter is still on the plot once a minute while they use the form", async () => {
    const store = await opened(false, answered);
    const p = page();
    const stop = store.watchActivity(p.win, () => Date.now());
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings()).toHaveLength(1);
    expect(pings()[0][0]).toBe("http://localhost:8028/earth/plot-activity?id=p1");
    expect(pings()[0][1]?.method).toBe("POST");
    p.use("keydown");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings()).toHaveLength(2);
    stop();
    expect(p.listeners.size).toBe(0);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings()).toHaveLength(2);
  });
  it("says nothing once the form is left untouched, nor while it is hidden", async () => {
    const store = await opened(false, answered);
    const p = page();
    store.watchActivity(p.win, () => Date.now());
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings()).toHaveLength(1);
    const hidden = page(false);
    store.watchActivity(hidden.win, () => Date.now());
    hidden.use();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(pings()).toHaveLength(1);
  });
  it("tells the use within the last interval", async () => {
    const { stillWorking } = await import("./store");
    expect(stillWorking(100_000, 40_000, true)).toBe(true);
    expect(stillWorking(100_001, 40_000, true)).toBe(false);
    expect(stillWorking(100_000, 99_000, false)).toBe(false);
  });
});

describe("a plot to correct (correction=1)", () => {
  /** Collect Earth's answers for a plot to correct: its calls apart from the local database's, and their paths asked */
  let asked: string[];
  function serveCorrection(correctionAfterSave: string) {
    asked = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      const path = url.replace("http://localhost:8028/earth/", "");
      asked.push(path.split("?")[0]);
      const json = path === "surveyForm" ? model
        : path.startsWith("surveyForm/plot") ? { values: {} }
          : path.startsWith("api/cloud/corrections/plot")
            ? { plot: "p1", placemarkId: "p1", comment: "look at the trees", decidedBy: "owner", decidedAt: 1, own: true, correctedAt: null,
              answers: [{ operator: "ana", recordKey: "p1", assessment: "main", submitted: true, modifiedOn: 1, summary: {} }], differences: [], state: "NONE", reason: null }
            : path.startsWith("correction-info-expanded")
              ? { success: true, activelySaved: false, inputFieldInfoByParameterName: answered }
              : { success: true, activelySaved: accepted, inputFieldInfoByParameterName: saved, correction: correctionAfterSave, correctionReason: null };
      return { ok: true, json: async () => json };
    }));
  }

  it("loads and saves through the correction calls, never the local database's, and says where the correction is", async () => {
    serveCorrection("SENT");
    const store = new FormStore(server, "p1", false, true);
    await store.load();
    await vi.waitFor(() => expect(store.getState().correction?.info?.comment).toBe("look at the trees"));
    expect(store.getState().correction?.info?.own).toBe(true);
    saved = answered;
    accepted = true;
    expect(await store.submit()).toBe(true);
    expect(store.getState().correction?.state).toBe("SENT");
    expect(asked).toContain("correction-info-expanded");
    expect(asked).toContain("correction-save-expanded");
    expect(asked.filter((p) => p === "placemark-info-expanded" || p === "save-data-expanded")).toEqual([]);
  });

  it("maps every form call to its correction call; a plot of the person's keeps its own", async () => {
    const { formPath } = await import("./store");
    expect(["placemark-info-expanded", "save-data-expanded", "create-entity", "delete-entity"].map((p) => formPath(p, true)))
      .toEqual(["correction-info-expanded", "correction-save-expanded", "correction-create-entity", "correction-delete-entity"]);
    expect(formPath("save-data-expanded", false)).toBe("save-data-expanded");
  });

  it("does not count the time on it as the person's plot's", async () => {
    serveCorrection("DRAFT");
    const store = new FormStore(server, "p1", false, true);
    await store.load();
    const win = { addEventListener: () => undefined, removeEventListener: () => undefined, setInterval: (f: () => void, ms: number) => setInterval(f, ms),
      clearInterval: (id: number) => clearInterval(id), document: { visibilityState: "visible" } } as unknown as Window;
    const stop = store.watchActivity(win, () => Date.now());
    await vi.advanceTimersByTimeAsync(120_000);
    stop();
    expect(asked.filter((p) => p === "plot-activity")).toEqual([]);
  });
});
