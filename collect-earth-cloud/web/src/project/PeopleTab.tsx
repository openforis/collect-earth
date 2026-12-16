import PersonAdd from "@mui/icons-material/PersonAddAlt";
import PersonSearch from "@mui/icons-material/PersonSearch";
import Alert from "@mui/material/Alert";
import Chip from "@mui/material/Chip";
import Grid from "@mui/material/Grid";
import LinearProgress from "@mui/material/LinearProgress";
import MuiLink from "@mui/material/Link";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import FormControl from "@mui/material/FormControl";
import FormHelperText from "@mui/material/FormHelperText";
import IconButton from "@mui/material/IconButton";
import InputLabel from "@mui/material/InputLabel";
import List from "@mui/material/List";
import ListItem from "@mui/material/ListItem";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import Delete from "@mui/icons-material/Delete";
import PersonOffOutlined from "@mui/icons-material/PersonOffOutlined";
import Undo from "@mui/icons-material/Undo";
import MoreVert from "@mui/icons-material/MoreVert";
import Download from "@mui/icons-material/Download";
import WarningAmber from "@mui/icons-material/WarningAmber";
import Link from "@mui/icons-material/Link";
import SwapHoriz from "@mui/icons-material/SwapHoriz";
import LinkOff from "@mui/icons-material/LinkOff";
import { ViewTabs } from "../components/ViewTabs";
import { useState, type FormEvent } from "react";
import { FormerMembers } from "../components/FormerMembers";
import { AddPersonDialog, WaitingList } from "../components/AddPeople";
import { MovePlotsDialog } from "../components/MovePlotsDialog";
import {
  cancelOffer,
  createInvite,
  getPeople,
  listOffers,
  type OfferRow,
  listCsvFiles,
  type PeopleAnswer,
  type PeopleInvite,
  type PersonRow,
  listInvites,
  listMembers,
  removeMember,
  setMemberExcluded,
  revokeInvite,
  ROLES,
  setMemberRole,
  type Invite,
  type Member,
  type NewInvite,
  type Role,
} from "../api";
import { useApp } from "../appContext";
import { ErrorAlert } from "../components/ErrorAlert";
import { Explain } from "../components/Explain";
import { Username } from "../components/Username";
import { JoinSteps } from "../components/JoinSteps";
import { RolesLink } from "../components/Roles";
import { Loading } from "../components/Loading";
import { AsOf, ChartOrTable, ColumnChart, ValuesTable } from "../components/PeopleCharts";
import { formatDate, formatDay, formatNumber } from "../format";
import { useT, type MessageKey } from "../i18n";
import {
  agoText,
  filterPeople,
  checksLeftText,
  finishWhen,
  inviteRowText,
  invitesShown,
  lastToFinish,
  perDayText,
  sortPeople,
  sortWorkload,
  statusChip,
  statusSyncLevel,
  withoutPace,
  workloadLine,
  workloadRows,
  type SortKey,
  type StatusFilter,
  type WorkloadSortKey,
  withPlotsGiven,
} from "../peopleView";
import { browserTimeZone, dayText, percentText } from "../progressView";
import { formatRate } from "../qualityView";
import { linkProps, pathFor, type ProjectView } from "../router";
import { useDownload } from "./useDownload";
import { useLoad } from "../useLoad";
import { GivePlotsDialog } from "./GivePlotsDialog";
import { ProjectPlotsCard } from "./ProjectPlotsCard";
import { TeamTimeSpent } from "../components/TimeSpent";

const EXPIRY_CHOICES = [1, 7, 30, 0] as const; // days; 0 = never

/** The plots choice of the invitation form: none, a file whole, or a number of plots each of a file */
type PlotsChoice = "" | `whole:${string}` | `share:${string}`;
/** The plots choice of a share of the project's plots (not a plot file's id: those are uuids) */
const PROJECT_SHARE = "project";

