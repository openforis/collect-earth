import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, act, within, cleanup } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import Configure from "./Configure";

const open = (config?: string) => {
  window.history.replaceState(null, "", config === undefined ? "/configure" : `/configure?config=${encodeURIComponent(config)}`);
  return render(<Configure />);
};
const row = (name: RegExp) => screen.getByRole("button", { name });
const lastConfig = (post: ReturnType<typeof vi.fn>) => post.mock.calls.at(-1)![0];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Configure", () => {
  it("tells the host what to store, on load and after every change", () => {
    const post = vi.fn();
    const parent = vi.spyOn(window, "parent", "get").mockReturnValue({ postMessage: post } as unknown as Window);
    open();
    expect(post).toHaveBeenLastCalledWith({ source: "collect-earth-explorer", type: "config", config: "", valid: true }, "*");
    fireEvent.click(row(/1\. Landsat index over time/));
    fireEvent.change(screen.getByLabelText("Index"), { target: { value: "NBR" } });
    expect(lastConfig(post).config).toContain('{"type":"landsat-series","index":"NBR"}');
    expect(lastConfig(post).valid).toBe(true);
    parent.mockRestore();
  });

  it("replaces the setup with a starting point, and Undo brings the previous one back", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: /^Cloudy tropics/ }));
    expect(screen.getByRole("status")).toHaveTextContent("The setup was replaced by the “Cloudy tropics” starting point.");
    expect(row(/1\. Sentinel-1 radar composite/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(row(/1\. Sentinel-2 composite/)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Fire/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back to the standard window" }));
    expect(screen.getByRole("status")).toHaveTextContent("The standard window was restored.");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(row(/1\. Landsat index over time · |1\. Landsat index over time/)).toHaveTextContent("NBR");
  });

  it("shows one entry open at a time, its summary on the row", () => {
    open('{"charts":[{"type":"landsat-series","trend":false,"maxCloud":"20","collapsed":true},{"type":"ccdc"}]}');
    const first = row(/1\. Landsat index over time/);
    expect(first).toHaveTextContent("Trend off, cloud limit 20 %, folded");
    expect(first).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group", { name: "Analyses shown when the chart opens" })).toBeInTheDocument();
    // The cloud limit is under More options.
    expect(screen.queryByLabelText("Most cloud cover allowed (%)")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "More options" }));
    expect(screen.getByLabelText("Most cloud cover allowed (%)")).toHaveValue("20");
    fireEvent.click(row(/2\. Change over time/));
    expect(first).toHaveAttribute("aria-expanded", "false");
  });

  it("switches a Sentinel-2 layer between the year slider and a fixed period, clearing the other's values", () => {
    const post = vi.fn();
    const parent = vi.spyOn(window, "parent", "get").mockReturnValue({ postMessage: post } as unknown as Window);
    open('{"layers":[{"type":"sentinel2","year":2020}]}');
    fireEvent.click(row(/1\. Sentinel-2 composite/));
    expect(screen.getByLabelText("Year shown first")).toHaveValue(2020);
    fireEvent.click(screen.getByLabelText("Fixed period"));
    expect(screen.queryByLabelText("Year shown first")).not.toBeInTheDocument();
    // Both dates are needed: not valid until they are set, the error tied to the field.
    expect(lastConfig(post).valid).toBe(false);
    // A field that appeared after the choice shows its error once the person has been in it and left it.
    expect(screen.getByLabelText("Start date")).toHaveAccessibleDescription("");
    fireEvent.focus(screen.getByLabelText("Start date"));
    fireEvent.blur(screen.getByLabelText("Start date"));
    expect(screen.getByLabelText("Start date")).toHaveAccessibleDescription("Enter a date, or choose the year slider above");
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2019-06-01" } });
    fireEvent.change(screen.getByLabelText("End date"), { target: { value: "2019-09-30" } });
    expect(lastConfig(post)).toMatchObject({ valid: true, config: expect.stringContaining('{"type":"sentinel2","start":"2019-06-01","end":"2019-09-30"}') });
    fireEvent.click(screen.getByLabelText("Year slider"));
    expect(lastConfig(post).config).toContain('"layers":[{"type":"sentinel2"}]');
    parent.mockRestore();
  });

  it("offers a custom formula at the end of the index list, and a named index clears it", () => {
    open('{"charts":[{"type":"sentinel2-series"}]}');
    fireEvent.click(row(/1\. Sentinel-2 index over time/));
    expect(screen.queryByLabelText("Formula")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Index"), { target: { value: "*custom" } });
    // Not marked before the person has been in the new field.
    expect(screen.getByLabelText("Formula")).toHaveAccessibleDescription(/^Bands: blue/);
    expect(screen.getByLabelText("Formula")).not.toHaveAttribute("aria-invalid");
    fireEvent.focus(screen.getByLabelText("Formula"));
    expect(screen.getByLabelText("Formula")).toHaveAccessibleDescription(/^Bands: blue/);
    fireEvent.blur(screen.getByLabelText("Formula"));
    expect(screen.getByLabelText("Formula")).toHaveAccessibleDescription(/^Enter a formula, or choose a named index above Bands: blue/);
    expect(screen.getByLabelText("Formula")).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(screen.getByLabelText("Formula"), { target: { value: "(nir - rededge1) / (nir + rededge1)" } });
    expect(screen.getByLabelText("Formula")).toHaveAccessibleDescription(/^Bands: blue, green, red, nir, swir1, swir2, rededge1/);
    fireEvent.change(screen.getByLabelText("Name of your formula"), { target: { value: "NDRE" } });
    expect(row(/1\. Sentinel-2 index over time/)).toHaveTextContent("NDRE");
    fireEvent.change(screen.getByLabelText("Index"), { target: { value: "EVI" } });
    expect(screen.queryByLabelText("Formula")).not.toBeInTheDocument();
    expect(row(/1\. Sentinel-2 index over time/)).toHaveTextContent("EVI");
  });

  it("gives every chart optional From year and To year fields, blank for everything available", () => {
    const post = vi.fn();
    const parent = vi.spyOn(window, "parent", "get").mockReturnValue({ postMessage: post } as unknown as Window);
    open('{"charts":[{"type":"modis"}]}');
    fireEvent.click(row(/^1\. MODIS/));
    expect(screen.getByRole("group", { name: "Years shown" })).toHaveTextContent("Leave both blank to show all the years available.");
    fireEvent.change(screen.getByLabelText("From year"), { target: { value: "2020" } });
    fireEvent.change(screen.getByLabelText("To year"), { target: { value: "2015" } });
    expect(screen.getByLabelText("To year")).toHaveAccessibleDescription("The first year must not be after the last");
    expect(lastConfig(post).valid).toBe(false);
    fireEvent.change(screen.getByLabelText("To year"), { target: { value: "" } });
    expect(lastConfig(post)).toMatchObject({ valid: true, config: expect.stringContaining('{"type":"modis","startYear":2020}') });
    expect(row(/^1\. MODIS/)).toHaveTextContent("from 2020");
    parent.mockRestore();
  });

  it("chooses the rainfall chart's dataset, each option saying its detail, start and area, and its Against normal switch", () => {
    const post = vi.fn();
    const parent = vi.spyOn(window, "parent", "get").mockReturnValue({ postMessage: post } as unknown as Window);
    open('{"charts":[{"type":"precipitation"}]}');
    fireEvent.click(row(/^1\. Monthly rainfall/));
    expect(screen.getByRole("option", { name: "CHIRPS: about 5 km, from 1981, latitudes 50°S to 50°N, with rain gauges" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Rainfall data"), { target: { value: "imerg" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Against normal" }));
    expect(lastConfig(post)).toMatchObject({ valid: true, config: expect.stringContaining('{"type":"precipitation","dataset":"imerg","anomaly":true}') });
    fireEvent.change(screen.getByLabelText("Rainfall data"), { target: { value: "era5-land" } });
    expect(lastConfig(post).config).toContain('{"type":"precipitation","anomaly":true}');
    parent.mockRestore();
  });

  it("describes a radar layer's false colour as radar, an optical one's as optical", () => {
    open('{"layers":[{"type":"sentinel1"},{"type":"landsat"}]}');
    fireEvent.click(row(/^1\. Sentinel-1/));
    expect(screen.getByRole("option", { name: /^False colour radar \(VV red/ })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /forest shows orange/ })).toBeNull();
    fireEvent.click(row(/^2\. Landsat/));
    expect(screen.getByRole("option", { name: "False colour (forest shows orange, bare soil green)" })).toBeInTheDocument();
  });

  it("keeps the last layer, but lets every chart go", () => {
    open('{"layers":[{"type":"landsat"}],"charts":[{"type":"ccdc"}]}');
    const [layers, charts] = screen.getAllByRole("list").filter((l) => l.tagName === "OL");
    expect(within(layers).getByRole("button", { name: "Remove" })).toBeDisabled();
    fireEvent.click(within(charts).getByRole("button", { name: "Remove" }));
    expect(screen.getByText("No charts: the window shows only the map.")).toBeInTheDocument();
  });

  it("describes each type in the Add menu and opens the one added", () => {
    open();
    const add = screen.getByRole("button", { name: "+ Add layer" });
    expect(add).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(add);
    fireEvent.click(screen.getByRole("button", { name: /Sentinel-1 radar composite Radar: sees through cloud/ }));
    expect(row(/4\. Sentinel-1 radar composite/)).toHaveAttribute("aria-expanded", "true");
  });

  it("adds the HLS chart, which takes the six Landsat bands in a formula", () => {
    const post = vi.fn();
    const parent = vi.spyOn(window, "parent", "get").mockReturnValue({ postMessage: post } as unknown as Window);
    open('{"charts":[{"type":"ccdc"}]}');
    fireEvent.click(screen.getByRole("button", { name: "+ Add chart" }));
    fireEvent.click(screen.getByRole("button", { name: /Landsat and Sentinel-2 \(HLS\) index over time Landsat and Sentinel-2 combined/ }));
    expect(lastConfig(post).config).toContain('{"type":"hls-series"}');
    fireEvent.change(screen.getByLabelText("Index"), { target: { value: "*custom" } });
    fireEvent.change(screen.getByLabelText("Formula"), { target: { value: "(nir - rededge1) / (nir + rededge1)" } });
    expect(screen.getByLabelText("Formula")).toHaveAccessibleDescription(/Bands: blue, green, red, nir, swir1, swir2 \(/);
    expect(lastConfig(post).valid).toBe(false);
    parent.mockRestore();
  });

  describe("a field's error", () => {
    const yearError = () => screen.queryByText(/^Enter a year from 1984/);

    it("waits until the person leaves the field, then follows what is typed and goes as soon as the value is right", () => {
      open('{"charts":[{"type":"modis"}]}');
      fireEvent.click(row(/^1\. MODIS/));
      const from = screen.getByLabelText("From year");
      fireEvent.focus(from);
      fireEvent.change(from, { target: { value: "2" } });
      expect(yearError()).not.toBeInTheDocument();
      expect(from).not.toHaveAttribute("aria-invalid");
      fireEvent.blur(from);
      expect(yearError()).toBeInTheDocument();
      expect(from).toHaveAttribute("aria-invalid", "true");
      expect(from).toHaveAccessibleDescription(/^Enter a year from 1984/);
      // Back in the field, the message showing stays live and goes at once when the value is right.
      fireEvent.focus(from);
      fireEvent.change(from, { target: { value: "20" } });
      expect(yearError()).toBeInTheDocument();
      fireEvent.change(from, { target: { value: "2020" } });
      expect(yearError()).not.toBeInTheDocument();
      expect(from).not.toHaveAttribute("aria-invalid");
    });

    it("of a pair of years waits until the person leaves the pair, not its first year", () => {
      open('{"layers":[{"type":"landsat"}]}');
      fireEvent.click(row(/1\. Landsat yearly composite/));
      fireEvent.click(screen.getByRole("button", { name: "More options" }));
      const pair = within(screen.getByRole("group", { name: "Years on the slider" }));
      const [from, to] = [pair.getByLabelText("From"), pair.getByLabelText("To")];
      fireEvent.focus(from);
      fireEvent.change(from, { target: { value: "2" } });
      fireEvent.blur(from, { relatedTarget: to });
      fireEvent.focus(to, { relatedTarget: from });
      expect(yearError()).not.toBeInTheDocument();
      expect(from).not.toHaveAttribute("aria-invalid");
      fireEvent.blur(to);
      expect(yearError()).toBeInTheDocument();
      expect(from).toHaveAttribute("aria-invalid", "true");
    });

    it("shows at once in a document that arrives wrong, when its entry is opened", () => {
      open('{"charts":[{"type":"modis","startYear":1900}]}');
      fireEvent.click(row(/^1\. MODIS/));
      expect(yearError()).toBeInTheDocument();
      expect(screen.getByLabelText("From year")).toHaveAttribute("aria-invalid", "true");
    });

    it("shows at once in an entry left wrong, closed and opened again", () => {
      open('{"charts":[{"type":"sentinel2-series"}]}');
      fireEvent.click(row(/1\. Sentinel-2 index over time/));
      fireEvent.change(screen.getByLabelText("Index"), { target: { value: "*custom" } });
      expect(screen.queryByText(/^Enter a formula/)).not.toBeInTheDocument();
      fireEvent.click(row(/1\. Sentinel-2 index over time/));
      fireEvent.click(row(/1\. Sentinel-2 index over time/));
      expect(screen.getByText(/^Enter a formula/)).toBeInTheDocument();
    });
  });

  describe("the keyboard focus", () => {
    const names = () => [...screen.getAllByRole("list")[2].querySelectorAll(".configure-name")].map((n) => n.textContent);
    const charts = () => within(screen.getAllByRole("list")[2]);

    it("goes along with an entry moved up or down, to the other arrow where that one stops", () => {
      open();
      expect(names()).toEqual(["1. Landsat index over time", "2. Sentinel-2 index over time", "3. Change over time (CCDC segmentation)", "4. MODIS 16-day index and burned area", "5. Sentinel-1 radar signal over time", "6. Monthly rainfall"]);
      fireEvent.click(charts().getAllByRole("button", { name: "Move up" })[2]);
      expect(names().slice(0, 3)).toEqual(["1. Landsat index over time", "2. Change over time (CCDC segmentation)", "3. Sentinel-2 index over time"]);
      expect(document.activeElement).toBe(charts().getAllByRole("button", { name: "Move up" })[1]);
      fireEvent.click(document.activeElement!);
      expect(names().slice(0, 3)).toEqual(["1. Change over time (CCDC segmentation)", "2. Landsat index over time", "3. Sentinel-2 index over time"]);
      expect(document.activeElement).toBe(charts().getAllByRole("button", { name: "Move down" })[0]);
      fireEvent.click(charts().getAllByRole("button", { name: "Move down" })[4]);
      expect(names().slice(4)).toEqual(["5. Monthly rainfall", "6. Sentinel-1 radar signal over time"]);
      expect(document.activeElement).toBe(charts().getAllByRole("button", { name: "Move up" })[5]);
    });

    it("keeps the open panel on its entry when its neighbour moves past it", () => {
      open();
      fireEvent.click(row(/2\. Sentinel-2 index over time/));
      fireEvent.click(charts().getAllByRole("button", { name: "Move up" })[2]);
      expect(row(/3\. Sentinel-2 index over time/)).toHaveAttribute("aria-expanded", "true");
      expect(row(/2\. Change over time/)).toHaveAttribute("aria-expanded", "false");
    });

    it("goes to the entry added from the Add menu, and back to the Add button when Escape closes the menu", () => {
      open();
      fireEvent.click(screen.getByRole("button", { name: "+ Add chart" }));
      fireEvent.click(screen.getByRole("button", { name: /^Change over time/ }));
      expect(document.activeElement).toBe(row(/7\. Change over time/));
      expect(row(/7\. Change over time/)).toHaveAttribute("aria-expanded", "true");
      const add = screen.getByRole("button", { name: "+ Add chart" });
      fireEvent.click(add);
      const type = screen.getByRole("button", { name: /^MODIS/ });
      act(() => type.focus());
      fireEvent.keyDown(type, { key: "Escape" });
      expect(add).toHaveAttribute("aria-expanded", "false");
      expect(document.activeElement).toBe(add);
    });
  });

  it("warns that saving drops what it does not know", () => {
    open('{"layers":[{"type":"planet"},{"type":"landsat"}]}');
    expect(screen.getByRole("alert")).toHaveTextContent("Saving will remove them.");
  });

  it("reloads the preview 800 ms after the last valid change, not while invalid", () => {
    vi.useFakeTimers();
    open();
    const frame = () => new URL(screen.getByTitle("Preview").getAttribute("src")!, "https://x.org").searchParams;
    expect(frame().get("config")).toBeNull();
    expect(JSON.parse(frame().get("geoJson")!)).toEqual({ type: "Point", coordinates: [-62.98, -9.97] });
    fireEvent.click(row(/1\. Sentinel-2 composite/));
    fireEvent.click(screen.getByLabelText("Fixed period"));
    act(() => vi.advanceTimersByTime(2000));
    expect(frame().get("config")).toBeNull();
    fireEvent.click(screen.getByLabelText("Year slider"));
    fireEvent.change(screen.getByLabelText("Colours"), { target: { value: "true-colour" } });
    act(() => vi.advanceTimersByTime(700));
    expect(frame().get("config")).toBeNull();
    act(() => vi.advanceTimersByTime(100));
    expect(frame().get("config")).toContain('"bands":"true-colour"');
  });
});
