// The survey designer (docs/plans/2026-11-18-survey-designer.md): the project's survey as the designer shows it.

import type { ExpressionCheckAnswer, ExpressionCheckInput, SurveyChangeInput, SurveyDesignAnswer, SurveyHelpAnswer, SurveyHelpInput, SurveyImpactAnswer, SurveyNewInput, SurveyOlderAnswer, SurveyAskAnswer, SurveyLastReviewAnswer, SurveyOperation, SurveyUndoAnswer, SurveyVersionsAnswer, PlotFileColumnsAnswer } from "../../../src/wire/survey";
import { p, request } from "./transport";

export type {
  ConditionPart,
  ConditionRows,
  ConditionTest,
  DesignCondition,
  DesignItem,
  DesignList,
  DesignListItem,
  DesignPage,
  DesignQuestion,
  DesignRule,
  DesignTable,
  Formula,
  Localized,
  QuestionType,
  RuleBound,
  SurveyDesign,
  SurveyDesignAnswer,
  SurveyCheckCode,
  SurveyProblem,
  SurveyOperation,
  SurveyChangeInput,
  SurveyEffect,
  SurveyImpactAnswer,
  NewQuestionType,
  NewItem,
  NewRule,
  NewRuleLimit,
  TotalTest,
  SurveyChangeRefusal,
  SurveyHelpAnswer,
  CalculatedProposal,
  QuestionsProposal,
  SurveyHelpInput,
  SurveyNewInput,
  ExpressionCheckAnswer,
  ExpressionCheckInput,
  NewFormula,
  SurveyTemplate,
  SuggestedRule,
  SuggestedRelevance,
  SuggestedItem,
  SurveyVersionView,
  SurveyUndoAnswer,
  SurveyVersionsAnswer,
  WordTarget,
  ReviewAbout,
  ReviewCategory,
  ReviewChange,
  ReviewFinding,
  SurveyReviewAnswer,
  SurveyLastReviewAnswer,
  SurveyReviewRunning,
  PlotFileColumnsAnswer,
  PlotFileColumnSummary,
  SurveyAskAnswer,
} from "../../../src/wire/survey";

/** The project's survey, read-only: its pages, questions, lists, conditions and rules (coordinators). */
export function getSurveyDesign(projectId: string): Promise<SurveyDesignAnswer> {
  return request("GET", `${p(projectId)}/survey/design`);
}

/** The plots last saved with an earlier version of the survey */
export function getSurveyOlder(projectId: string): Promise<SurveyOlderAnswer> {
  return request("GET", `${p(projectId)}/survey/older`);
}

/**
 * Saves changes of the survey's words into the project file (coordinators); answers the survey as it is then.
 * 409 `stale`: the survey changed since it was read; 400 `survey_problems`: what Collect Earth would refuse (details.problems).
 */
export function saveSurveyChanges(projectId: string, input: SurveyChangeInput): Promise<SurveyDesignAnswer> {
  return request("POST", `${p(projectId)}/survey/design`, { json: input });
}

/** The survey's versions kept before each change, newest first. */
export function listSurveyVersions(projectId: string): Promise<SurveyVersionsAnswer> {
  return request("GET", `${p(projectId)}/survey/versions`);
}

/** Whether the last change can be undone (the version kept before it), and what undoing it does to the plots collected. */
export function getSurveyUndo(projectId: string): Promise<SurveyUndoAnswer> {
  return request("GET", `${p(projectId)}/survey/undo`);
}

/** Brings a kept version of the survey back (the survey of the moment is kept in its turn). */
export function restoreSurveyVersion(projectId: string, versionId: string, revision: string): Promise<SurveyDesignAnswer> {
  return request("POST", `${p(projectId)}/survey/versions/${encodeURIComponent(versionId)}/restore`, { json: { revision } });
}

/** What changes would do to the plots already collected, before they are saved (nothing is written). */
export function getSurveyImpact(projectId: string, operations: SurveyOperation[]): Promise<SurveyImpactAnswer> {
  return request("POST", `${p(projectId)}/survey/design/impact`, { json: { operations } });
}

/** The AI assistant's help with the survey's rules, show-whens, lists and descriptions (coordinators, the assistant switched on): nothing is saved. */
export function getSurveyHelp(projectId: string, input: SurveyHelpInput): Promise<SurveyHelpAnswer> {
  return request("POST", `${p(projectId)}/survey/help`, { json: input });
}

/**
 * The AI review of the whole survey started (docs/plans/2026-12-08-survey-review.md): it goes on in the background
 * (a minute or two on a large survey), its findings stored as each part ends; the answer is the review as
 * getSurveyReview gives it, running. Nothing of the survey is changed. The parts asked as the last review asked them
 * keep its answers (after a change, only the parts it changed are asked); `fresh`: every part asked.
 */
export function reviewSurvey(projectId: string, input: { language: string; surveyLanguage: string; fresh?: boolean }): Promise<SurveyLastReviewAnswer> {
  return request("POST", `${p(projectId)}/survey/review`, { json: input });
}

/** A change of the survey asked for in the coordinator's words: the changes the assistant proposes, checked; nothing saved */
export function askSurveyChange(projectId: string, input: { text: string; language: string; surveyLanguage: string }): Promise<SurveyAskAnswer> {
  return request("POST", `${p(projectId)}/survey/ask`, { json: input });
}

/** The project's review on its way, else its last one, and whether the survey is still the one reviewed */
export function getSurveyReview(projectId: string): Promise<SurveyLastReviewAnswer> {
  return request("GET", `${p(projectId)}/survey/review`);
}

/** A project without a project file starts from a template or a blank survey (coordinators); answers its survey. */
export function startSurvey(projectId: string, input: SurveyNewInput): Promise<SurveyDesignAnswer> {
  return request("POST", `${p(projectId)}/survey/new`, { json: input });
}

/** An expression typed in the designer, checked as Collect checks it (coordinators); nothing is written. */
export function checkSurveyExpression(projectId: string, input: ExpressionCheckInput): Promise<ExpressionCheckAnswer> {
  return request("POST", `${p(projectId)}/survey/check`, { json: input });
}

/**
 * The attributes filled from the plot file and the columns of the project's plot files that fill them, with their values
 * summed up (docs/plans/2026-12-11-calculated-and-plot-file-attributes.md, stage 2)
 */
export function getSurveyPlotFileColumns(projectId: string): Promise<PlotFileColumnsAnswer> {
  return request("GET", `${p(projectId)}/survey/plot-file-columns`);
}
