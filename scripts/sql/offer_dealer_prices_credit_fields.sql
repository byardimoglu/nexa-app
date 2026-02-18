-- Adds credit-related fields to offer_dealer_prices so each dealer quote can store both cash and credit terms.
-- Run this in Supabase SQL Editor.

alter table public.offer_dealer_prices
  add column if not exists cash_price numeric,
  add column if not exists credit_price numeric,
  add column if not exists credit_amount numeric,
  add column if not exists credit_term_months integer,
  add column if not exists credit_interest_rate numeric;

-- Optional: keep term/interest in sane ranges
alter table public.offer_dealer_prices
  drop constraint if exists offer_dealer_prices_credit_term_months_chk;
alter table public.offer_dealer_prices
  add constraint offer_dealer_prices_credit_term_months_chk
  check (credit_term_months is null or (credit_term_months >= 1 and credit_term_months <= 60));

alter table public.offer_dealer_prices
  drop constraint if exists offer_dealer_prices_credit_interest_rate_chk;
alter table public.offer_dealer_prices
  add constraint offer_dealer_prices_credit_interest_rate_chk
  check (credit_interest_rate is null or (credit_interest_rate >= 0 and credit_interest_rate <= 100));
