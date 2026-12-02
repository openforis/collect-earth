import Accordion from "@mui/material/Accordion";
import AccordionDetails from "@mui/material/AccordionDetails";
import AccordionSummary from "@mui/material/AccordionSummary";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ExpandMore from "@mui/icons-material/ExpandMore";
import HelpOutline from "@mui/icons-material/HelpOutlineOutlined";
import { useState, type ReactNode } from "react";
import type { Verdict } from "../api";
import { useApp } from "../appContext";
import { LevelChip, MarginBar, TrendMark, VerdictChip } from "../components/Accuracy";
import { useT, type MessageKey } from "../i18n";
import { formatRate } from "../qualityView";
import { getWarningsGuideClosed, storeWarningsGuideClosed } from "../storage";
import { guideExamples, rangeText, type Level } from "../warningsView";

const LEVELS: readonly Level[] = ["problem", "look", "ok", "early", "none"];
const VERDICTS: readonly Verdict[] = ["below", "watch", "ok", "early"];

/** A sign as the page draws it, beside what it means; one under the other on a phone. */
function Row({ sign, children }: { sign: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "190px 1fr" }, gap: { xs: 0.5, sm: 2 }, alignItems: "start" }}>
      <Box sx={{ pt: 0.25 }}>{sign}</Box>
      <Typography variant="body2">{children}</Typography>
    </Box>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack spacing={1.25} component="section">
      <Typography variant="h3">{title}</Typography>
      {children}
    </Stack>
  );
}

/**
 * "How to read this page": every sign of Early warning drawn as the page draws it (the layers' states, the verdicts,
 * the bar with its margin of error and the target, the trends) with what it means in plain words, and the words the
 * page uses. Open until this browser closes it once; it stays one click away after that.
 */
export function WarningsGuide({ target }: { target: number }) {
  const t = useT();
  const { language } = useApp();
  const [open, setOpen] = useState(() => !getWarningsGuideClosed());
  const toggle = (next: boolean) => {
    setOpen(next);
    storeWarningsGuideClosed(!next);
  };
  const examples = guideExamples(target);
  const first = examples[0];
  return (
    // In a Box: the page's Stack spacing does not reach an Accordion's own margins.
    <Box>
      <Accordion variant="outlined" disableGutters expanded={open} onChange={(_, next) => toggle(next)} sx={{ borderRadius: 1, "&::before": { display: "none" } }}>
        <AccordionSummary expandIcon={<ExpandMore />} aria-controls="warnings-guide" id="warnings-guide-title" sx={{ px: 2 }}>
          <Box sx={{ display: "flex", gap: 1, alignItems: "center" }}>
            <HelpOutline fontSize="small" color="primary" aria-hidden />
            <Typography sx={{ fontWeight: 600 }}>{t("warn.guide.title")}</Typography>
          </Box>
        </AccordionSummary>
        <AccordionDetails id="warnings-guide" sx={{ px: 2, pb: 2 }}>
          <Stack spacing={3}>
            <Part title={t("warn.guide.levels")}>
              {LEVELS.map((level) => (
                <Row key={level} sign={<LevelChip level={level} />}>
                  {t(`level.help.${level}` as MessageKey)}
                </Row>
              ))}
            </Part>
            <Part title={t("warn.guide.verdicts")}>
              {VERDICTS.map((verdict) => (
                <Row key={verdict} sign={<VerdictChip verdict={verdict} />}>
                  {t(`accuracy.verdictHelp.${verdict}` as MessageKey)}
                </Row>
              ))}
            </Part>
            <Part title={t("warn.guide.bar")}>
              {examples.map((example) => (
                <Row key={example.verdict} sign={<MarginBar tally={example} target={target} />}>
                  <VerdictChip verdict={example.verdict} />
                </Row>
              ))}
              <Box component="ul" sx={{ m: 0, pl: 2.5, "& li": { mb: 0.5 } }}>
                <Typography component="li" variant="body2">
                  {t("warn.guide.bar.count", { agreeing: first.agreeing, count: first.compared })}
                </Typography>
                <Typography component="li" variant="body2">
                  {t("warn.guide.bar.dot", { pct: formatRate(first.agreeing / first.compared, language) })}
                </Typography>
                <Typography component="li" variant="body2">
                  {t("warn.guide.bar.band", { range: rangeText(first, language) })}
                </Typography>
                <Typography component="li" variant="body2">
                  {t("warn.guide.bar.line", { target: formatRate(target / 100, language) })}
                </Typography>
                <Typography component="li" variant="body2">
                  {t("warn.guide.bar.read")}
                </Typography>
              </Box>
            </Part>
            <Part title={t("warn.guide.trends")}>
              <Box sx={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
                <TrendMark trend="better" />
                <TrendMark trend="worse" />
                <TrendMark trend="same" />
              </Box>
              <Typography variant="body2">{t("accuracy.trendHelp")}</Typography>
            </Part>
            <Part title={t("warn.guide.words")}>
              {(["warn.guide.reference", "warn.guide.doubt", "warn.guide.among", "warn.guide.setAside"] as const).map((key) => {
                // "Term: what it means", the term in bold (French puts a space before the colon)
                const text = t(key);
                const term = /^(.+?)\s?:\s/.exec(text);
                return (
                  <Typography key={key} variant="body2">
                    {term ? (
                      <>
                        <Box component="span" sx={{ fontWeight: 600 }}>
                          {term[1]}
                        </Box>
                        {text.slice(term[1].length)}
                      </>
                    ) : (
                      text
                    )}
                  </Typography>
                );
              })}
            </Part>
            <Box>
              <Button size="small" onClick={() => toggle(false)}>
                {t("warn.guide.hide")}
              </Button>
            </Box>
          </Stack>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}
