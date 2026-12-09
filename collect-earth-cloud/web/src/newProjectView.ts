// A new project starts from its survey (the projects page's "New project"): its name is the survey's. For a project
// file (.cep) the survey's name is read in the browser from its survey (placemark.idm.xml), and the file is handed to
// Setup › Survey form, which uploads it as when it is dropped there.

import { unzipSync } from "fflate";

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** XML text as it reads: entities and character references decoded, spaces joined. */
function xmlText(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, ref: string) => {
      if (ref[0] === "#") {
        const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
      }
      return ENTITIES[ref] ?? whole;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The name of a Collect survey (its idml): the project label in the language asked, else the one without a language,
 * else the first; without a label, the last part of its URI. Null when it has neither.
 */
export function surveyNameOfIdml(xml: string, language: string): string | null {
  const labels = [...xml.matchAll(/<project\b([^>]*)>([\s\S]*?)<\/project>/g)].map((m) => ({
    lang: /xml:lang\s*=\s*["']([^"']*)["']/.exec(m[1])?.[1] ?? null,
    text: xmlText(m[2]),
  })).filter((l) => l.text !== "");
  const label = labels.find((l) => l.lang === language) ?? labels.find((l) => l.lang === null) ?? labels[0];
  if (label) return label.text;
  const uri = /<uri\b[^>]*>([\s\S]*?)<\/uri>/.exec(xml);
  const last = uri ? xmlText(uri[1]).replace(/\/+$/, "").split("/").pop() : undefined;
  return last ? last : null;
}

/** The URI of a Collect survey (idml): how Collect tells surveys apart, whatever their names. Null without one. */
export function surveyUriOfIdml(xml: string): string | null {
  const uri = /<uri\b[^>]*>([\s\S]*?)<\/uri>/.exec(xml);
  const text = uri ? xmlText(uri[1]) : "";
  return text === "" ? null : text;
}

/** A project file's survey: its name and its URI (each null when it says none); null when it has no survey or is no zip. */
export async function cepSurvey(cep: Blob, language: string): Promise<{ name: string | null; uri: string | null } | null> {
  try {
    const entries = unzipSync(new Uint8Array(await cep.arrayBuffer()), { filter: (f) => /(^|\/)placemark\.idm\.xml$/i.test(f.name) });
    const bytes = Object.values(entries)[0];
    if (!bytes) return null;
    const xml = new TextDecoder().decode(bytes);
    return { name: surveyNameOfIdml(xml, language), uri: surveyUriOfIdml(xml) };
  } catch {
    return null;
  }
}

/** The name of a project file's survey, or null when the file has no survey that says one (or is no zip). */
export async function cepSurveyName(cep: Blob, language: string): Promise<string | null> {
  return (await cepSurvey(cep, language))?.name ?? null;
}

/** A name not among `taken` (compared without case): the name, else "name (2)", "name (3)"... */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  if (!used.has(name.trim().toLowerCase())) return name;
  for (let i = 2; ; i++) if (!used.has(`${name} (${i})`.toLowerCase())) return `${name} (${i})`;
}

/** A file name without its folder and its extension: the project's name when its survey says none. */
export const fileBaseName = (name: string) => name.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "").trim();

// The project file chosen in New project, waiting for its project's Survey form to upload it (in this page only).
let handedOver: { projectId: string; file: File } | null = null;

export function handOverProjectFile(projectId: string, file: File): void {
  handedOver = { projectId, file };
}

/** The file handed over for this project, once: the next call gets null. */
export function takeProjectFile(projectId: string): File | null {
  if (handedOver?.projectId !== projectId) return null;
  const { file } = handedOver;
  handedOver = null;
  return file;
}
