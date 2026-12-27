BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sdd_registry_reader') THEN
    CREATE ROLE sdd_registry_reader NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sdd_registry_editor') THEN
    CREATE ROLE sdd_registry_editor NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sdd_registry_evidence') THEN
    CREATE ROLE sdd_registry_evidence NOLOGIN;
  END IF;
END $$;
GRANT USAGE ON SCHEMA skill_registry TO sdd_registry_reader, sdd_registry_editor, sdd_registry_evidence;
GRANT SELECT ON skill_registry.skill, skill_registry.catalog_revision, skill_registry.publication,
  skill_registry.version_scope, skill_registry.version_capability, skill_registry.version_relation,
  skill_registry.token_count, skill_registry.revocation TO sdd_registry_reader;
GRANT SELECT ON ALL TABLES IN SCHEMA skill_registry TO sdd_registry_editor;
GRANT INSERT ON skill_registry.skill, skill_registry.skill_version, skill_registry.version_scope,
  skill_registry.version_capability, skill_registry.version_relation, skill_registry.token_count,
  skill_registry.catalog_revision, skill_registry.publication, skill_registry.revocation TO sdd_registry_editor;
COMMIT;
