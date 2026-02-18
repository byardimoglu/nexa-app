-- Adds 'rejected' to the existing offers_status_check constraint (preserving current allowed values).
-- Run in Supabase SQL Editor.

DO $$
DECLARE
  def text;
  existing_vals text[];
  merged_vals text[];
  allowed_list text;
BEGIN
  SELECT pg_get_constraintdef(c.oid)
    INTO def
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  WHERE n.nspname = 'public'
    AND t.relname = 'offers'
    AND c.conname = 'offers_status_check'
    AND c.contype = 'c';

  -- Extract all single-quoted literals from the constraint definition.
  -- This works for common forms like:
  --   CHECK ((status = ANY (ARRAY['draft'::text, 'sent'::text, ...]::text[])))
  --   CHECK (((status = 'draft'::text) OR (status = 'sent'::text) ...))
  SELECT COALESCE(array_agg(DISTINCT m[1]), ARRAY[]::text[])
    INTO existing_vals
  FROM regexp_matches(COALESCE(def, ''), '''([^'']+)''', 'g') AS m;

  merged_vals := (
    SELECT array_agg(DISTINCT v ORDER BY v)
    FROM unnest(existing_vals || ARRAY['rejected']) AS v
    WHERE v IS NOT NULL AND btrim(v) <> ''
  );

  SELECT string_agg(quote_literal(v), ',' ORDER BY v)
    INTO allowed_list
  FROM unnest(COALESCE(merged_vals, ARRAY['draft','sent','approved','rejected']::text[])) AS v;

  EXECUTE 'ALTER TABLE public.offers DROP CONSTRAINT IF EXISTS offers_status_check';
  EXECUTE 'ALTER TABLE public.offers ADD CONSTRAINT offers_status_check CHECK (status IN (' || allowed_list || '))';
END $$;
