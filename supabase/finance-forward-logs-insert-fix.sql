-- Motor Wallah — Restrict anonymous inserts on finance_forward_logs
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Before this fix, the insert policy used `with check (true)` for anon, so
-- anyone with the publishable key could add unlimited spam rows. The only
-- writer is now the server route /api/finance-lead, which uses the service role
-- key (service_role bypasses RLS). Direct anon and authenticated inserts are
-- denied; staff can still read the table.

revoke insert on public.finance_forward_logs from anon, authenticated;
grant select on public.finance_forward_logs to authenticated;

drop policy if exists "finance forward logs insert" on public.finance_forward_logs;

notify pgrst, 'reload schema';