function InviteForm({ projectId, onCreated }: { projectId: string; onCreated: (invite: NewInvite) => void }) {
  const t = useT();
  const [role, setRole] = useState<Role>("operator");
  const [maxUses, setMaxUses] = useState("10");
  const files = useLoad(["project", projectId, "listCsvFiles"], () => listCsvFiles(projectId));
  const [plots, setPlots] = useState<PlotsChoice>("");
  const [perPerson, setPerPerson] = useState("50");
  const [badCount, setBadCount] = useState(false);
  const [expiry, setExpiry] = useState<number>(30);
  const [error, setError] = useState<unknown>(null);
  const [badUses, setBadUses] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const uses = Number(maxUses);
    if (!Number.isInteger(uses) || uses < 1 || uses > 10000) {
      setBadUses(true);
      return;
    }
    const [mode, csvFileId] = plots === "" ? [null, null] : (plots.split(":") as ["whole" | "share", string]);
    const count = Number(perPerson);
    if (role === "operator" && mode === "share" && (!Number.isInteger(count) || count < 1 || count > 100000)) {
      setBadCount(true);
      return;
    }
    setBusy(true);
    try {
      // share:project: a share of the project's plots, every plot file (one set of plots)
      const given =
        role === "operator" && mode && csvFileId
          ? { csvFileId: csvFileId === PROJECT_SHARE ? null : csvFileId, mode, count: mode === "share" ? count : null }
          : null;
      onCreated(await createInvite(projectId, { role, maxUses: uses, expiresInDays: expiry || null, plots: given }));
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack component="form" spacing={2} onSubmit={submit} noValidate>
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
        <FormControl fullWidth>
          <InputLabel id="invite-role">{t("people.role")}</InputLabel>
          <Select labelId="invite-role" label={t("people.role")} value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => (
              <MenuItem key={r} value={r}>
                {t(`role.${r}`)}
              </MenuItem>
            ))}
          </Select>
          <FormHelperText>
            {t(`role.${role}.help`)} <RolesLink role="admin" />
          </FormHelperText>
        </FormControl>
        <TextField
          label={t("people.maxUses")}
          type="number"
          value={maxUses}
          onChange={(e) => {
            setMaxUses(e.target.value);
            setBadUses(false);
          }}
          error={badUses}
          helperText={badUses ? t("people.maxUsesBad") : t("people.maxUsesHelp")}
          slotProps={{ htmlInput: { min: 1, max: 10000, inputMode: "numeric" } }}
        />
        <FormControl fullWidth>
          <InputLabel id="invite-expiry">{t("people.expires")}</InputLabel>
          <Select labelId="invite-expiry" label={t("people.expires")} value={expiry} onChange={(e) => setExpiry(Number(e.target.value))}>
            {EXPIRY_CHOICES.map((days) => (
              <MenuItem key={days} value={days}>
                {days === 0 ? t("people.expiresNever") : t(`people.expires${days}`)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      </Stack>
      {/* plots are for the people who collect */}
      {role === "operator" && (files.data ?? []).length > 0 && (
        <Stack direction={{ xs: "column", sm: "row" }} spacing={2}>
          <FormControl fullWidth>
            <InputLabel id="invite-plots">{t("people.plots")}</InputLabel>
            <Select labelId="invite-plots" label={t("people.plots")} value={plots} onChange={(e) => setPlots(e.target.value as PlotsChoice)}>
              <MenuItem value="">{t("people.plotsNone")}</MenuItem>
              <MenuItem value={`share:${PROJECT_SHARE}`}>{t("people.plotsShareProject")}</MenuItem>
              {(files.data ?? []).flatMap((f) => [
                // a divided file is shared out only by number: its plots are each someone's
                ...(f.divided ? [] : [<MenuItem key={`whole:${f.id}`} value={`whole:${f.id}`}>{t("people.plotsWhole", { file: f.filename })}</MenuItem>]),
                <MenuItem key={`share:${f.id}`} value={`share:${f.id}`}>
                  {t("people.plotsShare", { file: f.filename })} {f.divided ? t("people.plotsDivided") : ""}
                </MenuItem>,
              ])}
            </Select>
            <FormHelperText>{t("people.plotsHelp")}</FormHelperText>
          </FormControl>
          {plots.startsWith("share:") && (
            <TextField
              label={t("people.plotsCount")}
              type="number"
              value={perPerson}
              onChange={(e) => {
                setPerPerson(e.target.value);
                setBadCount(false);
              }}
              error={badCount}
              helperText={badCount ? t("people.plotsCountBad") : undefined}
              slotProps={{ htmlInput: { min: 1, max: 100000, inputMode: "numeric" } }}
              sx={{ minWidth: 160 }}
            />
          )}
        </Stack>
      )}
      <ErrorAlert error={error} />
      <Box>
        <Button type="submit" variant="contained" startIcon={<Link />} disabled={busy}>
          {t("people.makeLink")}
        </Button>
      </Box>
    </Stack>
  );
}

function InviteList({ invites, onRevoke }: { invites: PeopleInvite[]; onRevoke: (invite: Invite) => void }) {
  const t = useT();
  const { language } = useApp();
  if (invites.length === 0) return <Typography color="text.secondary">{t("people.noInvites")}</Typography>;
  return (
    <List disablePadding>
      {invites.map((invite) => (
        <ListItem
          key={invite.id}
          divider
          secondaryAction={
            <Tooltip title={t("people.revoke")}>
              <IconButton edge="end" aria-label={t("people.revoke")} onClick={() => onRevoke(invite)}>
                <LinkOff />
              </IconButton>
            </Tooltip>
          }
        >
          <ListItemText
            primary={inviteRowText(t, invite)}
            secondary={[
              invite.createdAt !== null ? t("people.inviteMade", { date: formatDay(invite.createdAt, language) }) : null,
              invite.expiresAt !== null ? t("people.inviteExpires", { date: formatDay(invite.expiresAt, language) }) : t("people.inviteNoExpiry"),
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        </ListItem>
      ))}
    </List>
  );
}

function MemberList({ projectId, members, people, onChanged, onGiven }: {
  projectId: string;
  members: Member[];
  /** Their plots; null until loaded */
  people: readonly PersonRow[] | null;
  onChanged: () => void;
  onGiven: (userId: string, count: number) => void;
}) {
  const t = useT();
  const { me, language } = useApp();
  // Plots can be given once the project has some (the same answer as ProjectPlotsCard's)
  const files = useLoad(["project", projectId, "listCsvFiles"], () => listCsvFiles(projectId));
  const hasPlots = (files.data?.length ?? 0) > 0;
  const plotsOf = new Map((people ?? []).map((p) => [p.userId, p.plots]));
  const [giving, setGiving] = useState<Member | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  // The "⋮" menu of a row: leave out of the results (or put back), remove.
  const [menu, setMenu] = useState<{ anchor: HTMLElement; member: Member } | null>(null);
  // Leaving someone out of the results: who, and the reason being typed.
  const [excluding, setExcluding] = useState<Member | null>(null);
  const [reason, setReason] = useState("");

  const changeRole = async (member: Member, role: Role) => {
    setError(null);
    setNotice(null);
    try {
      await setMemberRole(projectId, member.userId, role);
      setNotice(t("people.roleChanged", { name: member.username, role: t(`role.${role}`) }));
      onChanged();
    } catch (err) {
      setError(err);
    }
  };
  const exclude = async (member: Member, excluded: boolean) => {
    setExcluding(null);
    setError(null);
    setNotice(null);
    try {
      await setMemberExcluded(projectId, member.userId, excluded, reason);
      setNotice(t(excluded ? "people.excludedDone" : "people.includedDone", { name: member.username }));
      onChanged();
    } catch (err) {
      setError(err);
    }
  };
  const remove = async (member: Member) => {
    setRemoving(null);
    setError(null);
    setNotice(null);
    try {
      await removeMember(projectId, member.userId);
      setNotice(t("people.removed", { name: member.username }));
      onChanged();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Stack spacing={2}>
      {members.length <= 1 && <Alert severity="info">{t("people.onlyYou")}</Alert>}
      <List disablePadding>
        {members.map((member) => (
          <ListItem key={member.userId} divider sx={{ gap: 2, flexWrap: "wrap", pr: 0 }}>
            <ListItemText
              primary={
                <>
                  <MuiLink {...linkProps(pathFor({ name: "person", projectId, userId: member.userId }))}>
                    <Username name={member.username} />
                  </MuiLink>
                  {member.userId === me?.userId && ` ${t("people.you")}`}
                </>
              }
              secondary={
                member.disabled || member.excluded ? (
                  <>
                    {member.disabled && <Chip component="span" size="small" label={t("people.disabledBadge")} sx={{ mt: 0.5, mr: 0.5 }} />}
                    {member.excluded && (
                      <Chip
                        component="span"
                        size="small"
                        color="warning"
                        label={member.excluded.reason ? t("people.excludedBadgeReason", { reason: member.excluded.reason }) : t("people.excludedBadge")}
                        sx={{ mt: 0.5, maxWidth: "100%" }}
                      />
                    )}
                  </>
                ) : undefined
              }
              sx={{ flex: "1 1 160px", overflowWrap: "break-word" }}
            />
            {hasPlots && plotsOf.has(member.userId) && (
              <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: "tabular-nums" }} data-testid="member-plots">
                {t("people.plotsFigures", {
                  assigned: formatNumber(plotsOf.get(member.userId)!.assigned, language),
                  submitted: formatNumber(plotsOf.get(member.userId)!.submitted, language),
                })}
              </Typography>
            )}
            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
              {hasPlots && !member.disabled && (
                <Button size="small" onClick={() => setGiving(member)} aria-label={t("people.givePlotsTo", { name: member.username })} sx={{ whiteSpace: "nowrap" }}>
                  {t("people.givePlots")}
                </Button>
              )}
              <Select
                size="small"
                value={member.role}
                onChange={(e) => void changeRole(member, e.target.value as Role)}
                slotProps={{ input: { "aria-label": t("people.changeRole", { name: member.username }) } }}
                sx={{ minWidth: 150 }}
              >
                {ROLES.map((r) => (
                  <MenuItem key={r} value={r}>
                    {t(`role.${r}`)}
                  </MenuItem>
                ))}
              </Select>
              <IconButton
                aria-label={t("people.actionsFor", { name: member.username })}
                aria-haspopup="menu"
                onClick={(e) => setMenu({ anchor: e.currentTarget, member })}
              >
                <MoreVert />
              </IconButton>
            </Stack>
          </ListItem>
        ))}
      </List>
      <Menu anchorEl={menu?.anchor} open={menu !== null} onClose={() => setMenu(null)}>
        {menu?.member.excluded ? (
          <MenuItem onClick={() => (setMenu(null), void exclude(menu.member, false))}>
            <ListItemIcon>
              <Undo fontSize="small" />
            </ListItemIcon>
            {t("people.menuInclude")}
          </MenuItem>
        ) : (
          <MenuItem onClick={() => menu && (setMenu(null), setReason(""), setExcluding(menu.member))}>
            <ListItemIcon>
              <PersonOffOutlined fontSize="small" />
            </ListItemIcon>
            {t("people.menuExclude")}
          </MenuItem>
        )}
        <MenuItem onClick={() => menu && (setMenu(null), setRemoving(menu.member))} sx={{ color: "error.main" }}>
          <ListItemIcon>
            <Delete fontSize="small" color="error" />
          </ListItemIcon>
          {t("people.menuRemove")}
        </MenuItem>
      </Menu>
      {notice && (
        <Alert severity="success" role="status">
          {notice}
        </Alert>
      )}
      <ErrorAlert error={error} />
      {giving && <GivePlotsDialog projectId={projectId} person={giving} onClose={() => setGiving(null)} onGiven={(count) => onGiven(giving.userId, count)} />}
      <Dialog open={excluding !== null} onClose={() => setExcluding(null)}>
        <DialogTitle>{excluding && t("people.excludeTitle", { name: excluding.username })}</DialogTitle>
        <DialogContent>
          <DialogContentText>{excluding && t("people.excludeText", { name: excluding.username })}</DialogContentText>
          <TextField
            label={t("people.excludeReason")}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            fullWidth
            margin="normal"
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setExcluding(null)}>{t("common.cancel")}</Button>
          <Button color="warning" variant="contained" onClick={() => excluding && void exclude(excluding, true)}>
            {t("people.excludeConfirm")}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={removing !== null} onClose={() => setRemoving(null)}>
        <DialogTitle>{removing && t("people.removeTitle", { name: removing.username })}</DialogTitle>
        <DialogContent>
          <DialogContentText>{removing && t("people.removeText", { name: removing.username })}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRemoving(null)}>{t("common.cancel")}</Button>
          <Button color="error" variant="contained" onClick={() => removing && void remove(removing)}>
            {t("common.remove")}
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

/** This week: plots submitted each of the last 7 days, and who was the most and the least active. */
function WeekSection({ projectId, data }: { projectId: string; data: PeopleAnswer }) {
  const t = useT();
  const { language } = useApp();
  const n = (v: number) => formatNumber(v, language);
  const { week } = data;
  const total = week.days.reduce((s, d) => s + d.submitted, 0);
  const plots = (count: number) => t(count === 1 ? "person.plotsOne" : "person.plotsMany", { n: n(count) });
  const people = (list: typeof week.mostActive) => (
    <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
      {list.map((p) => (
        <Typography component="li" key={p.userId} sx={{ overflowWrap: "break-word" }}>
          <MuiLink {...linkProps(pathFor({ name: "person", projectId, userId: p.userId }))}>
            <Username name={p.username} />
          </MuiLink>
          <Box component="span" sx={{ color: "text.secondary" }}>
            {" "}
            · {plots(p.submitted)}
          </Box>
        </Typography>
      ))}
    </Box>
  );
  return (
    <Paper variant="outlined" component="section" aria-labelledby="people-week" sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h2" id="people-week" gutterBottom>
        {t("peopleWeek.title")}
      </Typography>
      <Explain sx={{ mb: 2 }} text={t("peopleWeek.explain.short", { n: n(total) })} more={t("peopleWeek.explain", { n: n(total), zone: data.timeZone })} />
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartOrTable
            label={t("peopleWeek.title")}
            chart={
              <ColumnChart
                ariaLabel={t("peopleWeek.title")}
                height={150}
                columns={week.days.map((d) => ({
                  label: new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" }).format(Date.parse(`${d.date}T12:00:00Z`)),
                  value: d.submitted,
                  always: true,
                  title: `${dayText(d.date, language)}: ${plots(d.submitted)}`,
                }))}
              />
            }
            table={<ValuesTable head={[t("progress.dayColumn"), t("progress.dayCount")]} rows={[...week.days].reverse().map((d) => ({ label: dayText(d.date, language), value: n(d.submitted) }))} />}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Typography variant="h3" gutterBottom>
            {t("peopleWeek.most")}
          </Typography>
          {week.mostActive.length === 0 ? <Typography color="text.secondary">{t("peopleWeek.nobody")}</Typography> : people(week.mostActive)}
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 3 }}>
          <Typography variant="h3" gutterBottom>
            {t("peopleWeek.least")}
          </Typography>
          {week.leastActive.length === 0 ? (
            <Typography color="text.secondary">{t("peopleWeek.nobodyLeft")}</Typography>
          ) : (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                {t("peopleWeek.leastHelp")}
              </Typography>
              {people(week.leastActive)}
            </>
          )}
        </Grid>
      </Grid>
    </Paper>
  );
}

/** The people tables' name column stays in view while the table is scrolled sideways (a phone) */
const NAME_COLUMN = { position: "sticky", left: 0, zIndex: 1, bgcolor: "background.paper" } as const;

const WORKLOAD_COLUMNS: { key: WorkloadSortKey; label: MessageKey; align?: "right" }[] = [
  { key: "username", label: "peopleTable.name" },
  { key: "left", label: "peopleTable.title.workloadLeft", align: "right" },
  { key: "done", label: "peopleTable.title.workloadDone" },
  { key: "pace", label: "peopleTable.title.workloadPace", align: "right" },
  { key: "finish", label: "peopleTable.title.workloadFinish" },
];

/**
 * The workload board: for each collector, the plots still to assess, done, their pace of the last 7 days and the day
 * they would finish at that pace (who would finish last first), and "Move plots…" to give some of theirs to someone.
 */
function WorkloadSection({ projectId, data, onMoved }: { projectId: string; data: PeopleAnswer; onMoved: () => void }) {
  const t = useT();
  const { language } = useApp();
  const n = (v: number) => formatNumber(v, language);
  const [sort, setSort] = useState<{ key: WorkloadSortKey; direction: "asc" | "desc" }>({ key: "finish", direction: "desc" });
  const [moving, setMoving] = useState<PersonRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const all = workloadRows(data.people, data.today);
  const rows = sortWorkload(all, sort.key, sort.direction);
  const last = lastToFinish(all);
  const noPace = withoutPace(all);
  const anyLeft = all.some((w) => w.left > 0);
  // The bar: how long each takes, against the longest dated finish (no pace: full, as it never ends at this pace).
  const longest = Math.max(1, ...all.map((w) => (w.left > 0 && w.daysLeft !== null ? w.daysLeft : 0)));
  const onSort = (key: WorkloadSortKey) =>
    setSort((s) => ({ key, direction: s.key === key ? (s.direction === "asc" ? "desc" : "asc") : key === "username" ? "asc" : "desc" }));
  return (
    <Paper variant="outlined" component="section" aria-labelledby="people-workload" sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h2" id="people-workload" gutterBottom>
        {t("peopleTable.title.workload")}
      </Typography>
      <Explain sx={{ mb: 2 }} text={t("peopleTable.title.workloadShort")} more={t("peopleTable.title.workloadExplain")} />
      <AsOf asOf={data.asOf} />
      {all.length === 0 ? (
        <Typography color="text.secondary">{t("peopleTable.title.workloadNobody")}</Typography>
      ) : (
        <>
          <Stack spacing={1} sx={{ mb: 2 }}>
            {/* "Nobody has plots left" was said with checks still to make (the table's "and 1 check to make") */}
            {!anyLeft && <Alert severity={all.some((w) => w.checksLeft > 0) ? "info" : "success"}>{t(all.some((w) => w.checksLeft > 0) ? "peopleTable.title.workloadChecksOnly" : "peopleTable.title.workloadAllDone")}</Alert>}
            {last && (
              <Typography>
                {t("peopleTable.title.workloadSummary", { date: dayText(last.date, language), name: last.last.username })}
              </Typography>
            )}
            {noPace > 0 && <Alert severity="warning">{t("peopleTable.title.workloadNoPace", { n: n(noPace) })}</Alert>}
          </Stack>
          {/* On a phone: one stacked row per person (the table does not fit) */}
          <Box component="ul" sx={{ display: { xs: "block", sm: "none" }, listStyle: "none", m: 0, p: 0, border: 1, borderColor: "divider", borderRadius: 1 }}>
            {rows.map((w, i) => {
              const row = data.people.find((p) => p.userId === w.userId) as PersonRow;
              const isLast = w.left > 0 && w.daysLeft !== null && last !== null && last.last.userId === w.userId;
              return (
                <Box component="li" key={w.userId} sx={{ px: 1.5, py: 1, borderTop: i > 0 ? 1 : 0, borderColor: "divider" }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: "center", flexWrap: "wrap" }}>
                    <MuiLink {...linkProps(pathFor({ name: "person", projectId, userId: w.userId }))}>
                      <Username name={w.username} />
                    </MuiLink>
                    {isLast && <Chip size="small" color="warning" label={t("peopleTable.title.workloadLast")} />}
                  </Stack>
                  <Typography variant="body2" color="text.secondary" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {workloadLine(t, w, language, (d) => dayText(d, language))}
                  </Typography>
                  {w.left > 0 && (
                    <Button
                      size="small"
                      startIcon={<SwapHoriz />}
                      onClick={() => (setNotice(null), setMoving(row))}
                      aria-label={t("peopleTable.title.workloadMoveLabel", { name: w.username })}
                      sx={{ whiteSpace: "nowrap", ml: -0.5 }}
                    >
                      {t("peopleTable.title.workloadMove")}
                    </Button>
                  )}
                </Box>
              );
            })}
          </Box>
          <TableContainer sx={{ display: { xs: "none", sm: "block" }, border: 1, borderColor: "divider", borderRadius: 1 }}>
            <Table size="small" sx={{ "& th, & td": { px: 1 } }}>
              <TableHead>
                <TableRow>
                  {WORKLOAD_COLUMNS.map((c) => (
                    <TableCell key={c.key} align={c.align} sortDirection={sort.key === c.key ? sort.direction : false} sx={{ verticalAlign: "bottom", lineHeight: 1.3, ...(c.key === "username" ? NAME_COLUMN : {}) }}>
                      <TableSortLabel active={sort.key === c.key} direction={sort.key === c.key ? sort.direction : "asc"} onClick={() => onSort(c.key)}>
                        {t(c.label)}
                      </TableSortLabel>
                    </TableCell>
                  ))}
                  <TableCell sx={{ verticalAlign: "bottom" }}>{t("peopleTable.title.workloadActions")}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((w) => {
                  const row = data.people.find((p) => p.userId === w.userId) as PersonRow;
                  const isLast = w.left > 0 && (w.daysLeft === null || (last !== null && last.last.userId === w.userId));
                  const bar = w.left <= 0 ? 0 : w.daysLeft === null ? 100 : Math.max(2, (w.daysLeft / longest) * 100);
                  const when = finishWhen(t, w, language);
                  return (
                    <TableRow key={w.userId} hover>
                      <TableCell component="th" scope="row" sx={{ overflowWrap: "break-word", minWidth: 100, ...NAME_COLUMN }}>
                        <MuiLink {...linkProps(pathFor({ name: "person", projectId, userId: w.userId }))}>
                          <Username name={w.username} />
                        </MuiLink>
                        {isLast && w.daysLeft !== null && (
                          <Box>
                            <Chip size="small" color="warning" label={t("peopleTable.title.workloadLast")} sx={{ mt: 0.5 }} />
                          </Box>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                        {n(w.left)}
                        {w.checksLeft > 0 && (
                          <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                            {checksLeftText(t, w.checksLeft, language)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ minWidth: 110 }}>
                        <Typography variant="body2" sx={{ fontVariantNumeric: "tabular-nums" }}>
                          {w.assigned > 0 ? t("peopleTable.plotsOf", { done: n(w.done), assigned: n(w.assigned), percent: percentText(w.done, w.assigned, language) }) : "—"}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                        {w.pace === null ? <span title={t("peopleTable.title.workloadNoPaceTip")}>—</span> : perDayText(w.pace, language)}
                      </TableCell>
                      <TableCell sx={{ minWidth: 130 }}>
                        <Typography variant="body2" title={w.pace === null && w.left > 0 ? t("peopleTable.title.workloadNoPaceTip") : undefined}>
                          {w.finish !== null ? (
                            <>
                              {dayText(w.finish, language)}
                              <Box component="span" sx={{ color: "text.secondary" }}>
                                {" "}
                                · {when}
                              </Box>
                            </>
                          ) : (
                            when
                          )}
                        </Typography>
                        {w.left > 0 && (
                          <LinearProgress
                            variant="determinate"
                            value={bar}
                            color={isLast ? "warning" : "primary"}
                            sx={{ mt: 0.5 }}
                            aria-label={`${w.username}: ${w.finish !== null ? dayText(w.finish, language) : when}`}
                          />
                        )}
                      </TableCell>
                      <TableCell>
                        {w.left > 0 && (
                          <Button
                            size="small"
                            startIcon={<SwapHoriz />}
                            onClick={() => (setNotice(null), setMoving(row))}
                            aria-label={t("peopleTable.title.workloadMoveLabel", { name: w.username })}
                            sx={{ whiteSpace: "nowrap" }}
                          >
                            {t("peopleTable.title.workloadMove")}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </>
      )}
      {notice && (
        <Alert severity="success" role="status" sx={{ mt: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {moving && (
        <MovePlotsDialog
          projectId={projectId}
          from={moving}
          people={data.people}
          today={data.today}
          onClose={() => setMoving(null)}
          onMoved={(message) => {
            setMoving(null);
            setNotice(message);
            onMoved();
          }}
        />
      )}
    </Paper>
  );
}

const COLUMNS: { key: SortKey; label: MessageKey; align?: "right" }[] = [
  { key: "username", label: "peopleTable.name" },
  { key: "status", label: "peopleTable.status" },
  { key: "done", label: "peopleTable.plots" },
  { key: "last7", label: "peopleTable.last7", align: "right" },
  { key: "lastSync", label: "peopleTable.lastSync" },
  { key: "lastSubmitted", label: "peopleTable.lastSubmitted" },
  { key: "agreement", label: "peopleTable.agreement", align: "right" },
];

const STATUS_FILTERS: { value: StatusFilter; label: MessageKey }[] = [
  { value: "all", label: "peopleTable.statusAll" },
  { value: "quiet", label: "peopleTable.filterQuiet" },
  { value: "neverStarted", label: "peopleTable.statusNeverStarted" },
  { value: "working", label: "peopleTable.statusWorking" },
  { value: "finished", label: "peopleTable.statusFinished" },
  { value: "noPlots", label: "peopleTable.statusNoPlots" },
  { value: "invited", label: "peopleTable.statusInvited" },
];

/** The people table: one row per person (sortable, filterable, as CSV), then the links nobody has used yet. */
function PeopleTableSection({ projectId, data }: { projectId: string; data: PeopleAnswer }) {
  const t = useT();
  const { language, me } = useApp();
  const [sort, setSort] = useState<{ key: SortKey; direction: "asc" | "desc" }>({ key: "status", direction: "asc" });
  const [text, setText] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const now = Date.now();
  const n = (v: number) => formatNumber(v, language);
  // The plot files the open links give plots of, by name
  const csvFiles = useLoad(["project", projectId, "listCsvFiles"], () => listCsvFiles(projectId));
  const fileName = (id: string) => csvFiles.data?.find((f) => f.id === id)?.filename ?? "…";
  const rows = sortPeople(filterPeople(data.people, text, status), sort.key, sort.direction);
  const invites = invitesShown(data.invites, text, status);
  // Through the server, which notes the download in the activity log (the rows are the table's).
  const downloadKind = useDownload(projectId);
  const [downloadError, setDownloadError] = useState<unknown>(null);
  const [downloading, setDownloading] = useState(false);
  const download = () => {
    setDownloading(true);
    setDownloadError(null);
    downloadKind("people")
      .catch((err: unknown) => setDownloadError(err))
      .finally(() => setDownloading(false));
  };
  const onSort = (key: SortKey) => setSort((s) => ({ key, direction: s.key === key && s.direction === "asc" ? "desc" : "asc" }));
  const agreement = (r: PersonRow): string => {
    if (r.agreement === null || r.agreement.compared === 0) return "—";
    if (r.agreement.rate === null) return t("peopleTable.agreementFew", { n: n(r.agreement.compared) });
    return formatRate(r.agreement.rate, language);
  };
  return (
    <Paper variant="outlined" component="section" aria-labelledby="people-table" sx={{ p: { xs: 2, sm: 3 } }}>
      <Typography variant="h2" id="people-table" gutterBottom>
        {t("peopleTable.title")}
      </Typography>
      <Explain
        sx={{ mb: 2 }}
        text={t("peopleTable.explain.short")}
        more={t(data.quietDays === 1 ? "peopleTable.explainOneDay" : "peopleTable.explain", { days: data.quietDays, zone: data.timeZone })}
      />
      <AsOf asOf={data.asOf} />
      <Stack direction={{ xs: "column", sm: "row" }} spacing={2} sx={{ mb: 2, alignItems: { sm: "center" } }}>
        <TextField size="small" label={t("peopleTable.search")} value={text} onChange={(e) => setText(e.target.value)} sx={{ maxWidth: { sm: 260 } }} />
        <FormControl size="small" sx={{ minWidth: 200 }}>
          <InputLabel id="people-status">{t("peopleTable.status")}</InputLabel>
          <Select labelId="people-status" label={t("peopleTable.status")} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
            {STATUS_FILTERS.map((s) => (
              <MenuItem key={s.value} value={s.value}>
                {t(s.label)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Box sx={{ flexGrow: 1 }} />
        <Button variant="outlined" startIcon={<Download />} onClick={download} disabled={downloading}>
          {t("peopleTable.csv")}
        </Button>
      </Stack>
      {downloadError !== null && (
        <Box sx={{ mb: 2 }}>
          <ErrorAlert error={downloadError} onRetry={download} />
        </Box>
      )}
      {!data.quality.available && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t("peopleTable.agreementNotYet")}{" "}
          <MuiLink {...linkProps(pathFor({ name: "project", projectId, tab: "quality", view: "figures" }))}>{t("person.openQuality")}</MuiLink>
        </Alert>
      )}
      <TableContainer sx={{ border: 1, borderColor: "divider", borderRadius: 1 }}>
        <Table size="small" sx={{ "& th, & td": { px: 1 } }}>
          <TableHead>
            <TableRow>
              {COLUMNS.map((c) => (
                <TableCell key={c.key} align={c.align} sortDirection={sort.key === c.key ? sort.direction : false} sx={{ verticalAlign: "bottom", lineHeight: 1.3, ...(c.key === "username" ? NAME_COLUMN : {}) }}>
                  <TableSortLabel active={sort.key === c.key} direction={sort.key === c.key ? sort.direction : "asc"} onClick={() => onSort(c.key)}>
                    {t(c.label)}
                  </TableSortLabel>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => {
              const chip = statusChip(t, r.status);
              // The warning follows the status: quiet (amber, red after twice the quiet days), never for finished people.
              const level = statusSyncLevel(r.status);
              const done = r.plots.assigned - r.plots.remaining;
              const doneText =
                r.plots.assigned > 0 ? t("peopleTable.plotsOf", { done: n(done), assigned: n(r.plots.assigned), percent: percentText(done, r.plots.assigned, language) }) : "—";
              return (
                <TableRow key={r.userId} hover>
                  <TableCell component="th" scope="row" sx={{ overflowWrap: "break-word", minWidth: 100, ...NAME_COLUMN }}>
                    <MuiLink {...linkProps(pathFor({ name: "person", projectId, userId: r.userId }))}>
                      <Username name={r.username} />
                    </MuiLink>
                    {r.userId === me?.userId && ` ${t("people.you")}`}
                    <Typography variant="body2" color="text.secondary">
                      {t(`role.${r.role}`)}
                    </Typography>
                    {r.excluded && <Chip size="small" color="warning" label={t("people.excludedBadge")} title={r.excluded.reason ?? undefined} sx={{ mt: 0.5 }} />}
                  </TableCell>
                  <TableCell>
                    <Chip size="small" label={chip.label} color={chip.color} variant={r.status.kind === "noPlots" ? "outlined" : "filled"} />
                  </TableCell>
                  <TableCell sx={{ minWidth: 120 }}>
                    <Typography variant="body2" sx={{ fontVariantNumeric: "tabular-nums" }}>
                      {doneText}
                    </Typography>
                    {r.plots.done !== null && <LinearProgress variant="determinate" value={Math.min(100, r.plots.done * 100)} sx={{ mt: 0.5 }} aria-label={`${r.username}: ${doneText}`} />}
                    {r.plots.remaining > 0 && (
                      <Typography variant="body2" color="text.secondary">
                        {t("peopleTable.leftCount", { n: n(r.plots.remaining) })}
                      </Typography>
                    )}
                    {r.checks && r.checks.assigned > 0 && (
                      <Typography variant="body2" color="text.secondary">
                        {t("peopleTable.checksOf", { submitted: n(r.checks.assigned - r.checks.remaining), assigned: n(r.checks.assigned) })}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums" }}>
                    {n(r.submittedLast7)}
                    {r.medianPerDay !== null && (
                      <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
                        {t("peopleTable.usually", { n: perDayText(r.medianPerDay, language) })}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell sx={{ minWidth: 90 }} title={r.lastSyncAt !== null ? formatDate(r.lastSyncAt, language) : undefined}>
                    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center" }}>
                      {level && <WarningAmber fontSize="small" color={level === "red" ? "error" : "warning"} titleAccess={t(level === "red" ? "peopleTable.syncRed" : data.quietDays === 1 ? "peopleTable.syncAmberOneDay" : "peopleTable.syncAmber", { days: data.quietDays, twice: data.quietDays * 2 })} />}
                      <span>{agoText(t, r.lastSyncAt, now)}</span>
                    </Stack>
                  </TableCell>
                  <TableCell sx={{ minWidth: 90 }} title={r.lastSubmittedAt !== null ? formatDate(r.lastSubmittedAt, language) : undefined}>
                    {agoText(t, r.lastSubmittedAt, now)}
                  </TableCell>
                  <TableCell align="right" sx={{ fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
                    {agreement(r)}
                  </TableCell>
                </TableRow>
              );
            })}
            {invites.map((invite) => (
                <TableRow key={`invite-${invite.id}`}>
                  <TableCell component="th" scope="row" sx={{ minWidth: 120 }}>
                    <Typography variant="body2">
                      {invite.forUsername !== null
                        ? t("peopleTable.fileLinkRow", { name: invite.forUsername })
                        : t("peopleTable.inviteRow", { role: t(`role.${invite.role}`) })}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {invite.forUsername !== null
                        ? t("peopleTable.fileLinkHelp")
                        : t("peopleTable.invitePlaces", { left: n(Math.max(0, invite.maxUses - invite.usedCount)), max: n(invite.maxUses) })}
                    </Typography>
                    {invite.plots && (
                      <Typography variant="body2" color="text.secondary">
                        {invite.plots.csvFileId === null
                          ? t("peopleTable.invitePlotsShareProject", { count: n(invite.plots.count ?? 0) })
                          : invite.plots.mode === "whole"
                            ? t("peopleTable.invitePlotsWhole", { file: fileName(invite.plots.csvFileId) })
                            : t("peopleTable.invitePlotsShare", { file: fileName(invite.plots.csvFileId), count: n(invite.plots.count ?? 0) })}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined" label={t(invite.forUsername !== null ? "peopleTable.statusFileLink" : "peopleTable.statusInvited")} />
                  </TableCell>
                  <TableCell colSpan={COLUMNS.length - 2}>
                    <Typography variant="body2" color="text.secondary">
                      {invite.expiresAt !== null ? t("people.inviteExpires", { date: formatDay(invite.expiresAt, language) }) : t("people.inviteNoExpiry")}
                    </Typography>
                  </TableCell>
                </TableRow>
              ))}
            {rows.length === 0 && invites.length === 0 && (
              <TableRow>
                <TableCell colSpan={COLUMNS.length}>
                  <Typography color="text.secondary">{t("peopleTable.noneMatch")}</Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <Explain variant="body2" sx={{ mt: 1 }} text={t("peopleTable.footnote.short")} more={t("peopleTable.footnote")} />
    </Paper>
  );
}

export function PeopleTab({ projectId, view = "members" }: { projectId: string; view?: ProjectView<"people"> }) {
  const t = useT();
  const invites = useLoad(["project", projectId, "listInvites"], () => listInvites(projectId));
  const members = useLoad(["project", projectId, "listMembers"], () => listMembers(projectId));
  const timeZone = browserTimeZone();
  const people = useLoad(["project", projectId, "getPeople", timeZone], () => getPeople(projectId, timeZone));
  const [inviting, setInviting] = useState(false);
  const [created, setCreated] = useState<NewInvite | null>(null);
  const [revokeError, setRevokeError] = useState<unknown>(null);
  const offers = useLoad(["project", projectId, "listOffers"], () => listOffers(projectId));
  const [adding, setAdding] = useState(false);
  const [cancelError, setCancelError] = useState<unknown>(null);

  const cancel = async (offer: OfferRow) => {
    setCancelError(null);
    try {
      await cancelOffer(projectId, offer.id);
      offers.reload();
    } catch (err) {
      setCancelError(err);
    }
  };
  const waiting = offers.data ?? [];

  const revoke = async (invite: Invite) => {
    setRevokeError(null);
    try {
      await revokeInvite(projectId, invite.id);
      invites.reload();
      people.reload();
    } catch (err) {
      setRevokeError(err);
    }
  };
  const closeInvite = () => {
    setInviting(false);
    setCreated(null);
  };
  const openLinks = invites.data ?? [];

  return (
    <Stack spacing={3}>
      <ViewTabs projectId={projectId} tab="people" current={view} label={t("people.views")} />
      {view === "team" &&
        (people.loading && !people.data ? (
          <Loading />
        ) : !people.data ? (
          <ErrorAlert error={people.error} onRetry={people.reload} />
        ) : (
          <>
            <WeekSection projectId={projectId} data={people.data} />
            <WorkloadSection projectId={projectId} data={people.data} onMoved={people.reload} />
            <PeopleTableSection projectId={projectId} data={people.data} />
            <TeamTimeSpent projectId={projectId} people={people.data.people} />
          </>
        ))}
      {view === "members" && (
        <>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }} data-setting="people-list">
            <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", mb: 1 }}>
              <Typography variant="h2">{t("people.list")}</Typography>
              <Stack direction="row" spacing={2} useFlexGap sx={{ alignItems: "center", flexWrap: "wrap" }}>
                <Typography variant="body2">
                  <RolesLink role="admin" />
                </Typography>
                <Button variant="contained" startIcon={<PersonAdd />} onClick={() => setInviting(true)} data-setting="people-invite">
                  {t("people.inviteTitle")}
                </Button>
                <Button variant="outlined" startIcon={<PersonSearch />} onClick={() => setAdding(true)} data-setting="people-offers">
                  {t("offers.title")}
                </Button>
              </Stack>
            </Stack>
            {members.loading && !members.data ? (
              <Loading />
            ) : members.error ? (
              <ErrorAlert error={members.error} onRetry={members.reload} />
            ) : (
              <MemberList
                projectId={projectId}
                members={members.data ?? []}
                people={people.data?.people ?? null}
                onGiven={(userId, count) => people.setData((prev) => ({ ...prev, people: withPlotsGiven(prev.people, userId, count) }))}
                onChanged={() => {
                  members.reload();
                  people.reload();
                }}
              />
            )}
          </Paper>

          <ProjectPlotsCard projectId={projectId} />

          {/* The people added by username or email who have not answered, when there are some */}
          {(offers.error || waiting.length > 0) && (
            <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
              <Typography variant="h2" gutterBottom>
                {t("offers.waiting")}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                {t("offers.waitingIntro")}
              </Typography>
              {offers.error ? <ErrorAlert error={offers.error} onRetry={offers.reload} /> : <WaitingList offers={waiting} onCancel={cancel} />}
              {cancelError !== null && (
                <Box sx={{ mt: 2 }}>
                  <ErrorAlert error={cancelError} />
                </Box>
              )}
            </Paper>
          )}

          {/* The open links only when there are some: none is said on the invitation dialog */}
          {(invites.error || openLinks.length > 0) && (
            <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
              <Typography variant="h2" gutterBottom>
                {t("people.openInvites")}
              </Typography>
              {invites.error ? <ErrorAlert error={invites.error} onRetry={invites.reload} /> : <InviteList invites={openLinks} onRevoke={revoke} />}
              {revokeError !== null && (
                <Box sx={{ mt: 2 }}>
                  <ErrorAlert error={revokeError} />
                </Box>
              )}
            </Paper>
          )}
          <FormerMembers projectId={projectId} />
        </>
      )}

      <AddPersonDialog projectId={projectId} open={adding} onClose={() => setAdding(false)} onAdded={offers.reload} />
      <Dialog open={inviting} onClose={closeInvite} fullWidth maxWidth="md" aria-labelledby="invite-title">
        <DialogTitle id="invite-title">{t("people.inviteTitle")}</DialogTitle>
        <DialogContent>
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {t("people.inviteIntro")}
          </Typography>
          <InviteForm
            projectId={projectId}
            onCreated={(invite) => {
              setCreated(invite);
              invites.reload();
              people.reload();
            }}
          />
          {created && (
            <Box sx={{ mt: 3 }}>
              <Divider sx={{ mb: 3 }} />
              <Alert severity="success" role="status" sx={{ mb: 2 }}>
                <strong>{t("people.linkReady")}</strong> {t("people.linkOnce")}
              </Alert>
              <Typography variant="h3" gutterBottom>
                {t("people.stepsTitle")}
              </Typography>
              <JoinSteps link={created.joinUrl} />
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeInvite}>{t("common.close")}</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
