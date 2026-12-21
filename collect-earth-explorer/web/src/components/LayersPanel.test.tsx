import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import LayersPanel from "./LayersPanel";
import { LAST_12_MONTHS, PlotProvider, usePlot } from "../state/PlotContext";
import type { PlotParams } from "../lib/urlParams";
import { resolveConfig } from "../lib/config";

const params: PlotParams = {
  plot: { type: "Polygon", coordinates: [[[30, -2], [31, -2], [31, -3], [30, -3], [30, -2]]] },
  start: "2000-01-01",
  end: "2025-06-15",
  plotId: "demo",
};

const SCENE = { sensor: "landsat" as const, timeStart: 1700000000000, label: "Landsat 8 2023-11-14" };

/** Shows the committed landsat year and lets the test set a scene through the context. */
function Probe() {
  const p = usePlot();
  return (
    <>
      {/* The standard configuration's Landsat entry is at position 1. */}
      <span data-testid="year">{p.yearOf(1)}</span>
      <span data-testid="s2-year">{p.yearOf(0)}</span>
      <span data-testid="right-year">{p.rightYearOf(1)}</span>
      <span data-testid="active-layer">{p.activeLayer}</span>
      <span data-testid="compare-layer">{p.compareLayer}</span>
      <button onClick={() => p.setScene(SCENE)}>set scene</button>
    </>
  );
}

function setup(configText?: string) {
  render(
    <PlotProvider params={params} config={resolveConfig(configText, 2026)}>
      <LayersPanel />
      <Probe />
    </PlotProvider>,
  );
}

const radio = (name: RegExp) => screen.getByRole("radio", { name }) as HTMLInputElement;
// Only the chosen row has a slider: in the standard configuration Sentinel-2's, Landsat's or Sentinel-1's.
const slider = () => screen.getByRole("slider", { name: "Landsat year" }) as HTMLInputElement;
const s2Slider = () => screen.getByRole("slider", { name: "Sentinel-2 year" }) as HTMLInputElement;
const s2Year = () => screen.getByTestId("s2-year").textContent;
const bands = (name: string) => screen.getByRole("combobox", { name: `${name} bands` }) as HTMLSelectElement;
const committedYear = () => Number(screen.getByTestId("year").textContent);
const rightYear = () => screen.getByTestId("right-year").textContent;
const activeLayer = () => screen.getByTestId("active-layer").textContent;
const compareCheckbox = () => screen.getByRole("checkbox", { name: "Compare two images" }) as HTMLInputElement;
const compareLayer = () => screen.getByTestId("compare-layer").textContent;
const tabs = () => screen.queryByRole("group", { name: "Side to change" });
const leftTab = () => screen.getByRole("button", { name: /^Left:/ });
const rightTab = () => screen.getByRole("button", { name: /^Right:/ });
const toggleButton = () => screen.getByRole("button", { name: "Layers" });
const swapButton = () => screen.getByRole("button", { name: "Swap sides" }) as HTMLButtonElement;

/**
 * jsdom has no `window.matchMedia`. This controllable fake answers the narrow-screen
 * query with `narrow` and lets a test flip it, as a window resize would.
 */
type Listener = (e: { matches: boolean }) => void;
const media = { narrow: false, query: "", listeners: [] as Listener[] };
function stubMatchMedia(narrow: boolean) {
  media.narrow = narrow;
  media.listeners = [];
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => {
      media.query = query;
      return {
        get matches() {
          return media.narrow;
        },
        media: query,
        addEventListener: (_type: "change", l: Listener) => media.listeners.push(l),
        removeEventListener: (_type: "change", l: Listener) => {
          media.listeners = media.listeners.filter((x) => x !== l);
        },
      };
    }),
  );
}
function resizeTo(narrow: boolean) {
  media.narrow = narrow;
  act(() => media.listeners.forEach((l) => l({ matches: narrow })));
}

