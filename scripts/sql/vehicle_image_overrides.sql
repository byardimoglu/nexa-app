-- Manual vehicle image overrides
-- Purpose: Store curated image URLs per vehicle, instead of scraping.

create table if not exists public.vehicle_image_overrides (
  vehicle_id uuid primary key references public.vehicles(id) on delete cascade,
  image_url text not null,
  note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Keep updated_at fresh
create or replace function public.set_updated_at_timestamp()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_vehicle_image_overrides_updated_at on public.vehicle_image_overrides;
create trigger trg_vehicle_image_overrides_updated_at
before update on public.vehicle_image_overrides
for each row
execute function public.set_updated_at_timestamp();

-- Optional: read access from anon (adjust to your security needs)
-- If you have RLS enabled on your project, you may need to add policies.
