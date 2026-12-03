import { describe, expect, it } from "vitest";
import { scrubEvent, scrubUrl } from "./telemetry";

describe("error reports", () => {
  it("never keep a link's token, a query, a user nor a request body", () => {
    expect(scrubUrl("https://c.org/join/abc123?x=1")).toBe("https://c.org/join/:token");
    expect(scrubUrl("/reset/t0k3n")).toBe("/reset/:token");
    expect(scrubUrl("/v1/collect-backup/t0k3n")).toBe("/v1/collect-backup/:token");
    expect(scrubUrl("/v1/projects/p1/exports/collect-backup/link")).toBe("/v1/projects/p1/exports/collect-backup/link");
    expect(scrubUrl("/projects/p1/training/s1/report#x")).toBe("/projects/p1/training/s1/report");
    const event = scrubEvent({ user: { username: "ana" }, request: { url: "https://c.org/p/tok?y", headers: { a: 1 }, data: "{}" }, breadcrumbs: [{ data: { url: "/join/abc", to: "/reset/x" } }] });
    expect(event).toEqual({ request: { url: "https://c.org/p/:token" }, breadcrumbs: [{ data: { url: "/join/:token", to: "/reset/:token" } }] });
  });
});
