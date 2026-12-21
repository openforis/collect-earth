import { describe, expect, it, vi } from "vitest";
import { practicePath, practiceServer } from "./practice";

describe("the form of a plot practised on", () => {
  it("goes to the practice calls, and reads the plot's values from its own file", () => {
    expect(practicePath("placemark-info-expanded?id=3%2C1")).toBe("practice-info-expanded?id=3%2C1");
    expect(practicePath("save-data-expanded")).toBe("practice-save-expanded");
    expect(practicePath("create-entity")).toBe("practice-create-entity");
    expect(practicePath("delete-entity")).toBe("practice-delete-entity");
    expect(practicePath("surveyForm/plot?id=3%2C1")).toBe("surveyForm/plot?id=3%2C1&practice=1");
    expect(practicePath("surveyForm")).toBe("surveyForm");
    expect(practicePath("api/cloud/plot-periods?plot=3")).toBe("api/cloud/plot-periods?plot=3");
  });

  it("counts no time on it, and never reaches the plot's own calls", async () => {
    const fetch = vi.fn(async (_path: string, _init?: RequestInit) => new Response("{}"));
    const sendBeacon = vi.fn((_path: string, _body: URLSearchParams) => true);
    const server = practiceServer({ fetch, sendBeacon });
    expect((await server.fetch("plot-activity?id=3", { method: "POST" })).status).toBe(204);
    expect(server.sendBeacon("plot-activity?id=3", new URLSearchParams())).toBe(true);
    await server.fetch("save-data-expanded", { method: "POST" });
    server.sendBeacon("save-data-expanded", new URLSearchParams("x=1"));
    expect(fetch.mock.calls.map((c) => c[0])).toEqual(["practice-save-expanded"]);
    expect(sendBeacon.mock.calls.map((c) => c[0])).toEqual(["practice-save-expanded"]);
  });
});
