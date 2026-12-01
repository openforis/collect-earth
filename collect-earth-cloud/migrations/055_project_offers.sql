-- Collect Earth Cloud — people added to a project by a coordinator, by their username or email, who have not accepted
-- yet (POST /v1/projects/:pid/offers). The person is not a member until they accept, in Collect Earth or on the
-- dashboard (POST /v1/me/offers/:id/accept): then the row goes and a project_members row is made; declining or the
-- coordinator cancelling deletes it. One per project and person.
-- Global, as project_members and invites are (002): read by the person's own user_id across projects, and by a project
-- of its coordinators, always by exact key; not under RLS. ON DELETE CASCADE goes with the project and the person; the
-- coordinator who added them deleted, the offer stays with no one named. Idempotent.

CREATE TABLE IF NOT EXISTS project_offers (
  id          UUID PRIMARY KEY,
  project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role        TEXT NOT NULL CHECK (role IN ('admin', 'reviewer', 'operator')),
  offered_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_offers_user ON project_offers(user_id);
