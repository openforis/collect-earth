import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Collapse from "@mui/material/Collapse";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import ExpandMore from "@mui/icons-material/ExpandMore";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { useRevealRequest } from "../reveal";

/** Set by `OpenCards`: the cards inside show open, without the fold control. */
const Unfolded = createContext(false);

/**
 * Inside, folding cards show open with no fold control, except those marked `keepFolded`: for a page of one or two
 * cards (a Setup section), where folding only hides what the page is for.
 */
export function OpenCards({ children }: { children: ReactNode }) {
  return <Unfolded.Provider value>{children}</Unfolded.Provider>;
}

/**
 * A card whose content folds away under its title: for what is needed now and then (designing plots, the strata's
 * areas), so the page shows first what is used every day. Folded, its title says where things stand (`summary`).
 */
export function FoldingCard({ title, summary, defaultOpen = false, danger = false, keepFolded = false, lazy = false, anchor, children }: {
  title: string;
  /** Where the settings search takes people (data-setting): asked for, the card opens */
  anchor?: string;
  summary?: ReactNode;
  defaultOpen?: boolean;
  /** Deleting and the like: the border and title in the error colour */
  danger?: boolean;
  /** Folds even inside `OpenCards`: what is rare or dangerous */
  keepFolded?: boolean;
  /** Its content made only once it is first opened (a long one: the page shows sooner) */
  lazy?: boolean;
  children: ReactNode;
}) {
  const unfolded = useContext(Unfolded) && !keepFolded;
  const [open, setOpen] = useState(defaultOpen);
  const [opened, setOpened] = useState(defaultOpen);
  const id = useId();
  useRevealRequest(anchor, () => {
    setOpen(true);
    setOpened(true);
  });
  if (unfolded) return <OpenFrame title={title} danger={danger} anchor={anchor}>{children}</OpenFrame>;
  return (
    <Paper variant="outlined" component="section" aria-labelledby={`${id}-title`} data-setting={anchor} sx={danger ? { borderColor: "error.main" } : undefined}>
      <ButtonBase
        onClick={() => {
          setOpen(!open);
          setOpened(true);
        }}
        aria-expanded={open}
        aria-controls={`${id}-content`}
        sx={{ width: "100%", justifyContent: "flex-start", textAlign: "left", px: { xs: 2, sm: 3 }, py: 2, gap: 2, borderRadius: 1 }}
      >
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="h2" id={`${id}-title`} color={danger ? "error" : undefined}>{title}</Typography>
          {summary && !open && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{summary}</Typography>
          )}
        </Box>
        <ExpandMore aria-hidden sx={{ transition: "transform 150ms", transform: open ? "rotate(180deg)" : "none", color: "action.active" }} />
      </ButtonBase>
      <Collapse in={open} id={`${id}-content`} unmountOnExit={false}>
        <Box sx={{ px: { xs: 2, sm: 3 }, pb: { xs: 2, sm: 3 } }}>{!lazy || opened ? children : null}</Box>
      </Collapse>
    </Paper>
  );
}

/** A card with its title, open. */
function OpenFrame({ title, danger, anchor, children }: { title: string; danger: boolean; anchor?: string; children: ReactNode }) {
  const id = useId();
  return (
    <Paper variant="outlined" component="section" aria-labelledby={id} data-setting={anchor} sx={{ p: { xs: 2, sm: 3 }, ...(danger ? { borderColor: "error.main" } : {}) }}>
      <Typography variant="h2" id={id} color={danger ? "error" : undefined} sx={{ mb: 2 }}>
        {title}
      </Typography>
      {children}
    </Paper>
  );
}

/**
 * A card with its title: folded under it when `fold` is given (what the folded card says of where things stand),
 * else open as the page's other cards. Inside `OpenCards`, open whatever `fold` says unless `keepFolded`.
 */
export function CardFrame({ title, fold, danger = false, keepFolded = false, anchor, children }: {
  title: string;
  /** Where the settings search takes people (data-setting) */
  anchor?: string;
  fold?: ReactNode;
  danger?: boolean;
  keepFolded?: boolean;
  children: ReactNode;
}) {
  if (fold !== undefined) {
    return (
      <FoldingCard title={title} summary={fold} danger={danger} keepFolded={keepFolded} anchor={anchor}>
        {children}
      </FoldingCard>
    );
  }
  return <OpenFrame title={title} danger={danger} anchor={anchor}>{children}</OpenFrame>;
}
