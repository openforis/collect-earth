import type { FormServer } from "@shared/form/store";

/** Whose the plot is on this computer (GET /api/plot-owner): the name it was saved under, and whether it is the person's */
export interface PlotOwner { operator: string; mine: boolean }

/**
 * A plot another person saved on this computer is theirs until someone changes it: every save writes the name of the
 * person collecting into it, and a cloud project then sends it as theirs (docs/plans/2026-12-14-several-people-one-computer.md).
 * So the first change of such a plot waits for a yes ({@link ask}); a no keeps it as it is ({@link onDeclined}: the form
 * loads it again), and nothing of the change is saved, also when the page closes.
 */
export class PlotOwnership {
  /** undefined: not known yet; null: nobody's, or it could not be asked */
  private owner: PlotOwner | null | undefined = undefined;
  private readonly known: Promise<void>;
  private agreed = false;
  private asking: Promise<boolean> | null = null;

  constructor(
    load: () => Promise<PlotOwner | null>,
    private readonly ask: (name: string) => Promise<boolean>,
    private readonly onDeclined: () => void,
  ) {
    this.known = load().then((o) => { this.owner = o; }, () => { this.owner = null; });
  }

  /** Whether a change may be saved now, asked once (several saves at once wait for the same answer) */
  async mayChange(): Promise<boolean> {
    if (this.owner === undefined) await this.known;
    if (this.free()) return true;
    if (!this.asking) {
      this.asking = this.ask(this.owner!.operator).then((yes) => {
        this.asking = null;
        if (yes) this.agreed = true;
        else this.onDeclined();
        return yes;
      });
    }
    return this.asking;
  }

  /** Whether a change may be saved without asking (the save when the page closes cannot wait for an answer) */
  mayChangeNow(): boolean {
    return this.owner === undefined || this.free();
  }

  private free(): boolean {
    return !this.owner || this.owner.mine || this.agreed;
  }
}

/** The answer a save gets when the person said no: the form shows its message, and nothing is saved */
const NOT_SAVED = (message: string) => new Response(JSON.stringify({ success: false, message }), { status: 200, headers: { "Content-Type": "application/json" } });

/** The form's saves of the plot, adding or deleting a row too (not of a correction, which saves apart, nor a training plot's) */
const isSave = (path: string) => /^(save-data-expanded|create-entity|delete-entity)(\?|$)/.test(path);

/** The form's server, its saves of another person's plot asked first */
export function guardedServer(server: FormServer, ownership: PlotOwnership, notSaved: string): FormServer {
  return {
    fetch: async (path, init) => (isSave(path) && !(await ownership.mayChange()) ? NOT_SAVED(notSaved) : server.fetch(path, init)),
    sendBeacon: (path, body) => (isSave(path) && !ownership.mayChangeNow() ? true : server.sendBeacon(path, body)),
  };
}
