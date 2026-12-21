import { useCallback, useEffect, useRef, useState } from "react";
import { LAST_12_MONTHS, usePlot, type LayerId, type PlotState, type Side, type Year } from "../state/PlotContext";
import { layerChoices, noYears, SCENE_BANDS, yearRange, type LayerEntry } from "../lib/config";
import { differenceBlocked } from "./LayerSources";
import { t } from "../lib/i18n";
import { ct, type CKey } from "../configure/texts";
import { usePref } from "../lib/prefs";

const COMMIT_DELAY_MS = 400;
/** Up to this width (matches the CSS breakpoint) the panel starts collapsed. */
const NARROW_QUERY = "(max-width: 900px)";

/** Whether the viewport is currently narrow; false where `matchMedia` is missing (jsdom). */
const isNarrow = () => window.matchMedia?.(NARROW_QUERY).matches ?? false;

/** Tracks the narrow-screen media query. */
function useNarrow() {
  const [narrow, setNarrow] = useState(isNarrow);
  useEffect(() => {
    const mq = window.matchMedia?.(NARROW_QUERY);
    if (!mq) return;
    const onChange = (e: { matches: boolean }) => setNarrow(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

interface RadioProps {
  id: LayerId;
  label: string;
  active: LayerId;
  disabled?: boolean;
  onSelect: (id: LayerId) => void;
  /** The id of a note describing the row. */
  describedBy?: string;
}

/** One row of the layer radio group. Module-level so it keeps its identity across renders. */
function Radio({ id, label, active, disabled, onSelect, describedBy }: RadioProps) {
  return (
    <label className="layer-row">
      <input type="radio" name="layer" checked={active === id} disabled={disabled} aria-describedby={describedBy} onChange={() => onSelect(id)} />
      {label}
    </label>
  );
}

/** What one side shows: its layer, its year per entry and its scene. */
const sideOf = (p: PlotState, side: Side) =>
  side === "left" ? { layer: p.activeLayer, yearOf: p.yearOf, scene: p.scene } : { layer: p.compareLayer, yearOf: p.rightYearOf, scene: p.compareScene };

/** An entry's name: its label, else its sensor. */
const SENSOR_NAMES: Record<string, string> = { landsat: "Landsat", sentinel2: "Sentinel-2", sentinel1: "Sentinel-1" };
const nameOf = (entry: LayerEntry) => (entry.params.label as string | undefined) ?? SENSOR_NAMES[entry.type];

/** An entry's row label: its name and year; an unlabelled Sentinel-2 one with a fixed window carries the window. */
function labelOf(entry: LayerEntry, year: Year | undefined) {
  const { label, start, end } = entry.params as { label?: string; start?: string; end?: string };
  if (typeof year === "number") return `${nameOf(entry)} ${year}`;
  return label ?? (start ? t("layers.s2Window", { start, end: end! }) : t("layers.s2Last12"));
}

/** "false-colour" -> "False colour", "vv" -> "VV" (a radar polarisation). */
const bandsText = (v: string) => (v.length === 2 ? v.toUpperCase() : t(`bands.${v}` as "bands.false-colour"));

/** What a band combination shows, as the editor says it (radar false colour has its own text). */
const bandsHint = (v: string, radar: boolean) => ct((radar && v === "false-colour" ? "choice.sentinel1.false-colour" : `choice.${v}`) as CKey);

/** The band selector of the chosen row; the scenes' (`i` "scene") are shared by every scene. */
function BandSelect({ i, name, choices, radar = false }: { i: number | "scene"; name: string; choices: string[]; radar?: boolean }) {
  const p = usePlot();
  const value = p.bandsOf(i);
  return (
    <select aria-label={t("layers.bandsAria", { name })} title={bandsHint(value, radar)} value={value} onChange={(e) => p.setBands(i, e.target.value)}>
      {choices.map((v) => (
        <option key={v} value={v}>
          {bandsText(v)}
        </option>
      ))}
    </select>
  );
}

/**
 * A year that follows its slider at once but is handed to `commit` only once it has been stable for COMMIT_DELAY_MS
 * (and so the tile request), or at once when the row unmounts; `commit` must keep its identity. The pending year is
 * null while the slider is at rest.
 */
function useDraftYear(committed: Year | undefined, commit: (y: Year) => void): [Year | undefined, (y: Year) => void] {
  const [pendingYear, setPendingYear] = useState<Year | null>(null);
  const pending = useRef<Year | null>(null);
  const setPending = useCallback((y: Year | null) => {
    pending.current = y;
    setPendingYear(y);
  }, []);
  useEffect(() => {
    if (pendingYear === null) return;
    const t = setTimeout(() => {
      commit(pendingYear);
      setPending(null);
    }, COMMIT_DELAY_MS);
    return () => clearTimeout(t);
  }, [pendingYear, commit, setPending]);
  // The tab switched or the panel folded mid-drag: the year still goes to its side.
  useEffect(
    () => () => {
      if (pending.current !== null) commit(pending.current);
    },
    [commit],
  );
  return [pendingYear ?? committed, setPending];
}

/**
 * An entry's year slider at `year`, none without a year or with a single stop, a note when the plot's period has none of
 * the entry's years. A Sentinel-2 slider has one stop past
 * its last year for the last 12 months.
 */
function YearSlider({ entry, year, label, onChange }: { entry: LayerEntry; year: Year | undefined; label: string; onChange: (y: Year) => void }) {
  const { end } = usePlot();
  if (noYears(entry, end)) return <p className="layer-note">{t("layers.noYears")}</p>;
  const [min, max] = yearRange(entry, end);
  const lastStop = entry.type === "sentinel2" ? max + 1 : max;
  if (year === undefined || min >= lastStop) return null;
  return (
    // A timeline, not a level: the first and last year at its ends and a tick per year (index.css).
    <div className="year-slider">
      <span>{min}</span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={lastStop}
        value={year === LAST_12_MONTHS ? lastStop : year}
        // The last stop's number is a year that does not exist for this slider: say what it is.
        aria-valuetext={year === LAST_12_MONTHS ? t("layers.last12") : undefined}
        onChange={(e) => onChange(Number(e.target.value) > max ? LAST_12_MONTHS : Number(e.target.value))}
        style={{ "--stops": lastStop - min } as React.CSSProperties}
      />
      <span>{lastStop > max ? t("layers.last12") : max}</span>
    </div>
  );
}

/**
 * An imagery entry's radio row for the open side, and its band selector and year slider while it is that side's
 * layer (one selector in sight, on the row it changes); each row owns its pending year, keyed by side so that year never crosses tabs.
 */
function LayerRow({ i, entry }: { i: number; entry: LayerEntry }) {
  const p = usePlot();
  const { side, setYear } = p;
  const shown = sideOf(p, side);
  const commit = useCallback((y: Year) => setYear(side, i, y), [setYear, side, i]);
  const [draftYear, setDraftYear] = useDraftYear(shown.yearOf(i), commit);

  return (
    <>
      <div className="layer-line">
        <Radio id={i} label={labelOf(entry, draftYear)} active={shown.layer} onSelect={p.setLayer} />
        {shown.layer === i && <BandSelect i={i} name={nameOf(entry)} choices={layerChoices(entry.type, "bands")} radar={entry.type === "sentinel1"} />}
      </div>
      {shown.layer === i && <YearSlider entry={entry} year={draftYear} label={t("layers.yearAria", { name: nameOf(entry) })} onChange={setDraftYear} />}
    </>
  );
}

/** A side's image in words: its entry's row label at its year, its scene's label, or the prompt to click a chart point. */
function imageOf(p: PlotState, side: Side) {
  const { layer, yearOf, scene } = sideOf(p, side);
  // The Scene row below says how to choose one.
  if (layer === "scene") return scene ? scene.label : t("layers.sceneEmpty");
  if (layer === "base") return t("layers.base");
  return labelOf(p.layers[layer], yearOf(layer));
}

/** `text` with each ISO day kept on one line (a browser may break after its hyphens). */
const keepDates = (text: string) =>
  text.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) => (i % 2 ? <span key={i} className="nowrap">{part}</span> : part));

/** While comparing: the Left and Right tabs, each naming its side's image, choose the side the list below changes. */
function SideTabs() {
  const p = usePlot();
  const tab = (side: Side) => (
    <button className="side-tab" aria-pressed={p.side === side} onClick={() => p.setSide(side)}>
      <span className="side-tag">{t(side === "left" ? "map.left" : "map.right")}</span> {keepDates(imageOf(p, side))}
    </button>
  );
  return (
    <div className="side-tabs" role="group" aria-label={t("layers.sideAria")}>
      {tab("left")}
      {/* Disabled while the right is the scene layer without a scene, which has nothing to put on the left. */}
      <button className="icon-button swap-sides" aria-label={t("layers.swap")} title={t("layers.swap")} disabled={p.compareLayer === "scene" && !p.compareScene} onClick={p.swapSides}>
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 5h11M10 2l3 3-3 3M14 11H3M6 8l-3 3 3 3" />
        </svg>
      </button>
      {tab("right")}
    </div>
  );
}

export default function LayersPanel() {
  const p = usePlot();
  // Remembered between plots, apart for narrow and wide screens (closed and open by default), so folding it on a
  // phone leaves a desktop's alone.
  const narrow = useNarrow();
  const [open, setOpen] = usePref(narrow ? "explorer.layers.narrow" : "explorer.layers", !narrow);
  const shown = sideOf(p, p.side);
  const blocked = differenceBlocked(p);
  // A missing scene on the side shown is already said by the tab and the Scene row's hint: the checkbox points at that hint
  // instead of a note. Missing on the other side, that hint is not there: the note says it.
  const noScene = blocked === t("err.noScene") && !shown.scene;

  return (
    <div className={open ? "layers-panel" : "layers-panel layers-collapsed"}>
      {/* The title folds the panel, with the chart cards' chevron (index.css .chart-fold). */}
      <button className="layers-head chart-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <strong>{t("layers.title")}</strong>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open && (
      <>
        <label className="layer-row">
          <input type="checkbox" checked={p.compare} onChange={(e) => p.setCompare(e.target.checked)} />
          {t("layers.compare")}
        </label>
        {p.compare && <SideTabs />}
        {p.layers.map((entry, i) => (
          <LayerRow key={`${p.side}${i}`} i={i} entry={entry} />
        ))}
        <div className="layer-line">
          <Radio
            id="scene"
            describedBy={shown.scene ? undefined : "scene-hint"}
            label={shown.scene ? t("layers.scene", { label: shown.scene.label }) : t("layers.sceneName")}
            active={shown.layer}
            disabled={!shown.scene}
            onSelect={p.setLayer}
          />
          {shown.layer === "scene" && shown.scene && <BandSelect i="scene" name={t("layers.sceneName")} choices={SCENE_BANDS} />}
        </div>
        {/* Without a scene the row is greyed out: say plainly how to get one, in the note's readable colour. */}
        {!shown.scene && (
          <p className="layer-note" id="scene-hint">
            {t("layers.sceneHint")}
          </p>
        )}
        <Radio id="base" label={t("layers.base")} active={shown.layer} onSelect={p.setLayer} />
        {p.compare && (
          <>
            <label className="layer-row">
              <input
                type="checkbox"
                checked={p.difference && !blocked}
                disabled={!!blocked}
                aria-describedby={blocked ? (noScene ? "scene-hint" : "difference-note") : undefined}
                onChange={(e) => p.setDifference(e.target.checked)}
              />
              {t("layers.difference")}
            </label>
            {blocked && !noScene && (
              <p className="layer-note" id="difference-note">
                {blocked}
              </p>
            )}
          </>
        )}
        {p.compare && p.difference && !blocked && (
          <div className="difference-legend" aria-label={t("layers.legendAria")}>
            <span>{t("layers.loss")}</span>
            <span className="difference-bar" />
            <span>{t("layers.gain")}</span>
          </div>
        )}
      </>
      )}
    </div>
  );
}
