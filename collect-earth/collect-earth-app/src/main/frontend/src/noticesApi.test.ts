import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { answerNotice } from "./noticesApi";

// The tests run in node, which has no window: the client reads the page's origin from it
beforeEach(() => vi.stubGlobal("window", { location: { origin: "http://localhost:8028" } }));
afterEach(() => vi.unstubAllGlobals());

describe("answering a notice", () => {
  it("takes one answered already (404) as answered, and any other failure as not answered", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
    await expect(answerNotice("n1", "ok")).resolves.toBeUndefined();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(answerNotice("n1", "ok")).rejects.toMatchObject({ code: "network" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    await expect(answerNotice("n1", "ok")).rejects.toMatchObject({ status: 500 });
  });
});
