BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sdd_registry_delivery') THEN
    CREATE ROLE sdd_registry_delivery NOLOGIN;
  END IF;
END $$;
GRANT sdd_registry_reader TO sdd_registry_delivery;
GRANT SELECT (id, body) ON skill_registry.skill_version TO sdd_registry_delivery;
COMMIT;
