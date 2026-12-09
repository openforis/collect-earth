import { describe, expect, it } from "vitest";
import { keepProjectsView, projectDate, projectDateKind, readProjectsView, sortProjects } from "./projectsView";

const p = (projectName: string, role: "admin" | "operator" | "reviewer", createdAt: number, joinedAt: number) => ({ projectName, role, createdAt, joinedAt });

describe("the projects page's order", () => {
  const projects = [p("Round 10", "admin", 300, 300), p("round 2", "operator", 100, 500), p("Ávila", "reviewer", 400, 200), p("Zambia", "admin", 300, 900)];

  it("dates a coordinator's project by its creation, anyone else's by when they joined", () => {
    expect(projects.map(projectDateKind)).toEqual(["created", "joined", "joined", "created"]);
    expect(projects.map(projectDate)).toEqual([300, 500, 200, 300]);
  });

  it("sorts by date, the newest or the oldest first, and by name within the same date", () => {
    expect(sortProjects(projects, "newest", "en").map((x) => x.projectName)).toEqual(["round 2", "Round 10", "Zambia", "Ávila"]);
    expect(sortProjects(projects, "oldest", "en").map((x) => x.projectName)).toEqual(["Ávila", "Round 10", "Zambia", "round 2"]);
  });

  it("sorts by name as people read them: no case, accents in place, numbers by value", () => {
    expect(sortProjects(projects, "name", "es").map((x) => x.projectName)).toEqual(["Ávila", "round 2", "Round 10", "Zambia"]);
    // The list given is left as it was
    expect(projects[0].projectName).toBe("Round 10");
  });

  it("keeps the choice in the browser, and falls back to the cards, newest first", () => {
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    expect(readProjectsView(storage)).toEqual({ layout: "cards", sort: "newest" });
    keepProjectsView(storage, { layout: "list", sort: "name" });
    expect(readProjectsView(storage)).toEqual({ layout: "list", sort: "name" });
    kept.set("ce.projects.view", "{not json");
    expect(readProjectsView(storage)).toEqual({ layout: "cards", sort: "newest" });
    kept.set("ce.projects.view", JSON.stringify({ layout: "grid", sort: "size" }));
    expect(readProjectsView(storage)).toEqual({ layout: "cards", sort: "newest" });
    expect(readProjectsView(null)).toEqual({ layout: "cards", sort: "newest" });
  });
});
