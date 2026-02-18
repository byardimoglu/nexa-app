-- Adds an optional manual override for consultancy fee (TRY).
-- If NULL, the app calculates consultancy_total automatically (default 20% rule).

alter table public.offers
  add column if not exists consultancy_total_override numeric;

-- Optional guardrails (safe to run repeatedly)
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'offers_consultancy_total_override_nonneg'
  ) then
    alter table public.offers
      add constraint offers_consultancy_total_override_nonneg
      check (consultancy_total_override is null or consultancy_total_override >= 0);
  end if;
end $$;
