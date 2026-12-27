BEGIN;
SET LOCAL search_path = skill_registry, pg_catalog;
CREATE TABLE outcome_event (
  event_id text PRIMARY KEY CHECK (btrim(event_id) <> ''),
  project_id text NOT NULL CHECK (btrim(project_id) <> ''),
  revision integer REFERENCES catalog_revision(id),
  payload jsonb NOT NULL,
  payload_hash text NOT NULL CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  result text NOT NULL CHECK (result IN ('PASS','FAIL','BLOCKED','NOT_RUN')),
  simulated boolean NOT NULL,
  delivery text NOT NULL CHECK (delivery IN ('skipped','simulated','confirmed','failed')),
  used boolean NOT NULL,
  version_ids uuid[] NOT NULL DEFAULT '{}',
  evidence_refs text[] NOT NULL DEFAULT '{}',
  received_at timestamptz NOT NULL DEFAULT now(),
  CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX outcome_event_project_time ON outcome_event(project_id, received_at);
CREATE INDEX outcome_event_revision ON outcome_event(revision) WHERE revision IS NOT NULL;
GRANT sdd_registry_reader TO sdd_registry_evidence;
GRANT INSERT ON outcome_event TO sdd_registry_evidence;
GRANT SELECT (event_id, payload_hash) ON outcome_event TO sdd_registry_evidence;
COMMIT;
