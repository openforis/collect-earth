import type { Role } from "./api";
import type { MessageKey } from "./i18n";
import { passwordProblem, usernameProblem } from "./validation";

// An invitation link's page (pages/JoinPage): who joins on this website, and what their form is missing.

/**
 * A coordinator's invitation is taken on this website, where a coordinator works: they run the project here and most
 * of them collect no plots. Collectors and reviewers collect in Collect Earth, so they join there (it downloads the
 * project with the joining).
 */
export function joinsOnWebsite(role: Role): boolean {
  return role === "admin";
}

/** How the person joins: with a new account, an account they have, or the account signed in on this browser. */
export type JoinMode = "new" | "existing" | "signedIn";

export interface JoinForm {
  mode: JoinMode;
  username: string;
  password: string;
  repeated: string;
  /** The server asked for the second step of sign-in (an account that has it) */
  needsCode: boolean;
  code: string;
}

/** What to fix before sending, or null: the rules of a new account, or both fields (and the code) for an existing one. */
export function joinFormProblem(form: JoinForm, minPassword: number): MessageKey | null {
  if (form.mode === "signedIn") return null;
  if (form.mode === "new") return usernameProblem(form.username) ?? passwordProblem(form.password, form.repeated, minPassword);
  if (!form.username.trim() || !form.password) return "error.fillBoth";
  return form.needsCode && !form.code.trim() ? "login.codeMissing" : null;
}
