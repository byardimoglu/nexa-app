-- Adds note field to offer_dealer_prices so draft dealer notes can carry into offers.
-- Run this in Supabase SQL Editor.

alter table public.offer_dealer_prices
  add column if not exists note text;