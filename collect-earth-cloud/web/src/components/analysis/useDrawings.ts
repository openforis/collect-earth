import { useEffect, useRef, useState, type RefObject } from "react";
import { configIn, paintView, takeView } from "../../analysisDraw";
import type { AnalysisEngine, Viewer } from "../../analysisEngine";
import { measureSets, measuresFor } from "../../analysisCounted";
import { drillCountSql, questionOf, valuesSql } from "../../analysisQuestion";
import type { ReportItem } from "../../analysisReport";
import { cubeOf, fitToCube, numberRangeQueries, rangesOfRow, type NumberRanges, type ViewConfig } from "../../analysisView";
import type { AnalysisAnswer, AnalysisReportSection } from "../../api";
import { loadLanguage, useT } from "../../i18n";
import { MAX_LINES, pictureHeight, shownRecords } from "../../reportsView";
import { viewNote } from "./FilterBar";

/** A section drawn: what it counts, and its picture or table (null: no record answers it). */
export interface Drawing {
  note: string;
  body: Awaited<ReturnType<typeof takeView>>;
}

type View = Pick<AnalysisReportSection, "table" | "language" | "config">;
const keyOf = (s: View) => JSON.stringify([s.table, s.language, s.config]);

interface Opened {
  engine: AnalysisEngine;
  createViewer: () => Viewer;
  ranges: NumberRanges;
  /** The viewer, its height and the table it has (null: none yet, or what it has is not known). */
  on: { viewer: Viewer; height: number; table: string } | null;
}

async function dropViewer(o: Opened): Promise<void> {
  const viewer = o.on?.viewer;
  o.on = null;
  await viewer?.delete().catch(() => {});
  viewer?.remove();
}

/**
 * The sections of a report drawn from the data, one after the other in a viewer out of sight (`host`), as they are
 * added: a section is drawn once, whatever its title, its words or its place become. "failed": it could not be drawn.
 */
export function useDrawings(
  data: AnalysisAnswer,
  language: string,
  sections: readonly View[],
): { host: RefObject<HTMLDivElement | null>; drawingOf: (s: View) => Drawing | "failed" | undefined; error: unknown } {
  const t = useT();
  const host = useRef<HTMLDivElement>(null);
  const [drawings, setDrawings] = useState<Record<string, Drawing | "failed">>({});
  const [error, setError] = useState<unknown>(null);
  const opened = useRef<Promise<Opened> | null>(null);
  /** One section at a time: the viewer shows one view. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const done = useRef(new Set<string>());
  const wanted = useRef(sections);
  wanted.current = sections;

  const draw = async (o: Opened, s: View): Promise<Drawing> => {
    const { engine, ranges } = o;
    await loadLanguage(s.language);
    const cube = cubeOf(data, s.table, language, t, ranges);
    const sets = measureSets(cube, t);
    const config = { ...fitToCube(configIn(data, { ...s, config: s.config as ViewConfig }, { language, cube, sets }, ranges), cube), settings: false };
    const filters = config.filter ?? [];
    const note = viewNote(cube, filters, t);
    const q = questionOf(config, measuresFor(cube, sets, filters));
    const asked = shownRecords(cube, q, t("analysis.noAnswer"));
    const [count] = await engine.rows(drillCountSql(cube, asked));
    if (Number(count?.n ?? 0) === 0) return { note, body: null };
    // One line for each category of the legend, or of the chart's side: a picture cannot be scrolled
    const sides = [q.columns[0], q.chart === "X Bar" ? q.rows[0] : undefined].filter((f) => cube.columns.some((c) => c.name === f)) as string[];
    const counts = await Promise.all(q.chart === "Datagrid" ? [] : sides.map((f) => engine.rows(valuesSql(cube, f, filters, MAX_LINES)).then((r) => r.length)));
    const height = pictureHeight(Math.max(0, ...counts));
    try {
      if (o.on?.table === s.table && o.on.height === height) await o.on.viewer.restore({ ...config, table: (await o.on.viewer.save()).table, title: "" });
      else {
        // A new viewer for each change of table or height: moved to another one, a viewer showing a chart fails ("Couldn't find key")
        await dropViewer(o);
        const viewer = o.createViewer();
        viewer.style.height = `${height}px`;
        viewer.style.width = "100%";
        host.current?.appendChild(viewer);
        o.on = { viewer, height, table: s.table };
        await engine.show(viewer, cube, config, "");
      }
      await paintView(engine, o.on.viewer, cube, data.model, () => "");
      return { note, body: await takeView(engine, o.on.viewer, t("analysis.report.total")) };
    } catch (e) {
      await dropViewer(o);
      throw e;
    }
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    let closed = false;
    done.current = new Set();
    setDrawings({});
    setError(null);
    const open = (async (): Promise<Opened> => {
      const mod = await import("../../analysisEngine");
      const engine = await mod.AnalysisEngine.open(data, language);
      if (closed) {
        void engine.close();
        throw new Error("closed");
      }
      const ranges: NumberRanges = {};
      for (const q of numberRangeQueries(data.model)) Object.assign(ranges, rangesOfRow(q.keys, (await engine.rows(q.sql).catch(() => []))[0]));
      return { engine, createViewer: mod.createViewer, ranges, on: null };
    })();
    opened.current = open;
    open.catch((e: unknown) => !closed && setError(e));
    return () => {
      closed = true;
      opened.current = null;
      // after the section being drawn, which still needs them
      void Promise.all([open, queue.current]).then(
        async ([o]) => {
          await dropViewer(o);
          await o.engine.close();
        },
        () => undefined,
      );
    };
  }, [data, language]);

  const keys = sections.map(keyOf).join("\n");
  useEffect(() => {
    const open = opened.current;
    if (!open) return;
    queue.current = queue.current.then(async () => {
      const o = await open.catch(() => null);
      for (;;) {
        const next = wanted.current.find((s) => !done.current.has(keyOf(s)));
        if (!o || opened.current !== open || !next) return;
        done.current.add(keyOf(next));
        const drawing = await drawRef.current(o, next).catch((e: unknown) => {
          console.error("report", e);
          return "failed" as const;
        });
        if (opened.current === open) setDrawings((all) => ({ ...all, [keyOf(next)]: drawing }));
      }
    });
  }, [keys, data, language]);

  return { host, drawingOf: (s) => drawings[keyOf(s)], error };
}

/** A section as an item of the report's file: its drawing when it has one, else its words alone. */
export function itemOf(s: AnalysisReportSection, drawing: Drawing | "failed" | undefined, noPlots: string): ReportItem {
  const base = { id: s.id, title: s.title, text: s.text };
  if (!drawing || drawing === "failed") return { ...base, note: "", kind: "words" };
  return drawing.body ? { ...base, note: drawing.note, ...drawing.body } : { ...base, note: noPlots, kind: "words" };
}
