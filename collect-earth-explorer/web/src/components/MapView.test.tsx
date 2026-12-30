import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, act } from "@testing-library/react";
import { StrictMode } from "react";
import MapView, { IMAGERY_SOURCE, fitIn, plotCamera } from "./MapView";
import { FakeMap } from "../test/fakeMaplibre";
import type { Polygon } from "../lib/urlParams";

vi.mock("maplibre-gl", async () => {
  const { fakeMaplibreModule } = await import("../test/fakeMaplibre");
  return fakeMaplibreModule();
});

const plot: Polygon = { type: "Polygon", coordinates: [[[30, -2], [31, -2], [31, -3], [30, -3], [30, -2]]] };
const URL_A = "https://tiles.example/a/{z}/{x}/{y}";
const URL_B = "https://tiles.example/b/{z}/{x}/{y}";
/** How many times the imagery source (not the plot outline source) was added. */
const imageryAdds = (map: FakeMap) =>
  map.addSource.mock.calls.filter(([id]) => id === IMAGERY_SOURCE).length;

/** `el` with the size a laid-out box would have (jsdom lays nothing out) */
function sized<T extends HTMLElement>(el: T, width: number, height: number): T {
  Object.defineProperty(el, "clientWidth", { configurable: true, value: width });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: height });
  return el;
}

describe("MapView", () => {
  beforeEach(() => {
    FakeMap.instances.length = 0;
  });

  it("brings the map back to the plot on the R key, but not on Ctrl+R or while choosing in a list", () => {
    render(
      <>
        <MapView plot={plot} />
        <select />
      </>,
    );
    const [map] = FakeMap.instances;
    const press = (init: KeyboardEventInit, target: EventTarget = document.body) =>
      act(() => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
    press({ key: "r" });
    expect(map.fitBounds).not.toHaveBeenCalled(); // not loaded yet
    act(() => map.fire("style.load"));
    press({ key: "r", ctrlKey: true });
    press({ key: "r" }, document.querySelector("select")!);
    expect(map.fitBounds).not.toHaveBeenCalled();
    sized(map.options.container as HTMLElement, 800, 600);
    press({ key: "R" });
    expect(map.fitBounds).toHaveBeenCalledWith([[30, -3], [31, -2]], { padding: 80, maxZoom: 16 });
    // and for the box as it is then
    sized(map.options.container as HTMLElement, 800, 160);
    press({ key: "R" });
    expect(map.fitBounds).toHaveBeenLastCalledWith([[30, -3], [31, -2]], { padding: 60, maxZoom: 16 });
  });

  it("opens framed on the plot, with the padding its box has room for, or at the plot's centre", () => {
    render(<MapView plot={plot} />);
    const [map] = FakeMap.instances;
    expect(map.options).toMatchObject({ center: [30.5, -2.5], zoom: 16, bounds: [[30, -3], [31, -2]] });
    const box = sized(document.createElement("div"), 400, 300);
    expect(plotCamera(plot, box).fitBoundsOptions).toEqual({ padding: 80, maxZoom: 16 });
  });

  // MapLibre (6.23) throws "Invalid LngLat object: (NaN, NaN)" from new Map when the padding leaves exactly no room:
  // a box 160 px high with 80 on each side (Sentry). The room left is never exactly none, and the plot keeps 40 px when it can.
  it("never asks a map box for padding that leaves exactly no room", () => {
    const room = (w: number, h: number) => Math.min(w, h) - 2 * fitIn(sized(document.createElement("div"), w, h)).padding;
    expect(fitIn(sized(document.createElement("div"), 400, 200))).toEqual({ padding: 80, maxZoom: 16 });
    expect(room(400, 160)).toBe(40);
    expect(room(160, 400)).toBe(40);
    for (let size = 0; size <= 400; size++) {
      const left = room(400, size);
      expect(left === 0 || (left > 0 && left < 40), `${size} px leaves ${left}`).toBe(false);
      // a pixel more or less in the real box than its rounded size
      expect(Math.abs(left) >= 1, `${size} px leaves ${left}`).toBe(true);
    }
    expect(room(400, 0)).toBeLessThan(0); // a hidden box: MapLibre's "cannot fit", the camera stays at the plot's centre
  });

  it("swaps the tile URL in place while tiles are loading and never touches the StrictMode-discarded map", () => {
    const { rerender } = render(
      <StrictMode>
        <MapView plot={plot} tileUrl={URL_A} />
      </StrictMode>,
    );
    // StrictMode mounts, unmounts and remounts the effect: two maps, the first removed.
    expect(FakeMap.instances).toHaveLength(2);
    const [dead, live] = FakeMap.instances;
    expect(dead.removed).toBe(true);
    expect(live.removed).toBe(false);

    // A late "style.load" on the removed map must be ignored (I1).
    act(() => dead.fire("style.load"));
    expect(dead.callsAfterRemove).toEqual([]);
    expect(dead.addSource).not.toHaveBeenCalled();

    act(() => live.fire("style.load"));
    expect(live.addSource).toHaveBeenCalledWith(
      IMAGERY_SOURCE,
      expect.objectContaining({ type: "raster", tiles: [URL_A], maxzoom: 17, attribution: expect.stringContaining("Google Earth Engine") }),
    );
    expect(live.layers[IMAGERY_SOURCE]).toBe("plot-outline");

    // isStyleLoaded() is false (tiles still fetching): the swap must still happen (C1),
    // and in place rather than remove + add (I2).
    rerender(
      <StrictMode>
        <MapView plot={plot} tileUrl={URL_B} />
      </StrictMode>,
    );
    expect(live.sources[IMAGERY_SOURCE].setTiles).toHaveBeenCalledWith([URL_B]);
    expect(live.removeSource).not.toHaveBeenCalled();
    expect(live.removeLayer).not.toHaveBeenCalled();
    expect(imageryAdds(live)).toBe(1);

    // Clearing the URL removes the layer and source.
    rerender(
      <StrictMode>
        <MapView plot={plot} tileUrl={undefined} />
      </StrictMode>,
    );
    expect(live.removeLayer).toHaveBeenCalledWith(IMAGERY_SOURCE);
    expect(live.removeSource).toHaveBeenCalledWith(IMAGERY_SOURCE);

    // Setting it again re-adds the source under the outline.
    rerender(
      <StrictMode>
        <MapView plot={plot} tileUrl={URL_A} />
      </StrictMode>,
    );
    expect(imageryAdds(live)).toBe(2);
    expect(live.layers[IMAGERY_SOURCE]).toBe("plot-outline");

    // Nothing ever reached the discarded map after its remove().
    expect(dead.callsAfterRemove).toEqual([]);
  });

  it("applies the tile URL that is current when the style loads", () => {
    const { rerender } = render(<MapView plot={plot} tileUrl={undefined} />);
    const [map] = FakeMap.instances;
    rerender(<MapView plot={plot} tileUrl={URL_B} />);
    expect(map.addSource).not.toHaveBeenCalled();
    act(() => map.fire("style.load"));
    expect(map.addSource).toHaveBeenCalledWith(IMAGERY_SOURCE, expect.objectContaining({ tiles: [URL_B] }));
  });

  it("adds the outline and imagery once the style is ready, without waiting for the background map's tiles", () => {
    render(<MapView plot={plot} tileUrl={URL_A} />);
    const [map] = FakeMap.instances;
    act(() => map.fire("load"));
    expect(map.addSource).not.toHaveBeenCalled();
    act(() => map.fire("style.load"));
    act(() => map.fire("style.load"));
    expect(map.addSource.mock.calls.map(([id]) => id)).toEqual(["plot", IMAGERY_SOURCE]);
  });
});
