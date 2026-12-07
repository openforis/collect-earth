import { describe, expect, it } from "vitest";
import type { AiCheckAnswer, AiCheckCode } from "./api";
import { checkAdviceKey, checkProblemKey, SETUP_STEPS, setupOpen } from "./aiCheckView";
import { CATALOGUES } from "./i18n/all";

const failed = (code: AiCheckCode, setup: AiCheckAnswer["setup"] = "key"): AiCheckAnswer =>
  ({ ok: false, code, message: "x", model: "gemini-x", region: "global", setup, ms: 10 });

describe("the AI connection check in words", () => {
  it("tells a refused key from a refused service account", () => {
    expect(checkProblemKey(failed("ai_refused"))).toBe("aiCheck.problem.refused");
    expect(checkAdviceKey(failed("ai_refused", "key"))).toBe("aiCheck.advice.refusedKey");
    expect(checkAdviceKey(failed("ai_refused", "service_account"))).toBe("aiCheck.advice.refusedAccount");
  });

  it("has a problem and an advice for every code, and opens the setup steps when the settings are wrong", () => {
    const codes: AiCheckCode[] = ["ai_not_configured", "ai_refused", "ai_model_missing", "ai_quota", "ai_timeout", "ai_blocked", "ai_bad_answer", "ai_unavailable"];
    for (const code of codes) {
      expect(checkProblemKey(failed(code))).toMatch(/^aiCheck\.problem\./);
      expect(checkAdviceKey(failed(code))).toMatch(/^aiCheck\.advice\./);
    }
    expect(codes.filter((c) => setupOpen(failed(c)))).toEqual(["ai_not_configured", "ai_refused", "ai_model_missing"]);
  });

  it("names the model and region where they matter, in every language", () => {
    for (const catalogue of Object.values(CATALOGUES)) {
      expect(catalogue["aiCheck.problem.modelMissing"]).toContain("{model}");
      expect(catalogue["aiCheck.problem.modelMissing"]).toContain("{region}");
      for (const step of SETUP_STEPS) expect(catalogue[step.text]).toBeTruthy();
    }
  });
});
