-- Defense in depth: these are backend-only tables. Keep them inaccessible to
-- browser roles even if a future schema change grants table privileges.
create policy "Deny browser access to payment transactions"
on public.payment_transactions
as restrictive
for all
to anon, authenticated
using (false)
with check (false);

create policy "Deny browser access to product reviews"
on public.product_reviews
as restrictive
for all
to anon, authenticated
using (false)
with check (false);

create policy "Deny browser access to stored payment methods"
on public.stored_payment_methods
as restrictive
for all
to anon, authenticated
using (false)
with check (false);
