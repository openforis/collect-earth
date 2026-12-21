import { describe, expect, it, vi } from "vitest";
import type { FormServer } from "@shared/form/store";
import { guardedServer, PlotOwnership, type PlotOwner } from "./ownership";

const server = (): FormServer & { fetch: ReturnType<typeof vi.fn>; sendBeacon: ReturnType<typeof vi.fn> } => ({
  fetch: vi.fn(async () => new Response(JSON.stringify({ success: true }))),
  sendBeacon: vi.fn(() => true),
});
const body = new URLSearchParams({ collect_text_id: "1" });

describe("a plot another person saved on this computer", () => {
  it("is saved only after a yes, asked once for saves at once", async () => {
    const ask = vi.fn(async () => true);
    const s = server();
    const guarded = guardedServer(s, new PlotOwnership(async () => ({ operator: "ana", mine: false }), ask, vi.fn()), "Not saved");
    await Promise.all([guarded.fetch("save-data-expanded", { method: "POST" }), guarded.fetch("save-data-expanded", { method: "POST" })]);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith("ana");
    expect(s.fetch).toHaveBeenCalledTimes(2);
    expect(guarded.sendBeacon("save-data-expanded", body)).toBe(true);
    expect(s.sendBeacon).toHaveBeenCalledTimes(1);
  });

  it("stays as it is after a no: nothing saved, not even when the page closes, and the form loads it again", async () => {
    const declined = vi.fn();
    const s = server();
    const guarded = guardedServer(s, new PlotOwnership(async () => ({ operator: "ana", mine: false }), async () => false, declined), "Not saved");
    const answer = await (await guarded.fetch("save-data-expanded", { method: "POST" })).json();
    expect(answer).toEqual({ success: false, message: "Not saved" });
    expect(s.fetch).not.toHaveBeenCalled();
    expect(declined).toHaveBeenCalledTimes(1);
    expect(guarded.sendBeacon("save-data-expanded", body)).toBe(true);
    expect(s.sendBeacon).not.toHaveBeenCalled();
  });

  it("asks before a row is added or deleted, which saves the plot too", async () => {
    const ask = vi.fn(async () => false);
    const s = server();
    const guarded = guardedServer(s, new PlotOwnership(async () => ({ operator: "ana", mine: false }), ask, vi.fn()), "Not saved");
    for (const path of ["create-entity", "delete-entity"]) {
      expect(await (await guarded.fetch(path, { method: "POST" })).json()).toEqual({ success: false, message: "Not saved" });
    }
    expect(s.fetch).not.toHaveBeenCalled();
    await guarded.fetch("correction-create-entity", { method: "POST" });
    expect(s.fetch).toHaveBeenCalledTimes(1);
  });

  it("asks nothing for the person's own plot, a plot of nobody, or what is not a save", async () => {
    for (const owner of [{ operator: "bob", mine: true }, null] as (PlotOwner | null)[]) {
      const ask = vi.fn(async () => false);
      const s = server();
      const guarded = guardedServer(s, new PlotOwnership(async () => owner, ask, vi.fn()), "Not saved");
      await guarded.fetch("save-data-expanded", { method: "POST" });
      expect(ask).not.toHaveBeenCalled();
      expect(s.fetch).toHaveBeenCalledTimes(1);
    }
    const ask = vi.fn(async () => false);
    const s = server();
    const guarded = guardedServer(s, new PlotOwnership(async () => ({ operator: "ana", mine: false }), ask, vi.fn()), "Not saved");
    await guarded.fetch("placemark-info-expanded?id=1");
    await guarded.fetch("correction-save-expanded", { method: "POST" });
    expect(ask).not.toHaveBeenCalled();
    expect(s.fetch).toHaveBeenCalledTimes(2);
  });

  it("is nobody's when whose it is cannot be asked", async () => {
    const ask = vi.fn(async () => false);
    const s = server();
    const guarded = guardedServer(s, new PlotOwnership(() => Promise.reject(new Error("offline")), ask, vi.fn()), "Not saved");
    await guarded.fetch("save-data-expanded", { method: "POST" });
    expect(ask).not.toHaveBeenCalled();
    expect(s.fetch).toHaveBeenCalledTimes(1);
  });
});
