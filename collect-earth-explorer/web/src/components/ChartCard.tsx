import { useId, type ReactNode } from "react";
import type { ApiState } from "../hooks/useApi";
import { errorText, isRetryable } from "../lib/api";
import { t } from "../lib/i18n";

interface Props<T> {
  title: string;
  /** The heading's tooltip: what the short title leaves out. */
  tooltip?: string;
  state: ApiState<T>;
  controls?: ReactNode;
  /** False: only the header (the card should hold its request meanwhile). */
  open?: boolean;
  /** Given, the header has a chevron button that folds and unfolds the card. */
  onToggle?: () => void;
  children: (data: T) => ReactNode;
}

const CHEVRON = "M4 6l4 4 4-4";
const icon = (d: string) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

export default function ChartCard<T>({ title, tooltip, state, controls, open = true, onToggle, children }: Props<T>) {
  const titleId = useId();
  return (
    <section className="chart-card">
      <header className={open ? "chart-card-header" : "chart-card-header chart-card-collapsed"}>
        <h2 id={titleId} title={tooltip}>{title}</h2>
        <div className="chart-card-actions">
          {open && controls}
          {onToggle && (
            <button className="icon-button chart-fold" aria-expanded={open} aria-label={t(open ? "card.fold" : "card.show")} aria-describedby={titleId} title={t(open ? "card.fold" : "card.show")} onClick={onToggle}>
              {icon(CHEVRON)}
            </button>
          )}
        </div>
      </header>
      {open && (
        <>
          {state.status === "loading" && <div className="chart-placeholder"><span className="spinner" /> {t("card.computing")}</div>}
          {state.status === "error" && (
            <div className="chart-placeholder chart-error" role="alert">
              {errorText(state.error)}
              {isRetryable(state.error) && <button onClick={state.retry}>{t("retry")}</button>}
            </div>
          )}
          {state.status === "done" && state.data && children(state.data)}
        </>
      )}
    </section>
  );
}
