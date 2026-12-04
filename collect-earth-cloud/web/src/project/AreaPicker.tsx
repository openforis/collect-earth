import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { ApiError, gridAreas, type GridAreas } from "../api";
import { ErrorAlert } from "../components/ErrorAlert";
import { useT } from "../i18n";
import { useLoad } from "../useLoad";

type Area = GridAreas["areas"][number];
const NONE: GridAreas = { areas: [] };

/** A country, then optionally a province and a district (GAUL, from the Explorer's server); `onPick` with the smallest chosen. */
export function AreaPicker({ projectId, disabled, onPick }: { projectId: string; disabled: boolean; onPick: (level: 0 | 1 | 2, area: Area) => void }) {
  const t = useT();
  const [country, setCountry] = useState<Area | null>(null);
  const [province, setProvince] = useState<Area | null>(null);
  const [district, setDistrict] = useState<Area | null>(null);
  const countries = useLoad(["project", projectId, "gridAreas", 0], () => gridAreas(projectId, 0));
  // The Explorer answers 404 for an area with no smaller areas in it: an empty list, not an error.
  const within = (level: 1 | 2, parent: Area | null) =>
    parent ? gridAreas(projectId, level, parent.code).catch((e: unknown) => (e instanceof ApiError && e.status === 404 ? NONE : Promise.reject(e))) : Promise.resolve(NONE);
  const provinces = useLoad(["project", projectId, "gridAreas", 1, country?.code ?? null], () => within(1, country));
  const districts = useLoad(["project", projectId, "gridAreas", 2, province?.code ?? null], () => within(2, province));
  const chosen: [0 | 1 | 2, Area] | null = district ? [2, district] : province ? [1, province] : country ? [0, country] : null;

  const select = (label: string, list: typeof countries, value: Area | null, onChange: (a: Area | null) => void, off: boolean, all = false) => (
    <Autocomplete
      options={list.data?.areas ?? []}
      loading={list.loading}
      value={value}
      onChange={(_, a) => onChange(a)}
      getOptionLabel={(a) => a.name}
      getOptionKey={(a) => a.code}
      isOptionEqualToValue={(a, b) => a.code === b.code}
      disabled={disabled || off}
      renderInput={(params) => <TextField {...params} size="small" label={label} placeholder={all && value === null ? t("sigrid.all") : undefined} />}
      sx={{ flex: 1 }}
    />
  );
  return (
    <Stack spacing={1.5}>
      <Typography color="text.secondary">{t("grid.pick")}</Typography>
      <Stack direction={{ xs: "column", md: "row" }} spacing={2}>
        {select(t("sigrid.country"), countries, country, (a) => (setCountry(a), setProvince(null), setDistrict(null)), false)}
        {select(t("grid.province"), provinces, province, (a) => (setProvince(a), setDistrict(null)), !country, true)}
        {select(t("grid.district"), districts, district, setDistrict, !province, true)}
      </Stack>
      <ErrorAlert error={countries.error ?? provinces.error ?? districts.error} />
      <Box>
        <Button variant="outlined" disabled={disabled || !chosen} onClick={() => chosen && onPick(...chosen)}>
          {t("grid.use")}
        </Button>
      </Box>
    </Stack>
  );
}
