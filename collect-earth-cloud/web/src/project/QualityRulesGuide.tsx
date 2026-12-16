import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ArrowDownward from "@mui/icons-material/ArrowDownward";
import ArrowForward from "@mui/icons-material/ArrowForward";
import { getQualitySettings, getReference, getSampling } from "../api";
import { useApp } from "../appContext";
import { Explain } from "../components/Explain";
import { formatNumber } from "../format";
import { useT, type MessageKey } from "../i18n";
import { requestReveal } from "../reveal";
import { linkProps, pathFor } from "../router";
import { useLoad } from "../useLoad";
import { checksState, referenceState, warningsState, type ToolState } from "./qualityRulesView";

/** The parts read as one line, its first letter a capital (each part is written to go anywhere in it) */
const sentence = (text: string, language: string) => text.charAt(0).toLocaleUpperCase(language) + text.slice(1);

/** One tool: its number, name, what it is for, whether it is on, and the way to its card below. */
function Tool({ n, title, what, state, anchor }: { n: number; title: MessageKey; what: MessageKey; state: ToolState | null; anchor: string }) {
  const t = useT();
  const { language } = useApp();
  const fmt = (values?: Record<string, number>) => Object.fromEntries(Object.entries(values ?? {}).map(([k, v]) => [k, formatNumber(v, language)]));
  return (
    <Stack component="li" direction="row" spacing={1.5} sx={{ alignItems: "flex-start" }}>
      <Box aria-hidden sx={{ flex: "none", width: 28, height: 28, borderRadius: "50%", bgcolor: "primary.main", color: "primary.contrastText",
        display: "grid", placeItems: "center", fontWeight: 600, fontSize: "0.9rem", mt: 0.25 }}>
        {n}
      </Box>
      <Stack spacing={0.5} sx={{ minWidth: 0, flex: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap", rowGap: 0.5 }}>
          <Typography variant="h3" sx={{ fontSize: "1rem", fontWeight: 600 }}>{t(title)}</Typography>
          {state && (
            <Chip size="small" color={state.on ? "success" : "default"} variant={state.on ? "filled" : "outlined"}
              label={t(state.on ? "rules.on" : "rules.off")} data-testid={`rules-state-${anchor}`} />
          )}
        </Stack>
        <Typography variant="body2">{t(what)}</Typography>
        {state && (
          <Typography variant="body2" color="text.secondary">
            {sentence(state.parts.map((p) => t(p.key, fmt(p.values))).join(" · "), language)}
          </Typography>
        )}
      </Stack>
      <Button size="small" endIcon={<ArrowDownward />} onClick={() => requestReveal(anchor)} sx={{ flex: "none", whiteSpace: "nowrap" }}>
        {t("rules.go")}
      </Button>
    </Stack>
  );
}

/**
 * The top of Setup › Quality rules: the three tools set below, in plain words, whether each is on, and what becomes of
 * them when the plots change. It reads the answers the cards below load (the same cache), so it adds no request.
 */
export function QualityRulesGuide({ projectId }: { projectId: string }) {
  const t = useT();
  const sampling = useLoad(["project", projectId, "getSampling"], () => getSampling(projectId));
  const reference = useLoad(["project", projectId, "getReference"], () => getReference(projectId));
  const settings = useLoad(["project", projectId, "getQualitySettings"], () => getQualitySettings(projectId));
  const refState = reference.data ? referenceState(reference.data) : null;
  return (
    <Paper variant="outlined" component="section" aria-labelledby="rules-guide-title" sx={{ p: { xs: 2, sm: 3 } }} data-testid="rules-guide">
      <Stack spacing={2}>
        <Typography variant="h2" id="rules-guide-title">{t("rules.title")}</Typography>
        <Typography>{t("rules.intro")}</Typography>
        <Stack component="ol" spacing={2} sx={{ listStyle: "none", m: 0, p: 0 }}>
          <Tool n={1} title="checks.title" what="rules.checks" state={sampling.data ? checksState(sampling.data) : null} anchor="setup-checks" />
          <Tool n={2} title="reference.title" what="rules.reference" state={refState} anchor="reference-title" />
          <Tool n={3} title="rules.warnings" what="rules.warningsWhat" state={settings.data ? warningsState(settings.data, refState) : null} anchor="setup-accuracy" />
        </Stack>
        <Explain variant="body2" text={t("rules.plotsChange.short")} more={t("rules.plotsChange")} />
        <Box>
          <Button size="small" variant="outlined" endIcon={<ArrowForward />} {...linkProps(pathFor({ name: "project", projectId, tab: "quality", view: "review" }))}>
            {t("rules.results")}
          </Button>
        </Box>
      </Stack>
    </Paper>
  );
}
