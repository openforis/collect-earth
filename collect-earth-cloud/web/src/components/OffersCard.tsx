import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { acceptOffer, declineOffer, myOffers, type JoinedProject, type MyOffer } from "../api";
import { useApp } from "../appContext";
import { useT } from "../i18n";
import { myOfferText } from "../offersView";
import { navigate, pathFor } from "../router";
import { useLoad } from "../useLoad";
import { ErrorAlert } from "./ErrorAlert";

/**
 * The projects a coordinator added the person to, waiting for their answer (the server's routes/offers.ts), at the top
 * of the projects page: accept or decline each. A coordinator who accepts goes to the project; a collector or reviewer
 * is told where Collect Earth has it (they collect there). Nothing while there is none.
 */
export function OffersCard({ onJoined }: { onJoined: () => void }) {
  const t = useT();
  const { refreshMe } = useApp();
  const offers = useLoad(["app", "myOffers"], myOffers);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [joined, setJoined] = useState<JoinedProject | null>(null);

  const answer = async (offer: MyOffer, accept: boolean) => {
    setError(null);
    setJoined(null);
    setBusy(offer.id);
    try {
      if (accept) {
        const project = await acceptOffer(offer.id);
        await refreshMe();
        onJoined();
        if (project.role === "admin") {
          navigate(pathFor({ name: "project", projectId: project.projectId, tab: "progress" }));
          return;
        }
        setJoined(project);
      } else {
        await declineOffer(offer.id);
      }
      offers.reload();
    } catch (err) {
      setError(err);
      offers.reload();
    } finally {
      setBusy(null);
    }
  };

  if (offers.error && !offers.data) return <ErrorAlert error={offers.error} onRetry={offers.reload} />;
  const list = offers.data ?? [];
  if (list.length === 0 && !joined && !error) return null;
  return (
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: 3, borderColor: "primary.main" }} component="section" aria-labelledby="offers-title">
      <Typography variant="h2" id="offers-title" gutterBottom>
        {t("offers.mineTitle")}
      </Typography>
      <Stack spacing={1.5}>
        {list.map((offer) => (
          <Stack key={offer.id} direction={{ xs: "column", sm: "row" }} spacing={1.5} sx={{ alignItems: { sm: "center" }, justifyContent: "space-between" }}>
            <Typography sx={{ wordBreak: "break-word" }}>{myOfferText(t, offer)}</Typography>
            <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
              <Button variant="contained" disabled={busy !== null} onClick={() => void answer(offer, true)}>
                {t("offers.accept")}
              </Button>
              <Button disabled={busy !== null} onClick={() => void answer(offer, false)}>
                {t("offers.decline")}
              </Button>
            </Stack>
          </Stack>
        ))}
        {joined && (
          <Alert severity="success" role="status">
            {t("offers.joinedCollect", { project: joined.projectName, menu: `${t("join.menuFile")} › ${t("offers.menuSwitch")}` })}
          </Alert>
        )}
        {error !== null && (
          <Box>
            <ErrorAlert error={error} />
          </Box>
        )}
      </Stack>
    </Paper>
  );
}
