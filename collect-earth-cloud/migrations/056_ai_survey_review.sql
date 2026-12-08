-- Collect Earth Cloud — the AI review of a whole survey in the designer (POST
-- /v1/projects/:pid/survey/review, docs/plans/2026-12-08-survey-review.md): one run of its own
-- kind, 'survey_review', for all the calls of a review, counted once against the project's AI
-- limits as the designer's other help is. The model is sent the survey only, never the data.
-- Idempotent.

ALTER TABLE ai_runs DROP CONSTRAINT IF EXISTS ai_runs_kind_check;
ALTER TABLE ai_runs ADD CONSTRAINT ai_runs_kind_check CHECK (kind IN ('report', 'follow_up', 'question', 'views', 'survey', 'survey_review'));
