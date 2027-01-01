-- 111 — A hospital rota at /rota. Nothing to do with golf: three tables of
-- its own, no change to any other. lib/rota/store.ts is the only reader and
-- writer. Server only.
--
-- PASTE BEFORE OR AFTER THE DEPLOY. Before it, /rota says it could not load
-- and everything else is as it was.
--
-- (1) rota_versions — every rota uploaded: first names, roles, calls, leave
--     and consultant initials, as jsonb. published_at is empty for a preview
--     nobody has published. Sickness is never stored (lib/rota/rota.ts).
-- (2) rota_state — one row: which version is live, the one before, since when.
-- (3) rota_links — one private link a registrar.
-- (4) rota_go_live() — makes a version live only while the one it was
--     compared with still is, in one transaction.

-- (1)
CREATE TABLE IF NOT EXISTS rota_versions (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  data         jsonb       NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz NULL
);
ALTER TABLE rota_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rota_versions FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rota_versions TO service_role;

-- (2)
CREATE TABLE IF NOT EXISTS rota_state (
  id               int         PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  live_version     uuid        NOT NULL REFERENCES rota_versions(id),
  previous_version uuid        NULL REFERENCES rota_versions(id),
  live_since       timestamptz NOT NULL
);
ALTER TABLE rota_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rota_state FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rota_state TO service_role;

-- (3)
CREATE TABLE IF NOT EXISTS rota_links (
  name  text PRIMARY KEY CHECK (char_length(name) BETWEEN 1 AND 40),
  token text NOT NULL UNIQUE CHECK (token ~ '^[0-9a-f]{40}$')
);
ALTER TABLE rota_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rota_links FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rota_links TO service_role;

-- (4)
CREATE OR REPLACE FUNCTION rota_go_live(version uuid, base uuid, at timestamptz)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  done int;
BEGIN
  IF base IS NULL THEN
    INSERT INTO rota_state (id, live_version, previous_version, live_since)
    VALUES (1, version, NULL, at) ON CONFLICT (id) DO NOTHING;
  ELSE
    UPDATE rota_state SET previous_version = live_version, live_version = version, live_since = at
    WHERE id = 1 AND live_version = base;
  END IF;
  GET DIAGNOSTICS done = ROW_COUNT;
  IF done = 0 THEN RETURN false; END IF;
  UPDATE rota_versions SET published_at = COALESCE(published_at, at) WHERE id = version;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION rota_go_live(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION rota_go_live(uuid, uuid, timestamptz) TO service_role;

-- Did it land? Three true, then three false:
--   SELECT
--     to_regclass('public.rota_versions') IS NOT NULL AS versions,
--     to_regclass('public.rota_state')    IS NOT NULL AS state,
--     to_regclass('public.rota_links')    IS NOT NULL AS links,
--     has_table_privilege('anon',          'public.rota_links', 'SELECT') AS a,
--     has_table_privilege('authenticated', 'public.rota_links', 'SELECT') AS b,
--     has_function_privilege('authenticated', 'public.rota_go_live(uuid, uuid, timestamptz)', 'EXECUTE') AS c;

-- UNDO (every rota and every private link gone):
--   DROP FUNCTION IF EXISTS rota_go_live(uuid, uuid, timestamptz);
--   DROP TABLE IF EXISTS rota_state;
--   DROP TABLE IF EXISTS rota_links;
--   DROP TABLE IF EXISTS rota_versions;
