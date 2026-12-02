import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Chip from "@mui/material/Chip";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Menu from "@mui/material/Menu";
import Paper, { type PaperProps } from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import FilterList from "@mui/icons-material/FilterList";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Tooltip from "@mui/material/Tooltip";
import AlignHorizontalLeft from "@mui/icons-material/AlignHorizontalLeft";
import BarChart from "@mui/icons-material/BarChart";
import DonutLarge from "@mui/icons-material/DonutLarge";
import GridOn from "@mui/icons-material/GridOn";
import ShowChart from "@mui/icons-material/ShowChart";
import StackedLineChart from "@mui/icons-material/StackedLineChart";
import SwapHoriz from "@mui/icons-material/SwapHoriz";
import TableChart from "@mui/icons-material/TableChart";
import ViewQuilt from "@mui/icons-material/ViewQuilt";
import { useState, type DragEvent, type ReactNode } from "react";
import { CHARTS, hidesNoAnswer, moveField, overTime, swapAxes, withNoAnswerHidden, type FieldPlace, type Measure, type Question } from "../../analysisQuestion";
import { isVariant, type ColumnGroup, type Cube, type CubeColumn } from "../../analysisView";
import { useT, type MessageKey } from "../../i18n";

const CHART_ICONS: Record<string, ReactNode> = {
  Datagrid: <TableChart fontSize="small" />,
  "Y Bar": <BarChart fontSize="small" />,
  "X Bar": <AlignHorizontalLeft fontSize="small" />,
  "Y Line": <ShowChart fontSize="small" />,
  "Y Area": <StackedLineChart fontSize="small" />,
  Treemap: <ViewQuilt fontSize="small" />,
  Sunburst: <DonutLarge fontSize="small" />,
  Heatmap: <GridOn fontSize="small" />,
};

export const GROUP_KEYS: Record<ColumnGroup, MessageKey> = {
  entity: "analysis.group.entity",
  survey: "analysis.group.survey",
  plotFile: "analysis.group.plotFile",
  collection: "analysis.group.collection",
  area: "analysis.group.area",
};
/** The order of the groups in the lists: the answers first, as they are what is analysed. */
export const GROUP_ORDER: ColumnGroup[] = ["entity", "survey", "plotFile", "collection", "area"];
/** What a dragged chip of the rows or columns carries: its bar and its place */
const FIELD_DRAG = "application/x-analysis-field";
/** The name of the field a dragged chip stands for: dropped on the filters, it is filtered by */
export const FIELD_NAME_DRAG = "application/x-analysis-field-name";
const MEASURE_KEYS: Record<Measure["group"], MessageKey> = { plots: "analysis.mgroup.plots", area: "analysis.mgroup.area", answers: "analysis.mgroup.answers" };

/** The fields to put in the rows or the columns, in groups (the survey's questions, the plot file's, the collection's). */
export function fieldOptions(cube: Cube): CubeColumn[] {
  return [...cube.columns].filter((c) => c.group !== "area").sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group));
}

/** The most fields kept as used lately. */
export const RECENT_FIELDS = 6;
/** How many answers "keep the largest" offers to keep. */
const TOPS = [5, 10, 20];

/** The list of fields, with what else can be found by typing said under it. */
function FieldsPaper({ children, ...props }: PaperProps) {
  const t = useT();
  return (
    <Paper {...props}>
      {children}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", px: 2, py: 1, borderTop: 1, borderColor: "divider" }}>
        {t("analysis.q.moreFields")}
      </Typography>
    </Paper>
  );
}

/**
 * The question bar: "Show <measures> by <rows> and <columns>, as <table or chart>", with the order of the rows and a
 * button that swaps rows and columns. Every list is searchable and grouped, so a survey of a hundred questions stays
 * easy to go through.
 */
