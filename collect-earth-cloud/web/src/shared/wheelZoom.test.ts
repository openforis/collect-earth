import { describe, expect, it, vi } from "vitest";
import { leafletWheelZoomOnlyWithCtrl, wheelZoomOnlyWithCtrl, zoomsWithWheel } from "./wheelZoom";

const wheel = (keys: { ctrlKey?: boolean; metaKey?: boolean }, path: unknown[] = []) =>
  ({ ctrlKey: false, metaKey: false, ...keys, composedPath: () => path, stopPropagation: vi.fn() }) as unknown as WheelEvent & { stopPropagation: ReturnType<typeof vi.fn> };

describe("the wheel zooms only with Ctrl", () => {
  it("is asked by Ctrl, or ⌘ on a Mac (a trackpad's pinch is the wheel with Ctrl)", () => {
    expect(zoomsWithWheel(wheel({}))).toBe(false);
    expect(zoomsWithWheel(wheel({ ctrlKey: true }))).toBe(true);
    expect(zoomsWithWheel(wheel({ metaKey: true }))).toBe(true);
  });

  it("leaves Leaflet's zoom to the page without Ctrl, for every map, changed once", () => {
    const zoom = vi.fn();
    const L = { Map: { ScrollWheelZoom: { prototype: { _onWheelScroll: zoom } } } };
    leafletWheelZoomOnlyWithCtrl(L, () => "");
    leafletWheelZoomOnlyWithCtrl(L, () => "");
    const handler = { _map: { getContainer: () => ({}) as HTMLElement } };
    L.Map.ScrollWheelZoom.prototype._onWheelScroll.call(handler, wheel({}));
    expect(zoom).not.toHaveBeenCalled();
    L.Map.ScrollWheelZoom.prototype._onWheelScroll.call(handler, wheel({ ctrlKey: true }));
    expect(zoom).toHaveBeenCalledTimes(1);
  });

  it("holds back the wheel before a chart's own listeners without Ctrl, only over a chart when asked", () => {
    const listeners: Array<(e: Event) => void> = [];
    const element = {
      addEventListener: (_: string, listener: (e: Event) => void, options: { capture: boolean }) => { expect(options.capture).toBe(true); listeners.push(listener); },
      removeEventListener: vi.fn(),
    } as unknown as HTMLElement;
    const stop = wheelZoomOnlyWithCtrl(element, () => "", { over: (e) => e.localName.startsWith("perspective-viewer-charts-") });
    const chart = { localName: "perspective-viewer-charts-bar" };
    const grid = { localName: "perspective-viewer-datagrid" };
    const overChart = wheel({}, [chart, element]);
    listeners[0]!(overChart);
    expect(overChart.stopPropagation).toHaveBeenCalled();
    // The table scrolls with the wheel: left alone
    const overGrid = wheel({}, [grid, element]);
    listeners[0]!(overGrid);
    expect(overGrid.stopPropagation).not.toHaveBeenCalled();
    // With Ctrl the chart zooms
    const zooming = wheel({ ctrlKey: true }, [chart, element]);
    listeners[0]!(zooming);
    expect(zooming.stopPropagation).not.toHaveBeenCalled();
    stop();
    expect(element.removeEventListener).toHaveBeenCalled();
  });
});
