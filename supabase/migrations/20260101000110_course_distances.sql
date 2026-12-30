-- 110 — A course's distances, in its own unit and under its own tee names
-- (Ross, 30 Dec 2026).
--
-- PASTE AFTER THE DEPLOY. Before it the card check reads and saves
-- everything else as usual and offers no distances, and scorecards show
-- what they showed before.
--
-- courses.distances — one object: the unit the card is printed in, and each
-- tee's eighteen figures under its own name in lower case, exactly as
-- printed and never converted. An unread hole is null.
--   {"unit":"m","tees":{"green":[325,140,null, …]}}
-- lib/distances.ts is the only copy of its rules. The unit sits with the
-- figures so one can never be read without the other; and the whole sits on
-- the course because a tee printed without a rating has no row in `tees`.
--
-- The eight holes.yardage_* columns are no longer written. Anything already
-- in them is yards and is still read for a tee with nothing here.
--
-- Written only by the server (/api/card-check/apply), after a yes. `courses`
-- keeps its read policy and grants (migration 040), which cover the column.

ALTER TABLE courses ADD COLUMN IF NOT EXISTS distances jsonb
  CHECK (distances IS NULL OR (jsonb_typeof(distances) = 'object' AND distances->>'unit' IN ('m', 'yd')));

-- ─── Undo ──────────────────────────────────────────────────────
-- ALTER TABLE courses DROP COLUMN IF EXISTS distances;

-- ─── Did it land? ──────────────────────────────────────────────
-- One row, data_type jsonb:
-- SELECT column_name, data_type FROM information_schema.columns
--  WHERE table_schema = 'public' AND table_name = 'courses' AND column_name = 'distances';
