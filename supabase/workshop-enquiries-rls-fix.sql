-- Motor Wallah — Tighten workshop_enquiries RLS
--
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Before this fix:
--   * any signed-in user could read every unclaimed broadcast enquiry
--     (assigned_workshop_id is null and status = 'New');
--   * any signed-in user could read every enquiry assigned to any partner
--     (the `exists (select 1 from public.partners ...)` clause);
--   * the update policy used `with check (true)`, so an updated row could be
--     moved to another workshop or changed to any owner.
--
-- After this fix:
--   * customer reads own enquiries (customer_id = auth.uid());
--   * a workshop reads and updates only enquiries assigned to its own shop
--     (public.shops.owner_id = auth.uid());
--   * staff read and update everything through public.is_staff().

-- Workshop read: assigned to this workshop only. No broadcast rows, no
-- partner-wide bypass.
drop policy if exists "workshop enquiries workshop read" on public.workshop_enquiries;
create policy "workshop enquiries workshop read"
  on public.workshop_enquiries for select
  to authenticated
  using (
    assigned_workshop_id is not null
    and assigned_workshop_id in (
      select s.id::text from public.shops s where s.owner_id = auth.uid()
    )
  );

-- Workshop update: same ownership rule on the old row and on the new row.
drop policy if exists "workshop enquiries workshop update" on public.workshop_enquiries;
create policy "workshop enquiries workshop update"
  on public.workshop_enquiries for update
  to authenticated
  using (
    assigned_workshop_id is not null
    and assigned_workshop_id in (
      select s.id::text from public.shops s where s.owner_id = auth.uid()
    )
  )
  with check (
    assigned_workshop_id is not null
    and assigned_workshop_id in (
      select s.id::text from public.shops s where s.owner_id = auth.uid()
    )
  );

notify pgrst, 'reload schema';
