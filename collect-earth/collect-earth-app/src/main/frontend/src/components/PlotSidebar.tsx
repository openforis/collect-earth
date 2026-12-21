import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import LinearProgress from "@mui/material/LinearProgress";
import ListItemButton from "@mui/material/ListItemButton";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import { JumpToPlot } from "./JumpToPlot";
import Typography from "@mui/material/Typography";
import MenuOpenIcon from "@mui/icons-material/MenuOpen";
import SearchIcon from "@mui/icons-material/Search";
import SkipNextIcon from "@mui/icons-material/SkipNext";
import type { MapController, UiState } from "../controller";
import { countPeriods, countStatuses, matchesElsewhere, plotLabel, visibleIds, type PeriodView } from "../plots";
import { useT } from "../i18n";
import { HANDS_FOCUS } from "@shared/form/shortcuts";
import { PERIOD_FILTERS, type ListFilter, type PeriodFilter, type PlotStatus } from "../types";
import { Kbd, StatusDot } from "./common";
import { useUiScale } from "../uiScale";

const ROW_HEIGHT = 40;

/**
 * The plot list, over the whole panel (the one-pane layout of App). {@code onHide}: a button that hides it, back to the
 * form of the plot open.
 */
export function PlotSidebar({ controller, state, onHide }: { controller: MapController; state: UiState; onHide?: () => void }) {
  const t = useT();
  const { order, labels, statuses, statusesVersion, filter, query, activeId, loaded, training, corrections, toCorrect } = state;
  const [switching, setSwitching] = useState(false);
  const showCorrections = (show: boolean) => {
    setSwitching(true);
    controller.showCorrections(show).catch(() => { /* the statuses' next poll tells which list it is */ }).finally(() => setSwitching(false));
  };
  const counts = useMemo(() => countStatuses(order, statuses), [order, statuses, statusesVersion]);
  const { repeat, periods, periodFilter } = state;
  // a repeat survey's filter by what the collector said against the earlier period (see MapController.periodView)
  const period = useMemo<PeriodView | null>(() => (repeat ? { periods, filter: periodFilter } : null), [repeat, periods, periodFilter]);
  const periodCounts = useMemo(() => countPeriods(order, periods), [order, periods]);
  const visible = useMemo(() => visibleIds(order, statuses, filter, query, labels, period), [order, statuses, statusesVersion, filter, query, labels, period]);

  // Debounced search: typing stays responsive with thousands of plots
  const [text, setText] = useState(query);
  useEffect(() => {
    const t = window.setTimeout(() => controller.setQuery(text), 120);
    return () => window.clearTimeout(t);
  }, [text, controller]);
  // the search cleared elsewhere (its chip in the form's header): the box too
  useEffect(() => { if (query === "") setText(""); }, [query]);
  const elsewhere = useMemo(() => (visible.length ? null : matchesElsewhere(order, statuses, filter, query, labels, period)),
    [visible, order, statuses, statusesVersion, filter, query, labels, period]);

  const pct = counts.total ? Math.round((counts.saved * 100) / counts.total) : 0;
  return (
    <Paper square elevation={0} component="aside" aria-label={t("plots")} sx={{
      flex: 1, display: "flex", flexDirection: "column",
      borderRight: 1, borderColor: "divider", zIndex: 1100,
    }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", px: 1, pt: 1.5, pb: 1 }}>
        {onHide && (
          <Tooltip title={t("hideList")}>
            <IconButton onClick={onHide} aria-label={t("hideList")} data-testid="hide-list"><MenuOpenIcon /></IconButton>
          </Tooltip>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h6" component="h1" sx={{ lineHeight: 1.2 }}>{t("plots")}</Typography>
          <Typography variant="caption" color="text.secondary" data-testid="progress-text">
            {!loaded ? t("loading") : counts.total ? t("progress", { saved: counts.saved, total: counts.total, pct }) : t("noPlots")}
          </Typography>
        </Box>
      </Stack>

      <Stack spacing={1.5} sx={{ px: 2, pb: 1.5 }}>
        {corrections && (
          <Tooltip title={t("corrections.help")}>
            <Alert severity="warning" variant="outlined" data-testid="corrections-plots" sx={{ py: 0, alignItems: "center", "& .MuiAlert-message": { overflow: "hidden" } }}
              action={<Button color="inherit" size="small" disabled={switching} onClick={() => showCorrections(false)} data-testid="corrections-back">{t("corrections.back")}</Button>}>
              <Typography variant="body2" noWrap>{t("corrections.banner")}</Typography>
            </Alert>
          </Tooltip>
        )}
        {!corrections && toCorrect > 0 && (
          <Tooltip title={t("corrections.openHelp")}>
            <span>
              <Button variant="outlined" color="warning" size="small" fullWidth disabled={switching} onClick={() => showCorrections(true)} data-testid="corrections-open">
                {t("corrections.open", { n: toCorrect })}
              </Button>
            </span>
          </Tooltip>
        )}
        {training && order.length > 0 && (
          <Tooltip title={t("training.help")}>
            <Alert severity="info" variant="outlined" data-testid="training-plots" sx={{ py: 0, "& .MuiAlert-message": { overflow: "hidden" } }}>
              <Typography variant="body2" noWrap>{t("training", { name: training })}</Typography>
            </Alert>
          </Tooltip>
        )}
        <LinearProgress variant="buffer" aria-label={t("completedPlots")}
          value={counts.total ? (counts.saved * 100) / counts.total : 0}
          valueBuffer={counts.total ? ((counts.saved + counts.partial) * 100) / counts.total : 0}
          sx={{
            height: 6, borderRadius: 3, bgcolor: "action.hover",
            "& .MuiLinearProgress-dashed": { display: "none" },
            "& .MuiLinearProgress-bar1": { bgcolor: "success.main" },
            "& .MuiLinearProgress-bar2": { bgcolor: "warning.light" },
          }} />

        <TextField id="plot-search" size="small" placeholder={t("search")} value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // from what is typed, not the search 120 ms behind it: a plot id pasted then Enter opened the first plot of the list
            if (e.key !== "Enter") return;
            const first = visibleIds(order, statuses, filter, text, labels, period)[0];
            // the search committed first: the form opening unmounts the list, which drops the debounced one
            controller.setQuery(text);
            if (first) controller.selectPlot(first);
          }}
          slotProps={{
            htmlInput: { "aria-label": t("search"), autoComplete: "off", spellCheck: false },
            input: {
              startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
              endAdornment: <InputAdornment position="end"><Kbd>/</Kbd></InputAdornment>,
            },
          }} />

        <ToggleButtonGroup exclusive fullWidth size="small" value={filter} aria-label={t("filter.label")}
          onChange={(_, value: ListFilter | null) => value && controller.setFilter(value)}>
          <ToggleButton value="all" data-filter="all">{t("filter.all")}&nbsp;<Count n={counts.total} /></ToggleButton>
          <ToggleButton value="pending" data-filter="pending">{t("filter.pending")}&nbsp;<Count n={counts.pending} /></ToggleButton>
          <ToggleButton value="saved" data-filter="saved">{t("filter.saved")}&nbsp;<Count n={counts.saved} /></ToggleButton>
        </ToggleButtonGroup>

        {repeat && (
          <TextField select size="small" label={t("periodFilter.label")} value={periodFilter}
            onChange={(e) => controller.setPeriodFilter(e.target.value as PeriodFilter)}
            slotProps={{ htmlInput: { "data-testid": "period-filter" } }}>
            {PERIOD_FILTERS.map((f) => (
              <MenuItem key={f} value={f} data-period={f}>{t(`periodFilter.${f}`)}&nbsp;<Count n={periodCounts[f]} /></MenuItem>
            ))}
          </TextField>
        )}

        <Button variant="contained" disableElevation fullWidth startIcon={<SkipNextIcon />}
          endIcon={<Kbd>N</Kbd>} onClick={controller.goToNextUnfinished} disabled={!counts.total}
          data-testid="next-unfinished" {...{ [HANDS_FOCUS]: true }}>
          {t("nextUnfinished")}
        </Button>
        {/* Any plot of the project, to show and practise on: nothing saved */}
        <JumpToPlot controller={controller} />
      </Stack>

      <Divider />
      <PlotList ids={visible} labels={labels} statuses={statuses} savedBy={state.savedBy} activeId={activeId} onSelect={controller.selectPlot} />
      {loaded && order.length > 0 && visible.length === 0 && (
        <Stack spacing={1} sx={{ p: 2, alignItems: "center" }}>
          <Typography color="text.secondary" align="center" data-testid="list-empty">{t("noMatch")}</Typography>
          {/* what the search finds in the plots the filter leaves out: "1 match in Done — Show" */}
          {elsewhere && (
            <Stack direction="row" spacing={1} sx={{ alignItems: "center" }} data-testid="list-elsewhere">
              <Typography variant="body2">
                {elsewhere.count === 1 ? t("matchesElsewhereOne", { filter: t(`filter.${elsewhere.filter}`) })
                  : t("matchesElsewhereMany", { count: elsewhere.count, filter: t(`filter.${elsewhere.filter}`) })}
              </Typography>
              <Button size="small" onClick={() => controller.setFilter("all")} data-testid="list-show-all">{t("matchesShow")}</Button>
            </Stack>
          )}
        </Stack>
      )}

      <Divider />
      <Stack direction="row" spacing={1.5} useFlexGap sx={{ flexWrap: "wrap", px: 2, py: 1 }}>
        {(["empty", "partial", "saved"] as PlotStatus[]).map((s) => (
          <Stack key={s} direction="row" spacing={0.75} sx={{ alignItems: "center" }}>
            <StatusDot status={s} size={8} />
            <Typography variant="caption" color="text.secondary">{t(`status.${s}`)}</Typography>
          </Stack>
        ))}
      </Stack>
    </Paper>
  );
}

function Count({ n }: { n: number }) {
  return <Typography component="span" variant="caption" sx={{ opacity: 0.75, fontVariantNumeric: "tabular-nums" }}>{n}</Typography>;
}

/** Virtualized list: only the rows in view are rendered, so large grids stay fast. */
function PlotList({ ids, labels, statuses, savedBy, activeId, onSelect }: {
  ids: string[]; labels: Record<string, string>; statuses: Record<string, PlotStatus>;
  /** Who saved a plot, when someone other than the person collecting now */
  savedBy: Record<string, string>;
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const t = useT();
  const rowHeight = Math.round(ROW_HEIGHT * useUiScale());
  const scrollRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState<number | null>(null);
  const virtualizer = useVirtualizer({
    count: ids.length, getScrollElement: () => scrollRef.current, estimateSize: () => rowHeight, overscan: 10,
  });

  // Keep the active plot in view when it changes (e.g. "next unfinished")
  const activeIndex = activeId ? ids.indexOf(activeId) : -1;
  useEffect(() => {
    if (activeIndex >= 0) virtualizer.scrollToIndex(activeIndex, { align: "auto" });
    setCursor(null);
  }, [activeId]); // only when the selection changes, not on every filter change

  const onKeyDown = (e: KeyboardEvent) => {
    if (!ids.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const from = cursor ?? (activeIndex >= 0 ? activeIndex : -1);
      const next = Math.max(0, Math.min(ids.length - 1, from + (e.key === "ArrowDown" ? 1 : -1)));
      setCursor(next);
      virtualizer.scrollToIndex(next, { align: "auto" });
    } else if (e.key === "Enter" && cursor != null && cursor < ids.length) {
      // the list may have got shorter since the cursor moved (a filter)
      onSelect(ids[cursor]);
    }
  };

  return (
    <Box ref={scrollRef} role="listbox" aria-label={t("plotList")} tabIndex={0} onKeyDown={onKeyDown}
      data-testid="plot-list" sx={{ flex: 1, minHeight: 0, overflowY: "auto", outline: "none" }}>
      <Box sx={{ height: virtualizer.getTotalSize(), position: "relative" }}>
        {virtualizer.getVirtualItems().map((row) => {
          const id = ids[row.index];
          // Shown by its label, keyed by its id: the id may hold keys hidden from the collector (blind checks)
          const label = plotLabel(labels, id);
          const status = statuses[id] ?? "empty";
          const active = id === activeId;
          return (
            <ListItemButton key={id} role="option" aria-selected={active} selected={active} {...{ [HANDS_FOCUS]: true }}
              data-id={id} data-status={status} data-active={active || undefined} onClick={() => onSelect(id)}
              sx={{
                position: "absolute", top: 0, left: 0, right: 0, height: rowHeight,
                transform: `translateY(${row.start}px)`, gap: 1.5, pl: 2,
                borderLeft: 3, borderColor: active ? "info.main" : "transparent",
                outline: row.index === cursor ? "1px solid" : "none", outlineColor: "primary.main", outlineOffset: -1,
              }}>
              <StatusDot status={status} />
              <Typography noWrap sx={{ flex: 1, fontWeight: active ? 600 : 400, fontVariantNumeric: "tabular-nums" }} title={label}>{label}</Typography>
              {savedBy[id] ? (
                <Typography variant="caption" color="warning.dark" data-testid="plot-status" title={t("savedBy.tip", { name: savedBy[id] })} noWrap sx={{ maxWidth: "50%" }}>
                  {t("savedBy.status", { status: t(`status.${status}`), name: savedBy[id] })}
                </Typography>
              ) : (
                <Typography variant="caption" color="text.secondary" data-testid="plot-status">{t(`status.${status}`)}</Typography>
              )}
            </ListItemButton>
          );
        })}
      </Box>
    </Box>
  );
}
