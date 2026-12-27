BEGIN;
INSERT INTO skill_registry.phase_node(phase,node)
VALUES ('documentation','create_documentation')
ON CONFLICT DO NOTHING;
COMMIT;