describe("LayersPanel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubMatchMedia(false);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders five radios with Sentinel-2 checked, the Scene radio disabled and Basemap only last; only the chosen row has a slider", () => {
    setup();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    expect(radio(/Sentinel-2/).checked).toBe(true);
    expect(radio(/Landsat 2024/).checked).toBe(false);
    expect(radio(/Scene/).disabled).toBe(true);
    expect(screen.getAllByRole("radio").at(-1)).toBe(radio(/^Basemap only$/));
    expect(radio(/Basemap only/).disabled).toBe(false);
    expect(screen.getAllByRole("slider")).toEqual([s2Slider()]);
    fireEvent.click(radio(/Landsat 2024/));
    expect(screen.getAllByRole("slider")).toEqual([slider()]);
    expect(slider().min).toBe("2000");
    expect(slider().max).toBe("2025");
    expect(slider().value).toBe("2024");
  });

  it("moving the slider updates the label immediately and commits the year after 400 ms", () => {
    setup();
    fireEvent.click(radio(/Landsat 2024/));
    fireEvent.change(slider(), { target: { value: "2010" } });
    // Only the label follows the drag; the year is committed later.
    expect(radio(/Landsat 2010/).checked).toBe(true);
    expect(committedYear()).toBe(2024);

    act(() => vi.advanceTimersByTime(399));
    expect(committedYear()).toBe(2024);
    act(() => vi.advanceTimersByTime(1));
    expect(committedYear()).toBe(2010);
    expect(radio(/Landsat 2010/).checked).toBe(true);
    expect(activeLayer()).toBe("1");
  });

  it("two quick slider changes commit only once, with the last value", () => {
    setup();
    fireEvent.click(radio(/Landsat 2024/));
    fireEvent.change(slider(), { target: { value: "2005" } });
    act(() => vi.advanceTimersByTime(100));
    fireEvent.change(slider(), { target: { value: "2010" } });
    expect(radio(/Landsat 2010/)).toBeTruthy();

    // 400 ms after the first change: the 2005 commit must have been cancelled.
    act(() => vi.advanceTimersByTime(300));
    expect(committedYear()).toBe(2024);
    // 400 ms after the second change: 2010 is committed.
    act(() => vi.advanceTimersByTime(100));
    expect(committedYear()).toBe(2010);
  });

  it("clicking the Landsat radio selects the layer with the committed year, without a pending commit", () => {
    setup();
    fireEvent.click(radio(/Landsat 2024/));
    expect(radio(/Landsat 2024/).checked).toBe(true);
    expect(committedYear()).toBe(2024);
    // Nothing is pending: idle time changes neither the year nor the layer.
    act(() => vi.advanceTimersByTime(1000));
    expect(committedYear()).toBe(2024);
    expect(radio(/Landsat 2024/).checked).toBe(true);
  });

  it("does not switch to Landsat on its own when the slider is untouched", () => {
    setup();
    act(() => vi.advanceTimersByTime(1000));
    expect(radio(/Sentinel-2/).checked).toBe(true);
    expect(radio(/Landsat 2024/).checked).toBe(false);
  });

  it("enables the Scene radio and shows the scene label once a scene is set", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "set scene" }));
    const sceneRadio = radio(/Scene: Landsat 8 2023-11-14/);
    expect(sceneRadio.disabled).toBe(false);
    expect(sceneRadio.checked).toBe(true);
  });

  it("puts Compare two images first; ticking shows the two tabs naming each side's image, Right open, and no layer select", () => {
    setup();
    expect(screen.getAllByRole("checkbox")).toEqual([compareCheckbox()]);
    expect(compareCheckbox().checked).toBe(false);
    expect(tabs()).toBeNull();
    fireEvent.click(compareCheckbox());
    expect(tabs()).toBeTruthy();
    // The active Sentinel-2 entry against itself at the last full year before the last 12 months (the plot ends in 2025).
    expect(leftTab().textContent).toBe("Left: Sentinel-2, last 12 months");
    expect(rightTab().textContent).toBe("Right: Sentinel-2 2024");
    expect(rightTab().getAttribute("aria-pressed")).toBe("true");
    expect(leftTab().getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByRole("combobox", { name: "Compare layer" })).toBeNull();
    // The list shows the right side.
    expect(radio(/Sentinel-2 2024/).checked).toBe(true);
    expect(s2Slider().value).toBe("2024");
    fireEvent.click(compareCheckbox());
    expect(tabs()).toBeNull();
    expect(radio(/Sentinel-2, last 12 months/).checked).toBe(true);
  });

  it("with Right open the radios and the slider change only the right, its tab following; the Left tab then changes only the left", () => {
    setup();
    fireEvent.click(compareCheckbox());
    fireEvent.click(radio(/Landsat 2024/));
    expect([activeLayer(), compareLayer()]).toEqual(["0", "1"]);
    expect(rightTab().textContent).toBe("Right: Landsat 2024");
    expect(screen.getAllByRole("slider")).toEqual([slider()]);
    fireEvent.change(slider(), { target: { value: "2010" } });
    expect(radio(/Landsat 2010/).checked).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    expect(rightYear()).toBe("2010");
    expect(committedYear()).toBe(2024);
    expect(rightTab().textContent).toBe("Right: Landsat 2010");
    expect(leftTab().textContent).toBe("Left: Sentinel-2, last 12 months");

    fireEvent.click(leftTab());
    expect(leftTab().getAttribute("aria-pressed")).toBe("true");
    expect(radio(/Sentinel-2, last 12 months/).checked).toBe(true);
    // The left's own Landsat year.
    expect(radio(/Landsat 2024/).checked).toBe(false);
    fireEvent.click(radio(/Sentinel-1/));
    fireEvent.change(screen.getByRole("slider", { name: "Sentinel-1 year" }), { target: { value: "2019" } });
    act(() => vi.advanceTimersByTime(400));
    expect([activeLayer(), compareLayer()]).toEqual(["2", "1"]);
    expect(leftTab().textContent).toBe("Left: Sentinel-1 2019");
    expect(rightTab().textContent).toBe("Right: Landsat 2010");
  });

  it("a year still pending when the other tab opens is committed at once to its own side", () => {
    setup();
    fireEvent.click(compareCheckbox());
    fireEvent.change(s2Slider(), { target: { value: "2019" } });
    fireEvent.click(leftTab());
    expect(rightTab().textContent).toBe("Right: Sentinel-2 2019");
    expect(s2Year()).toBe(LAST_12_MONTHS);
    expect(s2Slider().value).toBe("2026");
    act(() => vi.advanceTimersByTime(1000));
    expect(rightTab().textContent).toBe("Right: Sentinel-2 2019");
    expect(s2Year()).toBe(LAST_12_MONTHS);
  });

  it("ticking on a fixed window keeps the right's layer", () => {
    setup(JSON.stringify({ v: 1, layers: [{ type: "sentinel2", start: "2022-01-01", end: "2022-07-01" }, { type: "landsat" }] }));
    fireEvent.click(compareCheckbox());
    expect(rightTab().textContent).toBe("Right: Landsat 2024");
  });

  it("ticking on the scene leaves the right empty until a chart click fills it", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "set scene" }));
    fireEvent.click(compareCheckbox());
    expect(leftTab().textContent).toBe("Left: Landsat 8 2023-11-14");
    expect(rightTab().textContent).toBe("Right: No scene yet");
    expect(radio(/Scene/).disabled).toBe(true);
    expect(swapButton().disabled).toBe(true);
    // Difference points at the Scene row's instruction rather than repeating it.
    const difference = screen.getByRole("checkbox", { name: /Difference/ }) as HTMLInputElement;
    expect(document.getElementById(difference.getAttribute("aria-describedby")!)!.textContent).toBe("Click a point on a chart to show its image here.");
    expect(screen.queryByText("No scene selected.")).toBeNull();
    // shown from the left, which has its scene, there is no hint to point at: the panel's own note says why
    fireEvent.click(leftTab());
    expect(document.getElementById(difference.getAttribute("aria-describedby")!)?.textContent).toBe("No scene selected.");
    fireEvent.click(rightTab());
    fireEvent.click(screen.getByRole("button", { name: "set scene" }));
    expect(rightTab().textContent).toBe("Right: Landsat 8 2023-11-14");
    expect(radio(/Scene: Landsat 8/).checked).toBe(true);
    expect(swapButton().disabled).toBe(false);
  });

  it("the chosen scene row has the scenes' band selector, remembered for every scene", () => {
    setup();
    expect(screen.queryByRole("combobox", { name: "Scene bands" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "set scene" }));
    const select = bands("Scene");
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["false-colour", "true-colour"]);
    expect(select.title).toBe("False colour (forest shows orange, bare soil green)");
    fireEvent.change(select, { target: { value: "true-colour" } });
    expect(bands("Scene").value).toBe("true-colour");
    expect(localStorage.getItem("explorer.sceneBands")).toBe("true-colour");
  });

  it("Basemap only leaves no slider; on the right its tab names it, Difference says why it is off, and Swap puts it on the left", () => {
    setup();
    fireEvent.click(radio(/Basemap only/));
    expect(radio(/Basemap only/).checked).toBe(true);
    expect(screen.queryByRole("slider")).toBeNull();
    fireEvent.click(radio(/Sentinel-2/));
    fireEvent.click(compareCheckbox());
    fireEvent.click(radio(/Basemap only/));
    expect(rightTab().textContent).toBe("Right: Basemap only");
    const difference = screen.getByRole("checkbox", { name: /Difference/ }) as HTMLInputElement;
    expect(difference.disabled).toBe(true);
    expect(document.getElementById(difference.getAttribute("aria-describedby")!)!.textContent).toBe("Not available for the basemap");
    expect(swapButton().disabled).toBe(false);
    fireEvent.click(swapButton());
    expect(leftTab().textContent).toBe("Left: Basemap only");
    expect(activeLayer()).toBe("base");
  });

  it("the swap button between the tabs exchanges the two sides", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Swap sides" })).toBeNull();
    fireEvent.click(radio(/Landsat/));
    fireEvent.click(compareCheckbox());
    fireEvent.click(radio(/Sentinel-1/));
    fireEvent.click(swapButton());
    expect([activeLayer(), compareLayer()]).toEqual(["2", "1"]);
    expect(leftTab().textContent).toBe("Left: Sentinel-1 2024");
    expect(rightTab().textContent).toBe("Right: Landsat 2024");
  });

  it("offers Difference while comparing, disabled with its reason as text for radar, the same image and two sensors, with a loss-to-gain legend when ticked", () => {
    setup();
    const difference = () => screen.queryByRole("checkbox", { name: /Difference \(NDVI change\)/ }) as HTMLInputElement | null;
    const reason = () => document.getElementById(difference()!.getAttribute("aria-describedby") ?? "")?.textContent;
    expect(difference()).toBeNull();
    fireEvent.click(compareCheckbox());
    // Sentinel-2 against itself at another year.
    expect(difference()!.disabled).toBe(false);
    expect(reason()).toBeUndefined();
    // The right at the left's year: the same image.
    fireEvent.change(s2Slider(), { target: { value: "2026" } });
    act(() => vi.advanceTimersByTime(400));
    expect(difference()!.disabled).toBe(true);
    expect(reason()).toBe("Both sides show the same image");
    expect(screen.getByText("Both sides show the same image").className).toBe("layer-note");
    // Sentinel-2 on the left, Landsat on the right: their NDVI differ systematically.
    fireEvent.click(radio(/Landsat/));
    expect(reason()).toBe("Only between two images of the same sensor");

    // A Landsat scene on the left, the Landsat layer on the right.
    fireEvent.click(leftTab());
    fireEvent.click(screen.getByRole("button", { name: "set scene" }));
    expect([activeLayer(), compareLayer()]).toEqual(["scene", "1"]);
    expect(difference()!.disabled).toBe(false);
    expect(screen.queryByText("loss")).toBeNull();
    fireEvent.click(difference()!);
    expect(difference()!.checked).toBe(true);
    expect(screen.getByText("loss")).toBeTruthy();
    expect(screen.getByText("gain")).toBeTruthy();

    // Sentinel-1 on the right: radar has no NDVI.
    fireEvent.click(rightTab());
    fireEvent.click(radio(/Sentinel-1/));
    expect(difference()!.disabled).toBe(true);
    expect(difference()!.checked).toBe(false);
    expect(reason()).toBe("Not available for radar");
    expect(screen.queryByText("loss")).toBeNull();
  });

  it("goes back to changing the left once Compare is unticked", () => {
    setup();
    fireEvent.click(compareCheckbox());
    fireEvent.click(compareCheckbox());
    fireEvent.click(radio(/Landsat/));
    fireEvent.change(slider(), { target: { value: "2010" } });
    act(() => vi.advanceTimersByTime(400));
    expect(committedYear()).toBe(2010);
    expect(activeLayer()).toBe("1");
    expect(compareLayer()).toBe("0");
  });

  describe("built from the configuration", () => {
    const doc = (layers: object[]) => JSON.stringify({ v: 1, layers });
    const radioNames = () => screen.getAllByRole("radio").map((r) => r.parentElement!.textContent);

    it("lists the entries in the document's order, then the scene and the basemap", () => {
      setup(doc([{ type: "landsat" }, { type: "sentinel2" }]));
      expect(radioNames()).toEqual(["Landsat 2024", "Sentinel-2, last 12 months", "Scene", "Basemap only"]);
      expect(radio(/Landsat 2024/).checked).toBe(true);
      fireEvent.click(compareCheckbox());
      // The active Landsat entry on the right too, at the year before its own.
      expect(rightTab().textContent).toBe("Right: Landsat 2023");
      expect(radioNames()).toEqual(["Landsat 2023", "Sentinel-2, last 12 months", "Scene", "Basemap only"]);
    });

    it("uses an entry's label, keeping the year after a Landsat label", () => {
      setup(doc([{ type: "sentinel2", label: "Recent imagery" }, { type: "landsat", label: "Landsat yearly" }]));
      expect(radioNames()).toEqual(["Recent imagery", "Landsat yearly 2024", "Scene", "Basemap only"]);
      fireEvent.click(radio(/Landsat yearly/));
      expect(screen.getByRole("slider", { name: "Landsat yearly year" })).toBeTruthy();
    });

    it("labels an unlabelled Sentinel-2 entry with its dates when it has them", () => {
      setup(doc([{ type: "sentinel2", start: "2022-01-01", end: "2022-07-01" }, { type: "sentinel2" }]));
      expect(radioNames()).toEqual(["Sentinel-2 2022-01-01 to 2022-07-01", "Sentinel-2, last 12 months", "Scene", "Basemap only"]);
    });

    it("gives each Landsat entry its own year, the slider on the chosen one", () => {
      setup(doc([{ type: "landsat", label: "A" }, { type: "landsat", label: "B", year: 2000 }]));
      const only = () => screen.getByRole("slider") as HTMLInputElement;
      expect([only().getAttribute("aria-label"), only().value]).toEqual(["A year", "2024"]);
      fireEvent.click(radio(/B 2000/));
      expect([only().getAttribute("aria-label"), only().value]).toEqual(["B year", "2000"]);
      fireEvent.change(only(), { target: { value: "2005" } });
      expect(radioNames()).toEqual(["A 2024", "B 2005", "Scene", "Basemap only"]);
      act(() => vi.advanceTimersByTime(400));
      expect(committedYear()).toBe(2005);
      fireEvent.click(radio(/A 2024/));
      expect(only().value).toBe("2024");
    });

    it("limits a slider to the entry's years", () => {
      setup(doc([{ type: "landsat", years: [2000, 2010] }]));
      expect(slider().min).toBe("2000");
      expect(slider().max).toBe("2010");
      expect(slider().value).toBe("2010");
    });

    it("shows no slider for an entry of a single year", () => {
      setup(doc([{ type: "landsat", years: [2015, 2015] }]));
      expect(radio(/Landsat 2015/)).toBeTruthy();
      expect(screen.queryByRole("slider")).toBeNull();
    });
  });

  describe("Sentinel-2 year slider", () => {
    it("offers the years from 2016 to the plot's end year and a last stop for the last 12 months, where it starts", () => {
      setup();
      expect(s2Slider().min).toBe("2016");
      expect(s2Slider().max).toBe("2026");
      expect(s2Slider().value).toBe("2026");
      expect(s2Slider().getAttribute("aria-valuetext")).toBe("Last 12 months");
      expect(radio(/Sentinel-2/).parentElement!.textContent).toBe("Sentinel-2, last 12 months");
      expect(s2Year()).toBe(LAST_12_MONTHS);
    });

    it("labels a year at once, commits it after 400 ms, and returns to the last 12 months", () => {
      setup();
      fireEvent.change(s2Slider(), { target: { value: "2020" } });
      expect(radio(/Sentinel-2 2020/).checked).toBe(true);
      act(() => vi.advanceTimersByTime(399));
      expect(s2Year()).toBe(LAST_12_MONTHS);
      act(() => vi.advanceTimersByTime(1));
      expect(s2Year()).toBe("2020");
      expect(activeLayer()).toBe("0");
      fireEvent.change(s2Slider(), { target: { value: "2026" } });
      expect(radio(/Sentinel-2, last 12 months/)).toBeTruthy();
      act(() => vi.advanceTimersByTime(400));
      expect(s2Year()).toBe(LAST_12_MONTHS);
    });

    it("puts the year after a label, starts at the entry's year, limits the stops to its years, and has no slider for a fixed window", () => {
      setup(JSON.stringify({ v: 1, layers: [
        { type: "sentinel2", label: "A", year: 2019 },
        { type: "sentinel2", label: "B", years: [2018, 2020] },
        { type: "sentinel2", start: "2022-01-01", end: "2022-07-01" },
      ] }));
      const only = () => screen.getByRole("slider") as HTMLInputElement;
      expect(only().value).toBe("2019");
      expect(radio(/^A 2019$/)).toBeTruthy();
      expect(radio(/^B$/)).toBeTruthy();
      fireEvent.click(radio(/^B$/));
      expect([only().min, only().max, only().value]).toEqual(["2018", "2021", "2021"]);
      fireEvent.change(only(), { target: { value: "2018" } });
      expect(radio(/^B 2018$/)).toBeTruthy();
      act(() => vi.advanceTimersByTime(400));
      expect(radio(/^B 2018$/).checked).toBe(true);
      fireEvent.click(radio(/2022-01-01/));
      expect(screen.queryByRole("slider")).toBeNull();
    });
  });

  describe("band selector", () => {
    it("shows only on the chosen row, with the catalogue's choices from the entry's bands and what they show as its tooltip", () => {
      setup(JSON.stringify({ v: 1, layers: [{ type: "sentinel2", bands: "true-colour" }, { type: "landsat" }] }));
      expect(Array.from(bands("Sentinel-2").options).map((o) => [o.value, o.textContent])).toEqual([
        ["false-colour", "False colour"],
        ["true-colour", "True colour"],
      ]);
      expect(bands("Sentinel-2").value).toBe("true-colour");
      expect(bands("Sentinel-2").title).toBe("True colour (as the eye sees it)");
      expect(screen.queryByRole("combobox", { name: "Landsat bands" })).toBeNull();
      fireEvent.click(radio(/^Landsat/));
      expect(bands("Landsat").value).toBe("false-colour");
      expect(screen.queryByRole("combobox", { name: "Sentinel-2 bands" })).toBeNull();
    });

    it("a Sentinel-1 row is named Sentinel-1 <year>, offers its radar bands as VV and VH, and its slider starts in 2015", () => {
      setup(JSON.stringify({ v: 1, layers: [{ type: "sentinel1", bands: "vh" }] }));
      expect(radio(/^Sentinel-1 2024$/)).toBeTruthy();
      expect(Array.from(bands("Sentinel-1").options).map((o) => [o.value, o.textContent])).toEqual([
        ["false-colour", "False colour"],
        ["vv", "VV"],
        ["vh", "VH"],
      ]);
      expect(bands("Sentinel-1").value).toBe("vh");
      expect(bands("Sentinel-1").title).toBe("VH radar (bright on forest and dense vegetation)");
      fireEvent.change(bands("Sentinel-1"), { target: { value: "false-colour" } });
      expect(bands("Sentinel-1").title).toMatch(/^False colour radar \(VV red/);
      const s1Slider = screen.getByRole("slider", { name: "Sentinel-1 year" }) as HTMLInputElement;
      expect([s1Slider.min, s1Slider.max]).toEqual(["2015", "2025"]);
    });

    it("changing it keeps the active layer and leaves the other rows' bands alone", () => {
      setup(JSON.stringify({ v: 1, layers: [{ type: "landsat", label: "A" }, { type: "landsat", label: "B" }] }));
      fireEvent.click(radio(/^B [0-9]{4}$/));
      fireEvent.change(bands("B"), { target: { value: "true-colour" } });
      expect(bands("B").value).toBe("true-colour");
      expect(activeLayer()).toBe("1");
      fireEvent.click(radio(/^A [0-9]{4}$/));
      expect(bands("A").value).toBe("false-colour");
    });
  });

  describe("collapsing", () => {
    it("subscribes to the 900 px media query", () => {
      setup();
      expect(media.query).toBe("(max-width: 900px)");
      expect(media.listeners).toHaveLength(1);
    });

    it("starts collapsed on a narrow screen, showing only the Layers button, and the button opens and closes it", () => {
      stubMatchMedia(true);
      setup();
      expect(toggleButton().getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("radio")).toBeNull();
      expect(screen.queryByRole("slider")).toBeNull();

      fireEvent.click(toggleButton());
      expect(toggleButton().getAttribute("aria-expanded")).toBe("true");
      expect(screen.getAllByRole("radio")).toHaveLength(5);
      expect(radio(/Sentinel-2/).checked).toBe(true);

      fireEvent.click(toggleButton());
      expect(toggleButton().getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("radio")).toBeNull();
    });

    it("keeps the context state while collapsed, committing a year still pending when it folds", () => {
      stubMatchMedia(true);
      setup();
      fireEvent.click(toggleButton());
      fireEvent.click(radio(/Landsat/));
      fireEvent.change(slider(), { target: { value: "2010" } });
      fireEvent.click(toggleButton());
      expect(committedYear()).toBe(2010);
      fireEvent.click(toggleButton());
      fireEvent.click(compareCheckbox());
      fireEvent.click(leftTab());
      fireEvent.click(toggleButton());
      expect(screen.queryByRole("checkbox")).toBeNull();
      expect(committedYear()).toBe(2010);
      fireEvent.click(toggleButton());
      expect(compareCheckbox().checked).toBe(true);
      expect(radio(/Landsat 2010/).checked).toBe(true);
    });

    it("starts open on a wide screen, and its title collapses and reopens it", () => {
      setup();
      expect(toggleButton().getAttribute("aria-expanded")).toBe("true");
      expect(screen.getAllByRole("radio")).toHaveLength(5);
      fireEvent.click(toggleButton());
      expect(toggleButton().getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("radio")).toBeNull();
      expect(localStorage.getItem("explorer.layers")).toBe("false");
      fireEvent.click(toggleButton());
      expect(screen.getAllByRole("radio")).toHaveLength(5);
    });

    it("remembers the choice for the next plot (the page reloads per plot)", () => {
      const { unmount } = render(
        <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
          <LayersPanel />
        </PlotProvider>,
      );
      fireEvent.click(toggleButton());
      unmount();
      setup();
      expect(toggleButton().getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("radio")).toBeNull();
    });

    it("collapses when the window narrows and reappears when it is widened again", () => {
      setup();
      expect(screen.getAllByRole("radio")).toHaveLength(5);

      resizeTo(true);
      expect(toggleButton().getAttribute("aria-expanded")).toBe("false");
      expect(screen.queryByRole("radio")).toBeNull();

      resizeTo(false);
      expect(toggleButton().getAttribute("aria-expanded")).toBe("true");
      expect(screen.getAllByRole("radio")).toHaveLength(5);
    });

    it("keeps the narrow and the wide choice apart", () => {
      setup();
      fireEvent.click(toggleButton()); // closed on the wide screen
      resizeTo(true);
      fireEvent.click(toggleButton()); // opened on the narrow one
      expect(screen.getAllByRole("radio")).toHaveLength(5);
      expect(localStorage.getItem("explorer.layers.narrow")).toBe("true");
      resizeTo(false);
      expect(screen.queryByRole("radio")).toBeNull();
      resizeTo(true);
      expect(screen.getAllByRole("radio")).toHaveLength(5);
    });

    it("unsubscribes from the media query on unmount", () => {
      const { unmount } = render(
        <PlotProvider params={params} config={resolveConfig(undefined, 2026)}>
          <LayersPanel />
        </PlotProvider>,
      );
      expect(media.listeners).toHaveLength(1);
      unmount();
      expect(media.listeners).toHaveLength(0);
    });

    it("treats a missing window.matchMedia (e.g. jsdom) as a wide screen", () => {
      vi.stubGlobal("matchMedia", undefined);
      setup();
      expect(toggleButton().getAttribute("aria-expanded")).toBe("true");
      expect(screen.getAllByRole("radio")).toHaveLength(5);
    });
  });
});
