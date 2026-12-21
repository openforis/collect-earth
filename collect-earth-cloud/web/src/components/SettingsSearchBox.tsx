import Autocomplete from "@mui/material/Autocomplete";
import Box from "@mui/material/Box";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Search from "@mui/icons-material/Search";
import visuallyHidden from "@mui/utils/visuallyHidden";
import { useEffect, useMemo, useRef, useState } from "react";
import { useT, type MessageKey } from "../i18n";
import { requestReveal } from "../reveal";
import { navigate, pathFor, type ProjectTab } from "../router";
import { SETTING_PLACES } from "../settingsIndex";
import { searchSettings, type SearchContext, type SettingMatch, type SettingPlace } from "../settingsSearch";

/** The tabs' names, as the project's menu says them */
const TAB_KEYS: Record<ProjectTab, MessageKey> = {
  progress: "tab.progress",
  map: "tab.map",
  people: "tab.people",
  quality: "tab.quality",
  training: "tab.training",
  data: "tab.data",
  activity: "tab.activity",
  setup: "tab.setup",
};

/**
 * The project header's search for its options and settings (coordinators; reviewers within their tabs): what is typed
 * is looked for in the names and texts of the project's sections and cards, in the language chosen; choosing one opens
 * its page and shows it there (reveal.ts). Ctrl+K (⌘K) puts the focus in it.
 */
export function SettingsSearchBox({ projectId, context }: { projectId: string; context: SearchContext }) {
  const t = useT();
  const [input, setInput] = useState("");
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const where = useMemo(() => (place: SettingPlace) => {
    const tab = t(TAB_KEYS[place.tab]);
    return place.view ? `${tab} › ${t(`view.${place.tab}.${place.view}` as MessageKey)}` : tab;
  }, [t]);
  const matches = useMemo(() => searchSettings(SETTING_PLACES, input, context, (k) => t(k), where), [input, context, t, where]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        field.current?.focus();
        field.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (match: SettingMatch) => {
    setInput("");
    field.current?.blur();
    const { place } = match;
    navigate(pathFor({ name: "project", projectId, tab: place.tab, view: place.view }));
    requestReveal(place.id);
  };

  const query = input.trim();
  return (
    <Box sx={{ width: { xs: "100%", sm: 300 } }}>
      <Autocomplete<SettingMatch, false, false, false>
        options={matches}
        // searchSettings already chose and ordered them
        filterOptions={(list) => list}
        getOptionLabel={(m) => m.title}
        isOptionEqualToValue={(a, b) => a.place === b.place}
        value={null}
        inputValue={input}
        onInputChange={(_, value, reason) => {
          if (reason === "reset") return;
          setInput(value);
          setOpen(true);
        }}
        onChange={(_, match) => {
          if (match) go(match);
        }}
        autoHighlight
        // nothing typed: no list (the placeholder says what to type)
        open={open && query !== ""}
        onOpen={() => setOpen(true)}
        onClose={() => setOpen(false)}
        noOptionsText={t("settingsSearch.none", { q: query })}
        renderOption={(props, m) => {
          const { key: _key, ...rest } = props as typeof props & { key?: string };
          return (
            <Box component="li" {...rest} key={`${m.place.tab}/${m.place.view ?? ""}/${m.place.id}`} sx={{ display: "block !important" }}>
              <Typography sx={{ wordBreak: "break-word" }}>{m.title}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ wordBreak: "break-word" }}>
                {m.where}
              </Typography>
              {m.detail && (
                <Typography variant="caption" color="text.secondary" sx={{ display: "block", wordBreak: "break-word" }}>
                  {m.detail}
                </Typography>
              )}
            </Box>
          );
        }}
        renderInput={(params) => (
          <TextField
            {...params}
            inputRef={field}
            size="small"
            label={t("settingsSearch.label")}
            placeholder={t("settingsSearch.placeholder")}
            slotProps={{
              ...params.slotProps,
              input: {
                ...params.slotProps.input,
                startAdornment: (
                  <InputAdornment position="start" sx={{ ml: 0.5, mr: 0 }}>
                    <Search fontSize="small" aria-hidden />
                  </InputAdornment>
                ),
              },
              htmlInput: { ...params.slotProps.htmlInput, "aria-keyshortcuts": "Control+K Meta+K" },
            }}
          />
        )}
      />
      <Box component="span" role="status" aria-live="polite" sx={visuallyHidden}>
        {query === "" ? "" : matches.length === 0 ? t("settingsSearch.none", { q: query }) : t("settingsSearch.found", { n: String(matches.length) })}
      </Box>
    </Box>
  );
}
