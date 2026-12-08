// The AI connection check (server settings, project settings) in words: what went wrong and what to do about it.
// The server owner gets the advice for how this server reaches Agent Platform (a key or its service account) and the setup
// steps; a coordinator is told what happened and who can put it right.

import type { AiCheckAnswer } from "./api";
import type { MessageKey } from "./i18n";

/** What the check found, in one sentence. */
export function checkProblemKey(answer: AiCheckAnswer): MessageKey {
  switch (answer.code) {
    case "ai_not_configured": return "aiCheck.problem.notConfigured";
    case "ai_refused": return "aiCheck.problem.refused";
    case "ai_model_missing": return "aiCheck.problem.modelMissing";
    case "ai_quota": return "aiCheck.problem.quota";
    case "ai_timeout": return "aiCheck.problem.timeout";
    case "ai_blocked":
    case "ai_bad_answer": return "aiCheck.problem.badAnswer";
    default: return "aiCheck.problem.unavailable";
  }
}

/** What the server owner does about it, for how the server reaches Agent Platform. */
export function checkAdviceKey(answer: AiCheckAnswer): MessageKey {
  switch (answer.code) {
    case "ai_not_configured": return "aiCheck.advice.notConfigured";
    case "ai_refused": return answer.setup === "service_account" ? "aiCheck.advice.refusedAccount" : "aiCheck.advice.refusedKey";
    case "ai_model_missing": return "aiCheck.advice.modelMissing";
    case "ai_quota": return "aiCheck.advice.quota";
    case "ai_timeout": return "aiCheck.advice.timeout";
    case "ai_blocked":
    case "ai_bad_answer": return "aiCheck.advice.badAnswer";
    default: return "aiCheck.advice.unavailable";
  }
}

/** The setup steps are shown open when the settings themselves are wrong, folded otherwise. */
export function setupOpen(answer: AiCheckAnswer): boolean {
  return answer.code === "ai_not_configured" || answer.code === "ai_refused" || answer.code === "ai_model_missing";
}

/** The setup steps, in order (each a sentence; the commands beside them are not translated). */
export const SETUP_STEPS: { text: MessageKey; command?: string }[] = [
  { text: "aiCheck.step.api", command: "gcloud services enable aiplatform.googleapis.com --project=<PROJECT>" },
  {
    text: "aiCheck.step.account",
    command:
      "gcloud projects add-iam-policy-binding <PROJECT> --member=serviceAccount:<SERVICE_ACCOUNT> --role=roles/aiplatform.user\n" +
      "gcloud run services update <SERVICE> --region=<REGION> --update-env-vars=AI_VERTEX_PROJECT=<PROJECT>,AI_VERTEX_REGION=global",
  },
  {
    text: "aiCheck.step.key",
    command:
      'gcloud services api-keys create --display-name="Collect Earth Cloud AI" --api-target=service=aiplatform.googleapis.com --project=<PROJECT>\n' +
      "gcloud run services update <SERVICE> --region=<REGION> --update-secrets=AI_VERTEX_API_KEY=ce-ai-vertex-key:latest",
  },
  { text: "aiCheck.step.test" },
];
