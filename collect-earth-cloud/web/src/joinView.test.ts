import { describe, expect, it } from "vitest";
import { joinFormProblem, joinsOnWebsite, type JoinForm } from "./joinView";

const form = (change: Partial<JoinForm>): JoinForm => ({ mode: "new", username: "ana", password: "long enough 1", repeated: "long enough 1", needsCode: false, code: "", ...change });

describe("joinsOnWebsite", () => {
  it("is the coordinators' way only: collectors and reviewers join in Collect Earth", () => {
    expect(joinsOnWebsite("admin")).toBe(true);
    expect(joinsOnWebsite("reviewer")).toBe(false);
    expect(joinsOnWebsite("operator")).toBe(false);
  });
});

describe("joinFormProblem", () => {
  it("asks a new account for a good username and the same password twice, at the server's length", () => {
    expect(joinFormProblem(form({}), 8)).toBeNull();
    expect(joinFormProblem(form({ username: "a b" }), 8)).toBe("error.badUsername");
    expect(joinFormProblem(form({ repeated: "something else" }), 8)).toBe("error.passwordsDiffer");
    expect(joinFormProblem(form({ password: "short", repeated: "short" }), 8)).toBe("error.weakPassword");
    expect(joinFormProblem(form({}), 20)).toBe("error.weakPassword");
  });

  it("asks an existing account for both fields, and for the code once the server wants it", () => {
    expect(joinFormProblem(form({ mode: "existing", repeated: "" }), 8)).toBeNull();
    expect(joinFormProblem(form({ mode: "existing", password: "" }), 8)).toBe("error.fillBoth");
    expect(joinFormProblem(form({ mode: "existing", username: " " }), 8)).toBe("error.fillBoth");
    // an existing password is not checked against today's rules: it is the server's to accept
    expect(joinFormProblem(form({ mode: "existing", password: "old", repeated: "" }), 8)).toBeNull();
    expect(joinFormProblem(form({ mode: "existing", needsCode: true }), 8)).toBe("login.codeMissing");
    expect(joinFormProblem(form({ mode: "existing", needsCode: true, code: "123456" }), 8)).toBeNull();
  });

  it("asks nothing of the account already signed in", () => {
    expect(joinFormProblem(form({ mode: "signedIn", username: "", password: "" }), 8)).toBeNull();
  });
});
