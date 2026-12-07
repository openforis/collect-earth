import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { PlotProvider, usePlot } from "../../state/PlotContext";
import type { PlotParams } from "../../lib/urlParams";
import { resolveConfig } from "../../lib/config";
import * as csv from "../../lib/csv";
import type { Point } from "../../lib/csv";
import IndexSeriesCard from "./IndexSeriesCard";
import ModisCard from "./ModisCard";
import Sentinel1Card from "./Sentinel1Card";
import PrecipitationCard from "./PrecipitationCard";
import Summary from "../Summary";
import { foldsKey, type CardProps } from "../../lib/folds";

// The three index series cards as App.tsx CARDS maps them.
const LandsatNdviCard = (p: CardProps) => <IndexSeriesCard type="landsat-series" {...p} />;
const Sentinel2NdviCard = (p: CardProps) => <IndexSeriesCard type="sentinel2-series" {...p} />;
const HlsCard = (p: CardProps) => <IndexSeriesCard type="hls-series" {...p} />;

interface MockChartProps {
  points: Point[];
  name?: string;
  markers?: { x: number[] };
  onClickPoint?: (p: Point) => void;
  onCompareYears?: (y: number) => void;
  onCompareScenes?: (a: Point, b: Point) => void;
  selected?: number;
  compared?: number;
  sides?: boolean;
  bars?: { points: Point[] };
  bar?: boolean;
}

// Every markers prop the probe was given, to check its identity across renders.
const markersSeen: unknown[] = [];

// Plotly cannot render under jsdom: replace the chart with a probe that exposes its
// inputs and forwards a click as a click on the first point.
vi.mock("./SeriesChart", () => ({
  default: (props: MockChartProps) => (
    markersSeen.push(props.markers),
    <div
      data-testid="series-chart"
      data-points={props.points.length}
      data-name={props.name}
      data-markers={props.markers ? props.markers.x.length : ""}
      data-selected={props.selected ?? ""}
      data-compared={props.compared ?? ""}
      data-sides={props.sides ? "true" : ""}
      data-bars={props.bars ? props.bars.points.length : ""}
      data-bar={props.bar ? "true" : ""}
      onClick={() => props.onClickPoint?.(props.points[0])}
      onDoubleClick={() => props.onCompareYears?.(2020)}
      onContextMenu={() => props.onCompareScenes?.(props.points[0], { ...props.points[0], date: props.points[0].date + 86400000 })}
    />
  ),
}));

const params: PlotParams = {
  plot: { type: "Polygon", coordinates: [[[30, -2], [31, -2], [31, -3], [30, -3], [30, -2]]] },
  start: "2000-01-01",
  end: "2025-06-15",
  plotId: "demo",
};

const T0 = 1609459200000; // 2021-01-01T00:00:00Z
const POINT: Point = { date: T0, value: 0.5, sensor: "LANDSAT_8", id: "x" };
// Retryable but a 500: postApi retries a 503 or 429 by itself first (api.test.ts), which these tests do not wait for.
const BUSY = { error: { code: "ee_busy", message: "busy", retryable: true } };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Exposes the context scene and active layer so a chart click can be observed. */
function Probe() {
  const p = usePlot();
  return (
    <>
      <span data-testid="layer">{p.activeLayer}</span>
      <span data-testid="compare">{p.compare ? `${p.activeLayer}@${p.yearOf(p.activeLayer as number)} | ${p.compareLayer}@${p.rightYearOf(p.compareLayer as number)}` : ""}</span>
      <span data-testid="compare-scenes">{p.compare && p.compareLayer === "scene" && p.compareScene ? `${p.activeLayer}:${p.scene!.label} | ${p.compareLayer}:${p.compareScene.label}` : ""}</span>
      <button onClick={() => p.setCompare(false)}>stop comparing</button>
      <span data-testid="scene">{p.scene ? JSON.stringify(p.scene) : ""}</span>
    </>
  );
}

function setup(card: ReactNode) {
  render(
    <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
      {card}
      <Probe />
    </PlotProvider>,
  );
}

/** The standard entry's parameters for a chart type (the defaults for one not in it), with `over` applied. */
const paramsOf = (type: string, over: Record<string, unknown> = {}) => ({
  ...(resolveConfig(undefined, 2026).charts.find((c) => c.type === type) ?? resolveConfig(JSON.stringify({ v: 1, charts: [{ type }] }), 2026).charts[0]).params,
  ...over,
});

const fetchMock = vi.fn();

function lastRequest() {
  const [url, init] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [string, RequestInit];
  return { url, method: init.method, body: JSON.parse(init.body as string) };
}

function expectPlotPost(url: string) {
  const req = lastRequest();
  expect(req.url).toBe(url);
  expect(req.method).toBe("POST");
  expect(req.body.plot).toEqual(params.plot);
  expect(req.body.start).toBe(params.start);
  expect(req.body.end).toBe(params.end);
}

