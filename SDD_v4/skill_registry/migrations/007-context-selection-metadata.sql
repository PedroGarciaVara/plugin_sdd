BEGIN;
GRANT SELECT (when_to_use, when_to_avoid) ON skill_registry.skill_version TO sdd_registry_reader;
COMMIT;
