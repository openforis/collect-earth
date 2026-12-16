// A place of the project's pages shown on request (the settings search, settingsSearch.ts): once its page is drawn,
// the element marked data-setting="<id>" is scrolled into view, briefly outlined, and given the focus. A folding card
// with that anchor opens first (FoldingCard's `anchor`).
import { useEffect, useRef, type MouseEvent } from "react";
import { linkProps } from "./router";

/** How long a page may take to draw the place (it may load its data first) */
const WAIT_MS = 8000;
/** How long the place stays outlined */
const OUTLINE_MS = 2600;

let pending: string | null = null;
const listeners = new Set<(id: string) => void>();

/** Asks for a place to be shown, once its page draws it */
export function requestReveal(id: string): void {
  pending = id;
  for (const l of listeners) l(id);
  void showWhenDrawn(id);
}

/** The props of a link to a page (router.ts linkProps) that shows one of its places: a folded card there opens */
export function revealLinkProps(path: string, id: string): ReturnType<typeof linkProps> {
  const link = linkProps(path);
  return {
    href: link.href,
    onClick: (event: MouseEvent<HTMLElement>) => {
      link.onClick(event);
      // (prevented: followed here, not in a new tab)
      if (event.defaultPrevented) requestReveal(id);
    },
  };
}

/** Runs `onAsked` when the place with this anchor is asked for, also when it was asked before this was drawn */
export function useRevealRequest(anchor: string | undefined, onAsked: () => void): void {
  const latest = useRef(onAsked);
  latest.current = onAsked;
  useEffect(() => {
    if (!anchor) return;
    if (pending === anchor) latest.current();
    const listener = (id: string) => {
      if (id === anchor) latest.current();
    };
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, [anchor]);
}

/** Runs `onAsked` with the rest of the id when a place whose id starts with `prefix` is asked for (a page's sub-tabs) */
export function useRevealPrefix(prefix: string, onAsked: (rest: string) => void): void {
  const latest = useRef(onAsked);
  latest.current = onAsked;
  useEffect(() => {
    if (pending?.startsWith(prefix)) latest.current(pending.slice(prefix.length));
    const listener = (id: string) => {
      if (id.startsWith(prefix)) latest.current(id.slice(prefix.length));
    };
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, [prefix]);
}

/**
 * The element of a place: marked data-setting, or with that id (a section's heading); not inside a page React keeps
 * hidden while another loads
 */
export function placeElement(root: ParentNode, id: string): HTMLElement | null {
  const quoted = CSS.escape(id);
  for (const el of root.querySelectorAll<HTMLElement>(`[data-setting="${quoted}"], [id="${quoted}"]`)) {
    if (!el.closest('[style*="display: none"]')) return el;
  }
  return null;
}

/** What is outlined and scrolled to: a heading's card or section, else the place itself */
function frameOf(el: HTMLElement): HTMLElement {
  if (!el.matches("h1, h2, h3, h4")) return el;
  return el.closest<HTMLElement>("section, .MuiPaper-root") ?? el;
}

async function showWhenDrawn(id: string): Promise<void> {
  const until = Date.now() + WAIT_MS;
  let el: HTMLElement | null = null;
  // the page draws, then its folded card opens: the place is shown once it has a size
  while (Date.now() < until && pending === id) {
    el = placeElement(document, id);
    if (el && el.getBoundingClientRect().height > 0) break;
    el = null;
    await new Promise((r) => window.setTimeout(r, 80));
  }
  if (!el || pending !== id) return;
  // a little later: the focus the page gives its heading on arriving, and the scroll to the top, come first
  await new Promise((r) => window.setTimeout(r, 150));
  if (pending !== id) return;
  pending = null;
  const heading = el;
  el = frameOf(el);
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  // marked first: the mark leaves room for the app bar (theme.ts), which the scroll counts with
  el.setAttribute("data-revealed", "");
  el.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" });
  // its heading takes the focus (a screen reader reads where the search went; Tab goes on from there), else the place
  const target = (heading.matches("h2, h3, h4") ? heading : el.querySelector<HTMLElement>("h2, h3, h4")) ?? el;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  // its card's outline says where the focus went: no second frame round the heading
  if (target !== el) target.setAttribute("data-reveal-focus", "");
  target.focus({ preventScroll: true });
  const outlined = el;
  window.setTimeout(() => outlined.removeAttribute("data-revealed"), OUTLINE_MS);
}
