// The mouse wheel zooms a map or a chart only while Ctrl (⌘ on a Mac) is held: scrolling the page with the pointer over
// one of them zoomed it instead, which people did not expect. A trackpad's pinch comes as the wheel with Ctrl, so it
// still zooms. Without Ctrl the page scrolls, and a short hint says how to zoom. Shared by the dashboard (its maps, the
// analysis page's charts) and Collect Earth's pages (the plots file's map in Settings): it imports nothing.

/** Whether a wheel event asks to zoom: Ctrl held, or ⌘ on a Mac (a pinch on a trackpad is the wheel with Ctrl) */
export const zoomsWithWheel = (event: WheelEvent): boolean => event.ctrlKey || event.metaKey;

/** Whether the computer is a Mac (⌘ is said in the hint, not Ctrl) */
export const isMac = (): boolean => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const HINT_CLASS = "ce-wheel-hint";
const HINT_MILLIS = 1500;

/**
 * Shows over `element` for a moment the text saying how to zoom ("Hold Ctrl and scroll to zoom"); shown again it stays
 * a moment longer. `element` must be positioned (a Leaflet map's container is).
 */
export function showWheelHint(element: HTMLElement, text: string): void {
  if (!text) return;
  let hint = element.querySelector<HTMLDivElement>(`:scope > .${HINT_CLASS}`);
  if (!hint) {
    hint = document.createElement("div");
    hint.className = HINT_CLASS;
    hint.setAttribute("role", "status");
    Object.assign(hint.style, {
      position: "absolute", inset: "0", zIndex: "1000", display: "flex", alignItems: "center", justifyContent: "center",
      background: "rgba(0,0,0,0.45)", color: "#fff", font: "500 16px/1.4 Poppins, sans-serif", textAlign: "center",
      padding: "16px", pointerEvents: "none", transition: "opacity 200ms", opacity: "0",
    } satisfies Partial<CSSStyleDeclaration>);
    element.appendChild(hint);
  }
  hint.textContent = text;
  hint.style.opacity = "1";
  const shown = hint;
  window.clearTimeout(Number(shown.dataset.timer ?? 0));
  shown.dataset.timer = String(window.setTimeout(() => { shown.style.opacity = "0"; }, HINT_MILLIS));
}

/**
 * The wheel over `element` (a chart, whose own listeners are inside it) reaches it only with Ctrl: without, it is held
 * back before them (capture), so the page scrolls, and the hint shows over `hintOn` (by default `element`). `over`: only
 * a wheel over an element it accepts is held back (the charts of an area that also has a table, which scrolls with the
 * wheel). Returns what takes it away.
 */
export function wheelZoomOnlyWithCtrl(element: HTMLElement, hint: () => string, options: { hintOn?: HTMLElement; over?: (element: Element) => boolean } = {}): () => void {
  const onWheel = (event: Event) => {
    if (zoomsWithWheel(event as WheelEvent)) return;
    if (options.over && !event.composedPath().some((node) => typeof (node as Element).localName === "string" && options.over!(node as Element))) return;
    event.stopPropagation();
    showWheelHint(options.hintOn ?? element, hint());
  };
  element.addEventListener("wheel", onWheel, { capture: true });
  return () => element.removeEventListener("wheel", onWheel, { capture: true });
}

/** What of Leaflet the scroll wheel's zoom is changed on (its handler's prototype), typed here without importing it */
interface LeafletWithWheel {
  Map: { ScrollWheelZoom?: { prototype: { _onWheelScroll?: (this: { _map: { getContainer(): HTMLElement } }, e: WheelEvent) => void } } };
}

const patched = new WeakSet<object>();

/**
 * Leaflet's scroll wheel zoom, of every map of this Leaflet, only with Ctrl held: without, Leaflet leaves the wheel to
 * the page (it neither zooms nor stops the scrolling) and the hint shows over the map. Done once per Leaflet, before or
 * after its maps are made (each map's handler reads the method when the wheel turns).
 */
export function leafletWheelZoomOnlyWithCtrl(L: unknown, hint: () => string): void {
  const handler = (L as LeafletWithWheel).Map.ScrollWheelZoom?.prototype;
  if (!handler?._onWheelScroll || patched.has(handler)) return;
  patched.add(handler);
  const zoom = handler._onWheelScroll;
  handler._onWheelScroll = function (this: { _map: { getContainer(): HTMLElement } }, event: WheelEvent) {
    if (!zoomsWithWheel(event)) {
      showWheelHint(this._map.getContainer(), hint());
      return;
    }
    zoom.call(this, event);
  };
}