export function QuestionBar({
  cube,
  measures,
  question,
  onChange,
  disabled,
  recent = [],
  onTop,
  totals,
  onTotals,
}: {
  cube: Cube;
  measures: Measure[];
  question: Question;
  onChange: (q: Question) => void;
  disabled?: boolean;
  /** The fields used lately, the latest first: offered first */
  recent?: readonly string[];
  /** Keep the answers of the first row field with the most plots (null: all of them again) */
  onTop?: (count: number | null) => void;
  /** A table's totals and subtotals are shown, and the way to show or hide them */
  totals?: boolean;
  onTotals?: (on: boolean) => void;
}) {
  const t = useT();
  const all = fieldOptions(cube);
  const fieldByName = new Map(all.map((f) => [f.name, f]));
  // Used lately first, then the others in their groups
  const lately = recent.filter((n) => fieldByName.has(n)).slice(0, RECENT_FIELDS);
  const latelySet = new Set(lately);
  const fields = [...lately.map((n) => fieldByName.get(n)!), ...all.filter((f) => !latelySet.has(f.name))];
  const none = t("analysis.noAnswer");
  const [topMenu, setTopMenu] = useState<HTMLElement | null>(null);
  const measureById = new Map(measures.map((m) => [m.id, m]));
  const set = (patch: Partial<Question>) => onChange({ ...question, ...patch });
  const alongTime = overTime(cube, question.rows);
  // A field is in the rows or in the columns, not in both
  const used = new Set([...question.rows, ...question.columns]);
  const chips = (values: readonly string[], getTagProps: (o: { index: number }) => Record<string, unknown>, label: (v: string) => string) =>
    values.map((v, index) => {
      const { key, ...props } = getTagProps({ index }) as { key: string } & Record<string, unknown>;
      return <Chip key={key} size="small" label={label(v)} {...props} />;
    });
  /** Where a dragged chip came from (its bar and place), when it is one of the rows' or columns' */
  const dragged = (e: DragEvent): FieldPlace | null => {
    const [axis, index] = e.dataTransfer.getData(FIELD_DRAG).split(" ");
    return axis === "rows" || axis === "columns" ? { axis, index: Number(index) } : null;
  };
  const dropOn = (e: DragEvent, to: FieldPlace) => {
    const from = dragged(e);
    if (!from) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(moveField(question, from, to));
  };
  /**
   * The rows' or columns' chips, in the order of the table: dragged onto another (of either bar), or moved with Shift + ← →, a
   * field changes place
   */
  const fieldChips = (which: "rows" | "columns", values: readonly string[], getItemProps: (o: { index: number }) => Record<string, unknown>) =>
    values.map((v, index) => {
      const { key, ...props } = getItemProps({ index }) as { key: string } & Record<string, unknown>;
      const movable = !disabled;
      return (
        <Chip key={key} size="small" label={v} {...props}
          title={movable ? t("analysis.q.reorder") : undefined}
          draggable={movable}
          sx={movable ? { cursor: "grab" } : undefined}
          // The bar takes a press anywhere for its input, which stops a drag in some browsers; its ✕ keeps that
          onMouseDown={(e) => { if (movable && !(e.target as Element).closest(".MuiChip-deleteIcon")) e.stopPropagation(); }}
          onDragStart={(e) => { e.dataTransfer.setData(FIELD_DRAG, `${which} ${index}`); e.dataTransfer.setData(FIELD_NAME_DRAG, v); e.dataTransfer.effectAllowed = "move"; }}
          onDrop={(e) => dropOn(e, { axis: which, index })}
          onKeyDown={(e) => {
            // The bar sends the focus back to its input on any key but ← →, Shift too, which would end the move before it starts
            if (movable && e.key === "Shift") e.stopPropagation();
            if (!movable || !e.shiftKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
            const to = index + (e.key === "ArrowLeft" ? -1 : 1);
            // The bar's own ← → then moves the focus with the chip; at either end nothing moves, and the focus stays
            if (to < 0 || to >= values.length) {
              e.preventDefault();
              e.stopPropagation();
              return;
            }
            onChange(moveField(question, { axis: which, index }, { axis: which, index: to }));
          }}
        />
      );
    });
  const fieldPicker = (which: "rows" | "columns", label: string, placeholder: string) => (
    <Autocomplete
      multiple
      size="small"
      disabled={disabled}
      options={fields.map((f) => f.name).filter((n) => !used.has(n) || question[which].includes(n))}
      groupBy={(n) => (latelySet.has(n) ? t("analysis.group.recent") : t(GROUP_KEYS[fieldByName.get(n)?.group ?? "survey"]))}
      // A survey has hundreds of fields once each code, level and range is counted: the list shows the questions themselves (and what was
      // used lately), and typing finds the rest
      filterOptions={(options, state) => {
        const typed = state.inputValue.trim().toLowerCase();
        return options.filter((n) => (typed ? n.toLowerCase().includes(typed) : latelySet.has(n) || !isVariant(fieldByName.get(n) ?? { id: "" })));
      }}
      slots={{ paper: FieldsPaper }}
      value={question[which]}
      onChange={(_, v) => set({ [which]: v } as Partial<Question>)}
      filterSelectedOptions
      renderValue={(values, getItemProps) => fieldChips(which, values, getItemProps)}
      renderInput={(params) => <TextField {...params} label={label} placeholder={question[which].length ? "" : placeholder} />}
      // A chip dropped anywhere else in the bar, an empty one too, goes last
      onDragOver={(e) => { if (!disabled && e.dataTransfer.types.includes(FIELD_DRAG)) e.preventDefault(); }}
      onDrop={(e) => dropOn(e, { axis: which, index: question[which].length })}
      sx={{ flex: "1 1 260px", minWidth: 220 }}
    />
  );
  return (
    <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1.5, alignItems: "flex-start" }} role="group" aria-label={t("analysis.q.label")}>
      <Autocomplete
        multiple
        size="small"
        disabled={disabled}
        options={measures.map((m) => m.id)}
        groupBy={(id) => t(MEASURE_KEYS[measureById.get(id)?.group ?? "plots"])}
        getOptionLabel={(id) => measureById.get(id)?.label ?? id}
        value={question.measures.filter((id) => measureById.has(id))}
        onChange={(_, v) => set({ measures: v })}
        filterSelectedOptions
        renderValue={(values, getItemProps) => chips(values, getItemProps, (id) => measureById.get(id)?.label ?? id)}
        renderInput={(params) => <TextField {...params} label={t("analysis.q.show")} placeholder={question.measures.length ? "" : t("analysis.q.showHint")} />}
        sx={{ flex: "1 1 260px", minWidth: 220 }}
      />
      {fieldPicker("rows", t("analysis.q.rows"), t("analysis.q.rowsHint"))}
      <Tooltip title={t("analysis.q.swap")}>
        <span>
          <IconButton aria-label={t("analysis.q.swap")} onClick={() => onChange(swapAxes(question))} disabled={disabled || (!question.rows.length && !question.columns.length)} sx={{ mt: 0.5 }}>
            <SwapHoriz />
          </IconButton>
        </span>
      </Tooltip>
      {fieldPicker("columns", t("analysis.q.columns"), t("analysis.q.columnsHint"))}
      <Box sx={{ display: "flex", gap: 1.5, flexWrap: "wrap", alignItems: "center", flex: "1 1 100%" }}>
        <ToggleButtonGroup size="small" exclusive value={question.chart} onChange={(_, v: string | null) => v && set({ chart: v })} aria-label={t("analysis.q.as")} disabled={disabled}>
          {CHARTS.map((c) => {
            // lines and areas join one row to the next: a trend only along time (the current one stays choosable)
            const off = "overTime" in c && !alongTime && question.chart !== c.id;
            return (
              <Tooltip key={c.id} title={off ? `${t(c.key)}: ${t("analysis.q.overTimeOnly")}` : t(c.key)}>
                <span style={{ display: "inline-flex" }}>
                  <ToggleButton value={c.id} aria-label={t(c.key)} disabled={disabled || off}>
                    {CHART_ICONS[c.id]}
                  </ToggleButton>
                </span>
              </Tooltip>
            );
          })}
        </ToggleButtonGroup>
        <TextField select size="small" label={t("analysis.q.order")} value={question.order} onChange={(e) => set({ order: e.target.value as Question["order"] })} disabled={disabled || !question.measures.length} sx={{ width: 220 }}>
          <MenuItem value="name">{t("analysis.q.orderName")}</MenuItem>
          <MenuItem value="desc">{t("analysis.q.orderDesc")}</MenuItem>
          <MenuItem value="asc">{t("analysis.q.orderAsc")}</MenuItem>
        </TextField>
        <FormControlLabel
          control={
            <Checkbox
              size="small"
              checked={hidesNoAnswer(question, none)}
              onChange={(e) => onChange(withNoAnswerHidden(question, none, e.target.checked))}
              disabled={disabled || (!question.rows.length && !question.columns.length)}
            />
          }
          label={<Typography variant="body2">{t("analysis.q.hideNone")}</Typography>}
          sx={{ mr: 0 }}
        />
        {onTotals && question.chart === "Datagrid" && (
          <FormControlLabel
            control={<Checkbox size="small" checked={!!totals} onChange={(e) => onTotals(e.target.checked)} disabled={disabled || !question.rows.length} />}
            label={<Typography variant="body2">{t("analysis.q.totals")}</Typography>}
            sx={{ mr: 0 }}
          />
        )}
        {onTop && (
          <>
            <Tooltip title={t("analysis.q.topHelp")} describeChild>
              <span>
                <Button size="small" color="inherit" startIcon={<FilterList />} onClick={(e) => setTopMenu(e.currentTarget)} disabled={disabled || !question.rows.length} aria-haspopup="menu" sx={{ textTransform: "none", color: "text.secondary" }}>
                  {t("analysis.q.top")}
                </Button>
              </span>
            </Tooltip>
            <Menu anchorEl={topMenu} open={topMenu !== null} onClose={() => setTopMenu(null)}>
              {TOPS.map((count) => (
                <MenuItem
                  key={count}
                  onClick={() => {
                    setTopMenu(null);
                    onTop(count);
                  }}
                >
                  {t("analysis.q.topN", { count })}
                </MenuItem>
              ))}
              <MenuItem
                onClick={() => {
                  setTopMenu(null);
                  onTop(null);
                }}
              >
                {t("analysis.q.topAll")}
              </MenuItem>
            </Menu>
          </>
        )}
      </Box>
    </Box>
  );
}
