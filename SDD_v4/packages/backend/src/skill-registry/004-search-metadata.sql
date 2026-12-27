BEGIN;
GRANT SELECT (id, title, description) ON skill_registry.skill_version TO sdd_registry_reader;
COMMIT;
