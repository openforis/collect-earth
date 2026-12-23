-- Collect Earth Cloud — the reports coordinators make from the analysis and save in the project (Data > Reports):
-- [{"id", "title", "text", "sections": [{"id", "title", "text", "table", "language", "config"}], "savedBy",
-- "savedAt"}], a section being a view of the analysis page as analysis_views keeps one (027): what to draw, never a
-- figure. Idempotent (migrations run on every boot).

ALTER TABLE projects ADD COLUMN IF NOT EXISTS analysis_reports JSONB;