describe("series cards", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    localStorage.clear();
    // Only the trend is on by default; these tests exercise every analysis.
    for (const k of ["median", "change", "unusual", "season"]) localStorage.setItem(`explorer.${k}`, "true");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("LandsatNdviCard posts to /api/series/landsat and a point click selects that scene", async () => {
    fetchMock.mockResolvedValue(json({ points: [POINT] }));
    setup(<LandsatNdviCard params={paramsOf("landsat-series")} />);
    expect(screen.getByRole("heading", { name: /Landsat NDVI/ })).toBeTruthy();

    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-points")).toBe("1");
    expectPlotPost("/api/series/landsat");
    expect(screen.getByTestId("layer").textContent).toBe("0");

    fireEvent.click(chart);
    expect(screen.getByTestId("layer").textContent).toBe("scene");
    expect(JSON.parse(screen.getByTestId("scene").textContent!)).toEqual({
      sensor: "landsat",
      timeStart: T0,
      label: "LANDSAT 8 2021-01-01",
    });
  });

  it("Sentinel2NdviCard posts to /api/series/sentinel2 and labels the scene Sentinel-2 <date>", async () => {
    // The API's Sentinel-2 points name no sensor.
    fetchMock.mockResolvedValue(json({ points: [{ date: T0, value: 0.5 }] }));
    setup(<Sentinel2NdviCard params={paramsOf("sentinel2-series")} />);
    expect(screen.getByRole("heading", { name: /Sentinel-2 NDVI/ })).toBeTruthy();

    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-points")).toBe("1");
    expectPlotPost("/api/series/sentinel2");

    fireEvent.click(chart);
    expect(screen.getByTestId("layer").textContent).toBe("scene");
    expect(JSON.parse(screen.getByTestId("scene").textContent!)).toEqual({
      sensor: "sentinel2",
      timeStart: T0,
      label: "Sentinel-2 2021-01-01",
    });
  });

  it("HlsCard posts to /api/series/hls, a click selects the scene with its HLS sensor, years compare on the Landsat layer, the CSV keeps sensor and cloud", async () => {
    fetchMock.mockResolvedValue(json({ points: [{ date: T0, value: 0.5, sensor: "HLS S30", cloud: 5, id: "x" }] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    setup(<HlsCard params={paramsOf("hls-series")} />);
    expect(screen.getByRole("heading", { name: /HLS NDVI/ })).toBeTruthy();

    const chart = await screen.findByTestId("series-chart");
    expectPlotPost("/api/series/hls");
    expect(Object.keys(lastRequest().body).sort()).toEqual(["end", "plot", "start"]);
    fireEvent.click(chart);
    expect(JSON.parse(screen.getByTestId("scene").textContent!)).toEqual({ sensor: "hls", timeStart: T0, label: "HLS S30 2021-01-01" });
    expect(chart.getAttribute("data-selected")).toBe(String(T0));
    // The standard layers: Landsat is entry 1.
    fireEvent.doubleClick(chart);
    expect(screen.getByTestId("compare").textContent).toBe("1@2019 | 1@2021");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls.at(-1)).toEqual(["demo-hls-ndvi.csv", "date,value,sensor,cloud\n2021-01-01,0.5,HLS S30,5\n"]);
    download.mockRestore();
  });

  it("HlsCard offers no Compare years without a Landsat layer", async () => {
    fetchMock.mockResolvedValue(json({ points: [POINT] }));
    render(
      <PlotProvider params={params} config={resolveConfig(JSON.stringify({ v: 1, layers: [{ type: "sentinel2" }], charts: [{ type: "hls-series" }] }), 2026)}>
        <HlsCard params={paramsOf("hls-series")} />
        <Probe />
      </PlotProvider>,
    );
    fireEvent.doubleClick(await screen.findByTestId("series-chart"));
    expect(screen.getByTestId("compare").textContent).toBe("");
  });

  it("ModisCard posts to /api/series/modis and passes the NDVI points plus fire markers", async () => {
    fetchMock.mockResolvedValue(
      json({ ndvi: [{ date: T0, value: 0.4 }, { date: T0 + 86400000 * 16, value: 0.6 }], fires: [{ month: 1, date: 2 }] }),
    );
    setup(<ModisCard params={paramsOf("modis")} />);
    expect(screen.getByRole("heading", { name: /MODIS/ })).toBeTruthy();

    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-points")).toBe("2");
    expect(chart.getAttribute("data-markers")).toBe("1");
    expectPlotPost("/api/series/modis");

    // MODIS has no scene to load: clicking does nothing to the context.
    fireEvent.click(chart);
    expect(screen.getByTestId("layer").textContent).toBe("0");
  });

  it("ModisCard keeps the markers' identity across renders, so the chart is not re-plotted", async () => {
    fetchMock.mockResolvedValue(json({ ndvi: [{ date: T0, value: 0.4 }], fires: [{ month: 1, date: 2 }] }));
    setup(<ModisCard params={paramsOf("modis")} />);
    await screen.findByTestId("series-chart");
    markersSeen.length = 0;
    // The Rain switch re-renders the card; its answer is never awaited.
    fireEvent.click(screen.getByLabelText("Rain"));
    expect(markersSeen.length).toBeGreaterThan(0);
    expect(new Set(markersSeen).size).toBe(1);
  });

  it("only the chart of the selected scene's sensor marks it", async () => {
    fetchMock.mockImplementation(async () => json({ points: [POINT] }));
    setup(
      <>
        <LandsatNdviCard params={paramsOf("landsat-series")} />
        <Sentinel2NdviCard params={paramsOf("sentinel2-series")} />
      </>,
    );
    await vi.waitFor(() => expect(screen.getAllByTestId("series-chart")).toHaveLength(2));
    const [landsat, sentinel2] = screen.getAllByTestId("series-chart");
    expect(landsat.getAttribute("data-selected")).toBe("");
    fireEvent.click(landsat);
    expect(landsat.getAttribute("data-selected")).toBe(String(T0));
    expect(sentinel2.getAttribute("data-selected")).toBe("");
    fireEvent.click(sentinel2);
    expect(landsat.getAttribute("data-selected")).toBe("");
    expect(sentinel2.getAttribute("data-selected")).toBe(String(T0));
  });

  it("comparing around a change year puts the year before left and the year after right on that sensor's layer", async () => {
    fetchMock.mockImplementation(async () => json({ points: [POINT] }));
    setup(
      <>
        <LandsatNdviCard params={paramsOf("landsat-series")} />
        <Sentinel2NdviCard params={paramsOf("sentinel2-series")} />
      </>,
    );
    await vi.waitFor(() => expect(screen.getAllByTestId("series-chart")).toHaveLength(2));
    const [landsat, sentinel2] = screen.getAllByTestId("series-chart");
    const compare = () => screen.getByTestId("compare").textContent;
    expect(compare()).toBe("");
    // The standard layers: Sentinel-2 is entry 0, Landsat entry 1.
    fireEvent.doubleClick(landsat);
    expect(compare()).toBe("1@2019 | 1@2021");
    fireEvent.doubleClick(sentinel2);
    expect(compare()).toBe("0@2019 | 0@2021");
    // Two scenes: the first is the selected scene on the left, the second is the right-hand one.
    fireEvent.contextMenu(landsat);
    expect(screen.getByTestId("compare-scenes").textContent).toBe("scene:LANDSAT 8 2021-01-01 | scene:LANDSAT 8 2021-01-02");
    // The chart rings both: the left scene's point and the right one's.
    expect(landsat.getAttribute("data-selected")).toBe(String(T0));
    expect(landsat.getAttribute("data-compared")).toBe(String(T0 + 86400000));
    expect(sentinel2.getAttribute("data-compared")).toBe("");
    // Each ring carries its side's mark while comparing; the right's scene, kept, is not ringed once Compare is off.
    expect(landsat.getAttribute("data-sides")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "stop comparing" }));
    expect(landsat.getAttribute("data-selected")).toBe(String(T0));
    expect(landsat.getAttribute("data-compared")).toBe("");
    expect(landsat.getAttribute("data-sides")).toBe("");
    fireEvent.doubleClick(landsat);
    expect(screen.getByTestId("compare-scenes").textContent).toBe("");
  });

  it("the cloud select filters what the chart gets (keeping points without cloud), is shared by both cards, and the CSV keeps all", async () => {
    const points = [
      { ...POINT, cloud: 5 },
      { ...POINT, date: T0 + 86400000, cloud: 50 },
      { ...POINT, date: T0 + 2 * 86400000 },
    ];
    fetchMock.mockImplementation(async () => json({ points }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    setup(
      <>
        <LandsatNdviCard params={paramsOf("landsat-series")} />
        <Sentinel2NdviCard params={paramsOf("sentinel2-series")} />
      </>,
    );
    await vi.waitFor(() => expect(screen.getAllByTestId("series-chart")).toHaveLength(2));
    const selects = screen.getAllByLabelText("Maximum scene cloud cover") as HTMLSelectElement[];
    expect([...selects[0].options].map((o) => o.textContent)).toEqual(["☁️ Any cloud", "🌥️ max 80 %", "🌥️ max 60 %", "⛅ max 40 %", "🌤️ max 20 %", "☀️ max 10 %"]);
    expect(selects[0].disabled).toBe(false);
    const counts = () => screen.getAllByTestId("series-chart").map((c) => c.getAttribute("data-points"));
    // Nothing stored: 40 %.
    expect(selects.map((s) => s.value)).toEqual(["40", "40"]);
    expect(counts()).toEqual(["2", "2"]);
    fireEvent.change(selects[0], { target: { value: "any" } });
    expect(selects[1].value).toBe("any");
    expect(counts()).toEqual(["3", "3"]);
    expect(localStorage.getItem("explorer.maxCloud")).toBe("any");
    fireEvent.click(screen.getAllByRole("button", { name: "Download CSV" })[0]);
    expect(download.mock.calls.at(-1)![1]).toBe(
      "date,value,sensor,cloud\n2021-01-01,0.5,LANDSAT_8,5\n2021-01-02,0.5,LANDSAT_8,50\n2021-01-03,0.5,LANDSAT_8,\n",
    );
    download.mockRestore();
  });

  it("a survey's cloud limit is where the select starts", async () => {
    fetchMock.mockResolvedValue(json({ points: [{ ...POINT, cloud: 50 }] }));
    setup(<LandsatNdviCard params={paramsOf("landsat-series", { maxCloud: "any" })} />);
    await screen.findByTestId("series-chart");
    expect((screen.getByLabelText("Maximum scene cloud cover") as HTMLSelectElement).value).toBe("any");
    expect(screen.getByTestId("series-chart").getAttribute("data-points")).toBe("1");
  });

  it("a choice made under one survey limit does not change the select of another limit", async () => {
    fetchMock.mockImplementation(async () => json({ points: [{ ...POINT, cloud: 5 }] }));
    setup(
      <>
        <LandsatNdviCard params={paramsOf("landsat-series", { maxCloud: "20" })} />
        <Sentinel2NdviCard params={paramsOf("sentinel2-series", { maxCloud: "80" })} />
      </>,
    );
    await vi.waitFor(() => expect(screen.getAllByTestId("series-chart")).toHaveLength(2));
    const selects = screen.getAllByLabelText("Maximum scene cloud cover") as HTMLSelectElement[];
    fireEvent.change(selects[0], { target: { value: "any" } });
    expect(selects.map((s) => s.value)).toEqual(["any", "80"]);
  });

  it("the cloud select is disabled when no loaded point has cloud", async () => {
    fetchMock.mockResolvedValue(json({ points: [POINT] }));
    setup(<Sentinel2NdviCard params={paramsOf("sentinel2-series")} />);
    await screen.findByTestId("series-chart");
    expect((screen.getByLabelText("Maximum scene cloud cover") as HTMLSelectElement).disabled).toBe(true);
  });

  it("the standard series cards post exactly plot, start and end", async () => {
    fetchMock.mockResolvedValue(json({ points: [POINT] }));
    setup(<LandsatNdviCard params={paramsOf("landsat-series")} />);
    await screen.findByTestId("series-chart");
    expect(Object.keys(lastRequest().body).sort()).toEqual(["end", "plot", "start"]);
  });

  it("an index entry posts its index and names the title, series and CSV after it", async () => {
    fetchMock.mockImplementation(async () => json({ points: [POINT] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    for (const [Card, type, url, title, file] of [
      [LandsatNdviCard, "landsat-series", "/api/series/landsat", "Landsat NDMI", "demo-landsat-ndmi.csv"],
      [Sentinel2NdviCard, "sentinel2-series", "/api/series/sentinel2", "Sentinel-2 NDMI", "demo-sentinel2-ndmi.csv"],
      [HlsCard, "hls-series", "/api/series/hls", "HLS NDMI", "demo-hls-ndmi.csv"],
    ] as const) {
      fetchMock.mockClear();
      const { unmount } = render(
        <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
          <Card params={paramsOf(type, { index: "NDMI" })} />
        </PlotProvider>,
      );
      expect(screen.getByRole("heading", { name: title })).toBeTruthy();
      const chart = await screen.findByTestId("series-chart");
      expect(chart.getAttribute("data-name")).toBe("NDMI");
      expectPlotPost(url);
      expect(lastRequest().body.index).toBe("NDMI");
      fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
      expect(download.mock.calls.at(-1)![0]).toBe(file);
      unmount();
    }
    download.mockRestore();
  });

  it("a formula entry posts the formula without spaces instead of an index, and names the chart after its name or Custom index", async () => {
    fetchMock.mockImplementation(async () => json({ points: [POINT] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    for (const [Card, type, url, sensor, file] of [
      [LandsatNdviCard, "landsat-series", "/api/series/landsat", "Landsat", "landsat"],
      [Sentinel2NdviCard, "sentinel2-series", "/api/series/sentinel2", "Sentinel-2", "sentinel2"],
      [HlsCard, "hls-series", "/api/series/hls", "HLS", "hls"],
    ] as const) {
      for (const [name, label, csvName] of [["NDRE", "NDRE", "ndre"], [undefined, "Custom index", "custom-index"]] as const) {
        fetchMock.mockClear();
        const { unmount } = render(
          <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
            <Card params={paramsOf(type, { formula: " nir / red ", ...(name && { name }) })} />
          </PlotProvider>,
        );
        expect(screen.getByRole("heading", { name: `${sensor} ${label}` })).toBeTruthy();
        const chart = await screen.findByTestId("series-chart");
        expect(chart.getAttribute("data-name")).toBe(label);
        expectPlotPost(url);
        expect(Object.keys(lastRequest().body).sort()).toEqual(["end", "formula", "plot", "start"]);
        expect(lastRequest().body.formula).toBe("nir/red");
        fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
        expect(download.mock.calls.at(-1)![0]).toBe(`demo-${file}-${csvName}.csv`);
        unmount();
      }
    }
    download.mockRestore();
  });

  it("ModisCard with index EVI posts it and names the title, series and CSV after it", async () => {
    fetchMock.mockResolvedValue(json({ ndvi: [{ date: T0, value: 0.4 }], fires: [] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    setup(<ModisCard params={paramsOf("modis", { index: "EVI" })} />);
    expect(screen.getByRole("heading", { name: "MODIS EVI" })).toBeTruthy();
    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-name")).toBe("MODIS EVI");
    expect(lastRequest().body.index).toBe("EVI");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls.at(-1)![0]).toBe("demo-modis-evi.csv");
    download.mockRestore();
  });

  it("Sentinel1Card posts its band, names the title, series and CSV after it, and a click selects nothing", async () => {
    fetchMock.mockImplementation(async () => json({ points: [{ date: T0, value: -14.2 }, { date: T0 + 86400000 * 12, value: -13.1 }] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    const { unmount } = render(
      <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
        <Sentinel1Card params={paramsOf("sentinel1-series", { collapsed: false })} />
        <Probe />
      </PlotProvider>,
    );
    expect(screen.getByRole("heading", { name: "Sentinel-1 VH (dB)" })).toBeTruthy();
    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-points")).toBe("2");
    expect(chart.getAttribute("data-name")).toBe("Sentinel-1 VH");
    expectPlotPost("/api/series/sentinel1");
    expect(Object.keys(lastRequest().body).sort()).toEqual(["band", "end", "plot", "start"]);
    fireEvent.click(chart);
    expect(screen.getByTestId("scene").textContent).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls.at(-1)![0]).toBe("demo-sentinel1-vh.csv");
    unmount();

    setup(<Sentinel1Card params={paramsOf("sentinel1-series", { collapsed: false, band: "VV" })} />);
    expect(screen.getByRole("heading", { name: "Sentinel-1 VV (dB)" })).toBeTruthy();
    await screen.findByTestId("series-chart");
    expect(lastRequest().body.band).toBe("VV");
    download.mockRestore();
  });

  it("PrecipitationCard posts plot, start and end to /api/series/precipitation and draws bars", async () => {
    fetchMock.mockImplementation(async () => json({ points: [{ date: T0, value: 97 }, { date: Date.UTC(2021, 1, 1), value: 46.6 }] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    setup(<PrecipitationCard params={paramsOf("precipitation", { collapsed: false })} />);
    expect(screen.getByRole("heading", { name: "Rainfall (mm)" })).toBeTruthy();
    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-points")).toBe("2");
    expect(chart.getAttribute("data-bar")).toBe("true");
    expectPlotPost("/api/series/precipitation");
    expect(Object.keys(lastRequest().body).sort()).toEqual(["end", "plot", "start"]);
    fireEvent.click(chart);
    expect(screen.getByTestId("scene").textContent).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls.at(-1)![0]).toBe("demo-rainfall.csv");
    download.mockRestore();
  });

  it("a rainfall card on CHIRPS sends the dataset, names it, puts it in the CSV name and says when it has no data", async () => {
    fetchMock.mockImplementation(async () => json({ points: [] }));
    const download = vi.spyOn(csv, "downloadText").mockImplementation(() => {});
    setup(<PrecipitationCard params={paramsOf("precipitation", { collapsed: false, dataset: "chirps" })} />);
    await screen.findByText(/CHIRPS has no data for this plot/);
    expect(lastRequest().body.dataset).toBe("chirps");
    expect(screen.getByRole("heading").getAttribute("title")).toBe("Monthly rainfall, CHIRPS");
    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(download.mock.calls.at(-1)![0]).toBe("demo-rainfall-chirps.csv");
    download.mockRestore();
  });

  it("Against normal stays disabled under ten years of each month, and on ten years shows the differences", async () => {
    const months = (years: number) => Array.from({ length: years * 12 }, (_, i) => ({ date: Date.UTC(2010, i, 1), value: i % 12 === 0 ? 10 + i / 12 : 50 }));
    fetchMock.mockImplementation(async () => json({ points: months(9) }));
    const { unmount } = render(
      <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
        <PrecipitationCard params={paramsOf("precipitation", { collapsed: false })} />
      </PlotProvider>,
    );
    await screen.findByTestId("series-chart");
    const box = () => screen.getByRole("checkbox", { name: "Against normal" }) as HTMLInputElement;
    expect(box().disabled).toBe(true);
    expect(box().parentElement!.getAttribute("title")).toBe("Against normal needs at least 10 years of each month");
    unmount();
    fetchMock.mockImplementation(async () => json({ points: months(10) }));
    setup(<PrecipitationCard params={paramsOf("precipitation", { collapsed: false, anomaly: true })} />);
    await screen.findByTestId("series-chart");
    expect(box().checked).toBe(true);
    expect(screen.getByTestId("series-chart").getAttribute("data-name")).toBe("Against normal (mm)");
    // A survey's start value is stored apart; off draws the rainfall again.
    fireEvent.click(box());
    expect(localStorage.getItem("explorer.rainAnomaly.survey")).toBe("false");
    expect(screen.getByTestId("series-chart").getAttribute("data-name")).toBe("Rainfall");
  });

  it("ModisCard requests rainfall only while its Rain switch is on, and passes it as bars", async () => {
    const modis = { ndvi: [{ date: T0, value: 0.4 }], fires: [] };
    fetchMock.mockImplementation(async (url: string) => json(url.endsWith("modis") ? modis : { points: [{ date: T0, value: 97 }] }));
    setup(<ModisCard params={paramsOf("modis")} />);
    const chart = await screen.findByTestId("series-chart");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(chart.getAttribute("data-bars")).toBe("");
    fireEvent.click(screen.getByRole("checkbox", { name: "Rain" }));
    await vi.waitFor(() => expect(screen.getByTestId("series-chart").getAttribute("data-bars")).toBe("1"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expectPlotPost("/api/series/precipitation");
    expect(Object.keys(lastRequest().body).sort()).toEqual(["end", "plot", "start"]);
    expect(localStorage.getItem("explorer.rain")).toBe("true");
    fireEvent.click(screen.getByRole("checkbox", { name: "Rain" }));
    expect(screen.getByTestId("series-chart").getAttribute("data-bars")).toBe("");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("the rain overlay follows the MODIS entry's years, and the title shows them", async () => {
    fetchMock.mockImplementation(async (url: string) => json(url.endsWith("modis") ? { ndvi: [{ date: T0, value: 0.4 }], fires: [] } : { points: [] }));
    setup(<ModisCard params={paramsOf("modis", { rainfall: true, startYear: 2015, endYear: 2020 })} />);
    await screen.findByTestId("series-chart");
    const bodies = fetchMock.mock.calls.map(([u, init]) => [u, JSON.parse((init as RequestInit).body as string)]);
    for (const [, body] of bodies) expect([body.start, body.end]).toEqual(["2015-01-01", "2021-01-01"]);
    expect(bodies.map(([u]) => u).sort()).toEqual(["/api/series/modis", "/api/series/precipitation"]);
    expect(screen.getByRole("heading").textContent).toBe("MODIS NDVI 2015–2020");
  });

  it("a chart with one of its years says which in its title", async () => {
    fetchMock.mockImplementation(async () => json({ points: [POINT] }));
    setup(<PrecipitationCard params={paramsOf("precipitation", { collapsed: false, startYear: 2015 })} />);
    expect(screen.getByRole("heading").textContent).toBe("Rainfall (mm) from 2015");
  });

  it("a survey's rainfall starts the Rain switch on, and a failed rainfall request leaves the MODIS chart", async () => {
    fetchMock.mockImplementation(async (url: string) => (url.endsWith("modis") ? json({ ndvi: [{ date: T0, value: 0.4 }], fires: [] }) : json(BUSY, 500)));
    setup(<ModisCard params={paramsOf("modis", { rainfall: true })} />);
    expect((screen.getByRole("checkbox", { name: "Rain" }) as HTMLInputElement).checked).toBe(true);
    await screen.findByText("Rainfall unavailable");
    expect(screen.getByTestId("series-chart").getAttribute("data-bars")).toBe("");
    expect(fetchMock.mock.calls.map(([u]) => u).sort()).toEqual(["/api/series/modis", "/api/series/precipitation"]);
    // The survey's start value is stored apart from the standard one.
    fireEvent.click(screen.getByRole("checkbox", { name: "Rain" }));
    expect(localStorage.getItem("explorer.rain.survey")).toBe("false");
    expect(localStorage.getItem("explorer.rain")).toBeNull();
  });

  it("a collapsed card requests nothing until Show chart is pressed, then loads as usual", async () => {
    fetchMock.mockImplementation(async (url: string) => json(url.endsWith("modis") ? { ndvi: [POINT], fires: [] } : { points: [POINT] }));
    for (const [Card, type] of [[LandsatNdviCard, "landsat-series"], [Sentinel2NdviCard, "sentinel2-series"], [HlsCard, "hls-series"], [ModisCard, "modis"], [Sentinel1Card, "sentinel1-series"], [PrecipitationCard, "precipitation"]] as const) {
      fetchMock.mockClear();
      const { unmount } = render(
        <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
          <Card params={paramsOf(type, { collapsed: true })} />
        </PlotProvider>,
      );
      expect(screen.getByRole("heading")).toBeTruthy();
      expect(fetchMock).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Show chart" }));
      await screen.findByTestId("series-chart");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      unmount();
    }
  });

  it("shows the error and a Retry button on a retryable error, and Retry re-fetches", async () => {
    fetchMock.mockResolvedValueOnce(json(BUSY, 500)).mockResolvedValueOnce(json({ points: [POINT] }));
    setup(<LandsatNdviCard params={paramsOf("landsat-series")} />);

    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.getByText(/busy/)).toBeTruthy();
    expect(screen.queryByTestId("series-chart")).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(retry);
    const chart = await screen.findByTestId("series-chart");
    expect(chart.getAttribute("data-points")).toBe("1");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  });
});

describe("folding a card", () => {
  const cfg = resolveConfig(undefined, 2026);
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("keeps its data and unfolds without a new request; the choice is stored and holds, without a request, on the next plot", async () => {
    fetchMock.mockImplementation(async (url: string) => json(url.endsWith("modis") ? { ndvi: [POINT], fires: [] } : { points: [POINT] }));
    const cards = [[LandsatNdviCard, 0, "landsat-series"], [Sentinel2NdviCard, 1, "sentinel2-series"], [ModisCard, 3, "modis"]] as const;
    for (const [Card, index, type] of cards) {
      fetchMock.mockClear();
      const { unmount } = render(
        <PlotProvider params={params} config={cfg}>
          <Card params={cfg.charts[index].params} index={index} />
        </PlotProvider>,
      );
      await screen.findByTestId("series-chart");
      const fold = screen.getByRole("button", { name: "Fold chart" });
      expect(fold.getAttribute("aria-expanded")).toBe("true");
      fireEvent.click(fold);
      expect(screen.queryByTestId("series-chart")).toBeNull();
      expect(screen.getByRole("heading")).toBeTruthy();
      expect(JSON.parse(localStorage.getItem(foldsKey(cfg.charts))!)[`${index}:${type}`]).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Show chart" }));
      // At once, from the data it kept.
      expect(screen.getByTestId("series-chart")).toBeTruthy();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("button", { name: "Fold chart" }));
      unmount();

      fetchMock.mockClear();
      const next = render(
        <PlotProvider params={params} config={cfg}>
          <Card params={cfg.charts[index].params} index={index} />
        </PlotProvider>,
      );
      expect(screen.getByRole("heading")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Show chart" }).getAttribute("aria-expanded")).toBe("false");
      expect(fetchMock).not.toHaveBeenCalled();
      next.unmount();
    }
  });

  it("a stored choice unfolds a chart the configuration collapses, and does not reach another configuration", async () => {
    fetchMock.mockImplementation(async () => json({ points: [POINT] }));
    localStorage.setItem(foldsKey(cfg.charts), JSON.stringify({ "5:precipitation": true }));
    const first = render(
      <PlotProvider params={params} config={cfg}>
        <PrecipitationCard params={cfg.charts[5].params} index={5} />
      </PlotProvider>,
    );
    await screen.findByTestId("series-chart");
    first.unmount();
    fetchMock.mockClear();
    const other = resolveConfig(
      JSON.stringify({ v: 1, charts: [{ type: "landsat-series" }, { type: "sentinel2-series" }, { type: "ccdc" }, { type: "modis" }, { type: "sentinel1-series", collapsed: true }, { type: "precipitation", collapsed: true }, { type: "ccdc", band: "NDVI" }] }),
      2026,
    );
    render(
      <PlotProvider params={params} config={other}>
        <PrecipitationCard params={other.charts[5].params} index={5} />
      </PlotProvider>,
    );
    expect(screen.getByRole("button", { name: "Show chart" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("the summary above the charts", () => {
  const cfg = resolveConfig(undefined, 2026);
  /** One observation on 1 July of each year from `from`. */
  const yearly = (values: number[], from: number): Point[] => values.map((value, i) => ({ date: Date.UTC(from + i, 6, 1), value }));
  const STEP = yearly([...Array(8).fill(0.8), ...Array(8).fill(0.2)], 2005);
  const RISE = yearly([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], 2016);
  const FLAT = yearly([0.5, 0.6, 0.5, 0.6, 0.5, 0.6, 0.5, 0.6, 0.5, 0.6], 2010);
  const FEW = yearly([0.5, 0.6, 0.5, 0.6, 0.5], 2020);
  const NEVER = () => new Promise<Response>(() => {});
  const lines = () => screen.queryAllByRole("listitem").map((li) => li.textContent);

  /** The summary with the configuration's Landsat and Sentinel-2 cards, each answered by its function. */
  function show(landsat: () => Promise<Response>, sentinel2: () => Promise<Response>, config = cfg) {
    fetchMock.mockImplementation((url: string) => (url.endsWith("landsat") ? landsat() : sentinel2()));
    return render(
      <PlotProvider params={params} config={config}>
        <Summary />
        {config.charts.map((c, i) => {
          const Card = c.type === "landsat-series" ? LandsatNdviCard : c.type === "sentinel2-series" ? Sentinel2NdviCard : undefined;
          return (
            Card && (
              <div key={i} id={`chart-${i}`}>
                <Card params={c.params} index={i} />
              </div>
            )
          );
        })}
      </PlotProvider>,
    );
  }

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("has a line per open Landsat/Sentinel-2 chart from the first render, loading until the series arrive", () => {
    render(
      <PlotProvider params={params} config={cfg}>
        <Summary />
      </PlotProvider>,
    );
    expect(lines()).toEqual(["Landsat NDVI: loading…", "Sentinel-2 NDVI: loading…"]);
  });

  it("has a line for an HLS chart too", () => {
    render(
      <PlotProvider params={params} config={resolveConfig(JSON.stringify({ v: 1, charts: [{ type: "hls-series", index: "NBR" }] }), 2026)}>
        <Summary />
      </PlotProvider>,
    );
    expect(lines()).toEqual(["HLS NBR: loading…"]);
  });

  it("reads the trend, the change year only when significant, and the last image's date", async () => {
    const first = show(async () => json({ points: STEP }), async () => json({ points: RISE }));
    await vi.waitFor(() =>
      expect(lines()).toEqual(["Landsat NDVI: significant decrease · change in 2013 · last image 2020-07-01", "Sentinel-2 NDVI: significant increase · last image 2025-07-01"]),
    );
    expect(screen.getByText("significant decrease").className).toBe("summary-significant");
    first.unmount();
    show(async () => json({ points: FLAT }), async () => json({ points: FEW }));
    await vi.waitFor(() =>
      expect(lines()).toEqual(["Landsat NDVI: no significant trend · last image 2019-07-01", "Sentinel-2 NDVI: too few years for a trend · last image 2024-07-01"]),
    );
    expect(screen.getByText("no significant trend").className).toBe("");
  });

  it("follows the card's cloud filter", async () => {
    const cloudy = { date: Date.UTC(2026, 0, 1), value: 0.1, cloud: 90 };
    show(async () => json({ points: [...RISE, cloudy] }), async () => json({ points: RISE }));
    await vi.waitFor(() => expect(lines()[0]).toBe("Landsat NDVI: significant increase · last image 2025-07-01"));
    fireEvent.change(screen.getAllByRole("combobox", { name: "Maximum scene cloud cover" })[0], { target: { value: "any" } });
    await vi.waitFor(() => expect(lines()[0]).toBe("Landsat NDVI: significant increase · last image 2026-01-01"));
  });

  it("shows nothing for a failed or folded card, and scrolls to a card from its line", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show(async () => json({ error: { code: "bad_plot", message: "no", retryable: false } }, 400), async () => json({ points: RISE }));
    await vi.waitFor(() => expect(lines()).toEqual(["Sentinel-2 NDVI: significant increase · last image 2025-07-01"]));
    fireEvent.click(screen.getByRole("button", { name: /^Sentinel-2 NDVI:/ }));
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll.mock.contexts[0]).toBe(document.getElementById("chart-1"));
    fireEvent.click(screen.getAllByRole("button", { name: "Fold chart" })[1]);
    expect(lines()).toEqual([]);
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it("leaves no line loading for a card that is gone, as after a crash", () => {
    fetchMock.mockImplementation(NEVER);
    const page = (card: boolean) => (
      <PlotProvider params={params} config={cfg}>
        <Summary />
        {card && <LandsatNdviCard params={cfg.charts[0].params} index={0} />}
      </PlotProvider>
    );
    const { rerender } = render(page(true));
    expect(lines()[0]).toBe("Landsat NDVI: loading…");
    rerender(page(false));
    expect(lines()).toEqual(["Sentinel-2 NDVI: loading…"]);
  });

  it("has no line, and no request, for a chart the configuration collapses", () => {
    const collapsed = resolveConfig(JSON.stringify({ v: 1, charts: [{ type: "landsat-series", collapsed: true }, { type: "sentinel2-series" }] }), 2026);
    show(NEVER, NEVER, collapsed);
    expect(lines()).toEqual(["Sentinel-2 NDVI: loading…"]);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual(["/api/series/sentinel2"]);
  });
});
