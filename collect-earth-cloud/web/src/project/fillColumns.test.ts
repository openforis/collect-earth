import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, type GridColumns } from "../api";
import { fillableColumns, fillPlotFile, plotsToFill, retryable } from "./fillColumns";

// Made-up points only.
const HEADER = "id,YCoordinate,XCoordinate,elevation,slope,aspect,adm1nm,stratum";
const rows = (n: number) => Array.from({ length: n }, (_, i) => `${i + 1},${(-10 + (i % 100) * 0.1).toFixed(4)},${(20 + i * 0.001).toFixed(4)},0,0,0,,A`);
const file = (n: number) => [HEADER, ...rows(n)].join("\n") + "\n";

/** The Explorer, faked: each point's elevation is its number in the batch + 100, its province "P". */
const answer = (points: [number, number][], columns: string[]): GridColumns => ({
  columns,
  rows: points.map((_, i) => columns.map((c) => (c === "province" ? "P" : c === "elevation" ? 100 + i : 7))),
});
const busy = () => new ApiError(503, "explorer_busy", "Earth Engine is busy", { error: "explorer_busy", retryable: true });

afterEach(() => vi.useRealTimers());

describe("filling a plot file's columns", () => {
  it("knows the Explorer's columns by their names in any case, SIGRID's and the Earth Engine app's too", () => {
    expect(fillableColumns(["id", "lat", "lon", "Elevation", "ADM1NM", "adm2_name", "Country", "GEZ", "other"])).toEqual([
      { index: 3, column: "elevation" },
      { index: 4, column: "province" },
      { index: 5, column: "district" },
      { index: 6, column: "country" },
      { index: 7, column: "gez" },
    ]);
  });

  it("4,500 plots make three calls of at most 2,000, and every fillable cell is filled", async () => {
    const fetchBatch = vi.fn(async (points: [number, number][], columns: string[]) => answer(points, columns));
    const progress: number[] = [];
    const out = await fillPlotFile(file(4500), fetchBatch, { keyCount: 1, onProgress: (n) => progress.push(n) });
    expect(fetchBatch.mock.calls.map(([points]) => points.length)).toEqual([2000, 2000, 500]);
    expect(fetchBatch.mock.calls[0][1]).toEqual(["elevation", "slope", "aspect", "province"]);
    const lines = out.split("\n");
    expect(lines[0]).toBe(HEADER);
    expect(lines[1]).toBe("1,-10.0000,20.0000,100,7,7,P,A");
    expect(lines[2001]).toBe("2001,-10.0000,22.0000,100,7,7,P,A");
    expect(progress).toEqual([0, 2000, 4000, 4500]);
    expect(plotsToFill(file(4500), 1)).toEqual({ columns: ["elevation", "slope", "aspect", "adm1nm"], plots: 4500 });
  });

  it("a busy answer is sent again after 2 s and 5 s, then fills", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const fetchBatch = vi.fn(async (points: [number, number][], columns: string[]) => {
      if (++calls <= 2) throw busy();
      return answer(points, columns);
    });
    const result = fillPlotFile(file(3), fetchBatch, { keyCount: 1 });
    await vi.advanceTimersByTimeAsync(1999);
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1 + 5000);
    expect((await result).split("\n")[3]).toBe("3,-9.8000,20.0020,102,7,7,P,A");
    expect(fetchBatch).toHaveBeenCalledTimes(3);
  });

  it("three busy answers reject, saying trying again makes sense; trying again sends only the missing batch", async () => {
    vi.useFakeTimers();
    const fetchBatch = vi.fn(async (points: [number, number][], columns: string[]) => {
      if (points[0][1] === 22) throw busy(); // the second batch's first plot
      return answer(points, columns);
    });
    const done = new Map<number, GridColumns>();
    const first = fillPlotFile(file(4500), fetchBatch, { keyCount: 1, done }).catch((e: unknown) => e);
    await vi.runAllTimersAsync();
    const error = await first;
    expect(retryable(error)).toBe(true);
    expect(fetchBatch.mock.calls.filter(([p]) => p[0][1] === 22)).toHaveLength(3);
    expect([...done.keys()].sort()).toEqual([0, 2]);

    fetchBatch.mockClear();
    fetchBatch.mockImplementation(async (points, columns) => answer(points, columns));
    const out = await fillPlotFile(file(4500), fetchBatch, { keyCount: 1, done });
    expect(fetchBatch.mock.calls.map(([points]) => points.length)).toEqual([2000]);
    expect(out.split("\n")[4500]).toBe("4500,-0.1000,24.4990,599,7,7,P,A");
  });

  it("an error that cannot be retried rejects at once", async () => {
    const refused = new ApiError(502, "explorer_failed", null, { error: "explorer_failed", retryable: false });
    const fetchBatch = vi.fn(async () => Promise.reject(refused));
    await expect(fillPlotFile(file(10), fetchBatch, { keyCount: 1 })).rejects.toBe(refused);
    expect(fetchBatch).toHaveBeenCalledTimes(1);
    expect(retryable(refused)).toBe(false);
    expect(retryable(new ApiError(0, "network"))).toBe(true);
  });

  it("never replaces a cell with a value; keeps quoted cells, the line breaks, the BOM and a semicolon file's ways", async () => {
    const text = '﻿id;round;lat;lon;ELEVATION;Province;note\r\n7;1;"45,5";6,8;1234;;"a; b"\r\n8;1;45.6;6.9;0;Kept;\r\n';
    expect(plotsToFill(text, 2)).toEqual({ columns: ["ELEVATION", "Province"], plots: 2 });
    const fetchBatch = vi.fn(async (points: [number, number][], columns: string[]) => {
      expect(points).toEqual([
        [45.5, 6.8],
        [45.6, 6.9],
      ]);
      return { columns, rows: [[900, "North; East"], [901, "Other"]] };
    });
    expect(await fillPlotFile(text, fetchBatch, { keyCount: 2 })).toBe('﻿id;round;lat;lon;ELEVATION;Province;note\r\n7;1;"45,5";6,8;1234;"North; East";"a; b"\r\n8;1;45.6;6.9;901;Kept;\r\n');
  });

  it("a quoted cell with a comma survives in a comma file", async () => {
    const text = 'id,YCoordinate,XCoordinate,soil,name\n1,1.5,2.5,,"Smith, J."\n';
    const out = await fillPlotFile(text, async (points, columns) => answer(points, columns), { keyCount: 1 });
    expect(out).toBe('id,YCoordinate,XCoordinate,soil,name\n1,1.5,2.5,7,"Smith, J."\n');
  });

  it("leaves alone a file without a header, with nothing to fill, or a row whose coordinates cannot be read", async () => {
    const fetchBatch = vi.fn(async (points: [number, number][], columns: string[]) => answer(points, columns));
    const noHeader = "1,1.5,2.5,0,0\n2,1.6,2.6,0,0\n";
    expect(plotsToFill(noHeader, 1)).toBeNull();
    expect(await fillPlotFile(noHeader, fetchBatch, { keyCount: 1 })).toBe(noHeader);
    const full = "id,lat,lon,elevation\n1,1.5,2.5,300\n";
    expect(plotsToFill(full, 1)).toBeNull();
    expect(plotsToFill("id,lat,lon,stratum\n1,1.5,2.5,\n", 1)).toBeNull();
    expect(fetchBatch).not.toHaveBeenCalled();
    const bad = "id,lat,lon,elevation\n1,north,2.5,0\n2,95,2.5,0\n3,1.5,2.5,0\n";
    expect(plotsToFill(bad, 1)).toEqual({ columns: ["elevation"], plots: 1 });
    expect(await fillPlotFile(bad, fetchBatch, { keyCount: 1 })).toBe("id,lat,lon,elevation\n1,north,2.5,0\n2,95,2.5,0\n3,1.5,2.5,100\n");
  });

  it("stops when asked", async () => {
    const stop = new AbortController();
    const fetchBatch = vi.fn(async (points: [number, number][], columns: string[]) => {
      stop.abort();
      return answer(points, columns);
    });
    await expect(fillPlotFile(file(4500), fetchBatch, { keyCount: 1, signal: stop.signal })).rejects.toMatchObject({ name: "AbortError" });
    // Stopped during the first call: no other batch is sent.
    expect(fetchBatch).toHaveBeenCalledTimes(1);
  });
});
