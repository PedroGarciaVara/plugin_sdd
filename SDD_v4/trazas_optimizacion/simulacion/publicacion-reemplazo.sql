-- Simulation only. Uses temporary tables, outputs both branches, and rolls back.
-- Does not write to skill_registry or any persistent PostgreSQL table.
\set ON_ERROR_STOP on

BEGIN;
CREATE TEMP TABLE sim_skill_version (
  version_id text PRIMARY KEY,
  skill_id text NOT NULL,
  version text NOT NULL CHECK (version ~ '^[0-9]+[.][0-9]+[.][0-9]+$'),
  body text NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE sim_scope (version_id text, phase text, node text, domain text);
CREATE TEMP TABLE sim_capability (version_id text, capability text);
CREATE TEMP TABLE sim_token_count (version_id text, tokenizer text, tokens integer);
CREATE TEMP TABLE sim_revision (id integer PRIMARY KEY, reviewer text NOT NULL, reason text NOT NULL);
CREATE TEMP TABLE sim_publication (
  revision_id integer,
  skill_id text,
  version_id text,
  body_digest text CHECK (body_digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (revision_id, skill_id)
);
CREATE TEMP TABLE sim_decision (proposal_id text, reviewer text, decision text, reason text);

INSERT INTO sim_skill_version VALUES
  ('version-demo-140', 'skill-demo-task-planning', '1.4.0',
   E'# sdd-task-planning\n\nCreate an implementation plan from the approved specification.\n');
INSERT INTO sim_skill_version VALUES
  ('version-demo-141', 'skill-demo-task-planning', '1.4.1',
   E'# sdd-task-planning\n\nCreate an implementation plan from the approved specification.\n\nBefore implementation, map every acceptance criterion to a task or verification case. Report any criterion without coverage and keep the workflow blocked until the gap is resolved.\n');
INSERT INTO sim_scope VALUES ('version-demo-140','planning','create_task_plan','transversal');
INSERT INTO sim_scope VALUES ('version-demo-141','planning','create_task_plan','transversal');
INSERT INTO sim_capability VALUES ('version-demo-140','planning.task-plan');
INSERT INTO sim_capability VALUES ('version-demo-141','planning.task-plan');
INSERT INTO sim_token_count VALUES ('version-demo-140','cl100k_base',412);
INSERT INTO sim_token_count VALUES ('version-demo-141','cl100k_base',455);
INSERT INTO sim_revision VALUES (17,'catalog-admin','Snapshot anterior a la simulación');
INSERT INTO sim_publication
SELECT 17, skill_id, version_id, encode(sha256(convert_to(body,'UTF8')),'hex')
FROM sim_skill_version WHERE version_id='version-demo-140';

-- Pedro approves. Authoring creates a new immutable version, then the catalog
-- revision copies the previous snapshot and substitutes the active version for
-- this skill. Revision 17 remains untouched and still resolves to 1.4.0.
INSERT INTO sim_decision VALUES
  ('proposal-demo-001','pedro-jose.garcia-vara@michelin.com','approved',
   'Aprobar candidata 1.4.1 y evaluación previa a publicación.');
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM sim_decision WHERE proposal_id='proposal-demo-001' AND decision='approved')
     OR NOT EXISTS (SELECT FROM sim_scope WHERE version_id='version-demo-141')
     OR NOT EXISTS (SELECT FROM sim_capability WHERE version_id='version-demo-141')
     OR NOT EXISTS (SELECT FROM sim_token_count WHERE version_id='version-demo-141')
  THEN RAISE EXCEPTION 'No pasa el gate de publicación simulado'; END IF;
END $$;
INSERT INTO sim_revision VALUES
  (18,'pedro-jose.garcia-vara@michelin.com','Publicar sdd-task-planning 1.4.1; sustituir versión vigente');
INSERT INTO sim_publication
SELECT 18, p.skill_id, p.version_id, p.body_digest
FROM sim_publication p WHERE p.revision_id=17
  AND p.skill_id <> 'skill-demo-task-planning';
INSERT INTO sim_publication
SELECT 18, skill_id, version_id, encode(sha256(convert_to(body,'UTF8')),'hex')
FROM sim_skill_version WHERE version_id='version-demo-141';

DO $$
BEGIN
  IF (SELECT version_id FROM sim_publication WHERE revision_id=18 AND skill_id='skill-demo-task-planning') <> 'version-demo-141'
     OR (SELECT version_id FROM sim_publication WHERE revision_id=17 AND skill_id='skill-demo-task-planning') <> 'version-demo-140'
  THEN RAISE EXCEPTION 'El snapshot publicado no sustituyó correctamente la versión'; END IF;
END $$;
\echo 'APPROVED_BRANCH'
SELECT jsonb_pretty(jsonb_build_object(
  'simulated', true,
  'decision', 'approved',
  'reviewer', (SELECT reviewer FROM sim_decision WHERE proposal_id='proposal-demo-001'),
  'new_revision', (SELECT max(id) FROM sim_revision),
  'old_revision_version', (SELECT sv.version FROM sim_publication p JOIN sim_skill_version sv USING (version_id) WHERE p.revision_id=17 AND p.skill_id='skill-demo-task-planning'),
  'current_revision_version', (SELECT sv.version FROM sim_publication p JOIN sim_skill_version sv USING (version_id) WHERE p.revision_id=18 AND p.skill_id='skill-demo-task-planning'),
  'history_preserved', true,
  'publication_gate', 'PASS'
));
ROLLBACK;

BEGIN;
CREATE TEMP TABLE sim_skill_version (
  version_id text PRIMARY KEY,
  skill_id text NOT NULL,
  version text NOT NULL CHECK (version ~ '^[0-9]+[.][0-9]+[.][0-9]+$'),
  body text NOT NULL
) ON COMMIT DROP;
CREATE TEMP TABLE sim_revision (id integer PRIMARY KEY, reviewer text NOT NULL, reason text NOT NULL);
CREATE TEMP TABLE sim_publication (
  revision_id integer,
  skill_id text,
  version_id text,
  body_digest text CHECK (body_digest ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (revision_id, skill_id)
);
CREATE TEMP TABLE sim_decision (proposal_id text, reviewer text, decision text, reason text);

INSERT INTO sim_skill_version VALUES
  ('version-demo-140', 'skill-demo-task-planning', '1.4.0',
   E'# sdd-task-planning\n\nCreate an implementation plan from the approved specification.\n');
INSERT INTO sim_revision VALUES (17,'catalog-admin','Snapshot anterior a la simulación');
INSERT INTO sim_publication
SELECT 17, skill_id, version_id, encode(sha256(convert_to(body,'UTF8')),'hex')
FROM sim_skill_version WHERE version_id='version-demo-140';
INSERT INTO sim_decision VALUES
  ('proposal-demo-001','pedro-jose.garcia-vara@michelin.com','rejected',
   'Una sola incidencia no basta para convertir este patrón en una regla general; reunir más trazas.');

\echo 'REJECTED_BRANCH'
SELECT jsonb_pretty(jsonb_build_object(
  'simulated', true,
  'decision', 'rejected',
  'reviewer', (SELECT reviewer FROM sim_decision WHERE proposal_id='proposal-demo-001'),
  'catalog_revision', (SELECT max(id) FROM sim_revision),
  'current_revision_version', (SELECT sv.version FROM sim_publication p JOIN sim_skill_version sv USING (version_id) WHERE p.revision_id=17 AND p.skill_id='skill-demo-task-planning'),
  'candidate_created', EXISTS (SELECT FROM sim_skill_version WHERE version='1.4.1'),
  'publication_changed', false
));
ROLLBACK;
