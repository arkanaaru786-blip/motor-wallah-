-- Motor Wallah — revoke anon INSERT on sensitive tables
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- The live probe showed the `anon` role had table-level INSERT privilege on
-- staff, payouts, banners, workshop_enquiries, leads and ad_leads. Row level
-- security already blocked most of these rows, but the grant itself lets the
-- publishable key send an empty array and get 201. Remove the grant.
--
-- The browser app signs each visitor in with Supabase anonymous auth
-- (role `authenticated`) before it writes, so public forms keep working.
-- Staff and admin actions also run as authenticated users.

revoke insert on public.staff from anon;
revoke insert on public.payouts from anon;
revoke insert on public.banners from anon;
revoke insert on public.workshop_enquiries from anon;
revoke insert on public.leads from anon;
revoke insert on public.ad_leads from anon;

notify pgrst, 'reload schema';
