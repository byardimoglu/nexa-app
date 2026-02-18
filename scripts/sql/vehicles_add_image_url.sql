-- Adds a place to store per-vehicle image URLs.
-- Run this in Supabase SQL editor.

alter table public.vehicles
add column if not exists image_url text;
