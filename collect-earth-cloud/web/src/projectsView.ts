// The projects page: its projects as cards or as a list, sorted by date or by name. The date of a project is when it
// was created for its coordinators, and when the person joined it for the others (a collector's "my newest project"
// is the one they were last added to, whenever the coordinator made it). The choice is kept in the browser.

import type { Membership } from "./api";

export type ProjectsSort = "newest" | "oldest" | "name";
export type ProjectsLayout = "cards" | "list";
export const PROJECTS_SORTS: readonly ProjectsSort[] = ["newest", "oldest", "name"];

/** Created (a coordinator's project) or joined (anyone else's): which date the page shows and sorts by */
export const projectDateKind = (p: Pick<Membership, "role">): "created" | "joined" => (p.role === "admin" ? "created" : "joined");
export const projectDate = (p: Pick<Membership, "role" | "createdAt" | "joinedAt">): number => (projectDateKind(p) === "created" ? p.createdAt : p.joinedAt);

/** The projects in the order asked; by name: as the language sorts, numbers by their value ("Round 2" before "Round 10") */
export function sortProjects<T extends Pick<Membership, "projectName" | "role" | "createdAt" | "joinedAt">>(projects: readonly T[], sort: ProjectsSort, language: string): T[] {
  const byName = (a: T, b: T) => a.projectName.localeCompare(b.projectName, language, { numeric: true, sensitivity: "base" });
  const sorted = [...projects];
  if (sort === "name") return sorted.sort(byName);
  const sign = sort === "newest" ? -1 : 1;
  return sorted.sort((a, b) => sign * (projectDate(a) - projectDate(b)) || byName(a, b));
}

const KEY = "ce.projects.view";

/** What the person chose last time in this browser; the cards, newest first, when nothing (or nothing readable) is kept */
export function readProjectsView(storage: Pick<Storage, "getItem"> | null): { layout: ProjectsLayout; sort: ProjectsSort } {
  const fallback = { layout: "cards" as ProjectsLayout, sort: "newest" as ProjectsSort };
  try {
    const kept = JSON.parse(storage?.getItem(KEY) ?? "null") as { layout?: unknown; sort?: unknown } | null;
    return {
      layout: kept?.layout === "list" || kept?.layout === "cards" ? kept.layout : fallback.layout,
      sort: (PROJECTS_SORTS as readonly unknown[]).includes(kept?.sort) ? (kept!.sort as ProjectsSort) : fallback.sort,
    };
  } catch {
    return fallback;
  }
}

export function keepProjectsView(storage: Pick<Storage, "setItem"> | null, view: { layout: ProjectsLayout; sort: ProjectsSort }): void {
  try {
    storage?.setItem(KEY, JSON.stringify(view));
  } catch {
    // a browser that keeps nothing: the choice lasts while the page is open
  }
}
