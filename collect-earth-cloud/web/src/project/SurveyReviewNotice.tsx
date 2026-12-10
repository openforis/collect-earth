// The project page's side of the survey review in the background (docs/plans/2026-12-08-survey-review.md, "In the
// background"): it watches the project's review, which keeps a review running on its way while the project is open on
// any of its pages, and says when one ends, with a way to its suggestions; unless the Review panel shows it already.

import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Portal from "@mui/material/Portal";
import Snackbar from "@mui/material/Snackbar";
import Close from "@mui/icons-material/Close";
import { useEffect, useRef, useState } from "react";
import type { SurveyLastReviewAnswer } from "../api";
import { useT } from "../i18n";
import { reviewEnded } from "./surveyReviewNoticeView";
import { openSurveyReview, reviewPanelShown, useSurveyReviewWatch } from "./surveyReviewWatch";

export function SurveyReviewNotice({ projectId }: { projectId: string }) {
  const t = useT();
  const { data } = useSurveyReviewWatch(projectId);
  const before = useRef<SurveyLastReviewAnswer | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    const ended = reviewEnded(before.current, data);
    if (data) before.current = data;
    if (!ended || reviewPanelShown(projectId)) return;
    setNotice(
      ended.kind === "failed"
        ? t("survey.review.endedFailed")
        : ended.failedParts > 0
          ? t("survey.review.endedPartly", { count: ended.count, failed: ended.failedParts })
          : t("survey.review.ended", { count: ended.count }),
    );
  }, [data, projectId, t]);
  // Over everything, the designer too (it makes the page under it inert): the notice stays until it is closed
  return (
    <Portal>
      <Snackbar
        open={notice !== null}
        onClose={(_, reason) => {
          if (reason !== "clickaway") setNotice(null);
        }}
        message={notice ?? ""}
        anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
        // Above the designer's bar of Save and Close (and any page's last line)
        sx={{ bottom: { xs: 96, sm: 96 } }}
        action={
          <>
            <Button
              color="inherit"
              size="small"
              onClick={() => {
                setNotice(null);
                openSurveyReview(projectId);
              }}
            >
              {t("survey.review.open")}
            </Button>
            <IconButton color="inherit" size="small" aria-label={t("common.close")} onClick={() => setNotice(null)}>
              <Close fontSize="small" />
            </IconButton>
          </>
        }
      />
    </Portal>
  );
}
