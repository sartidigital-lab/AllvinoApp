-- Profiles are optional. Catalog and checkout prices stay in their existing tables.
create table public.product_wine_profiles (
  product_id uuid primary key references public.produtos(id) on delete cascade,
  published boolean not null default false,
  profile jsonb not null default '{}'::jsonb,
  constraint profile_is_object check (jsonb_typeof(profile) = 'object' and octet_length(profile::text) <= 24000)
);

alter table public.product_wine_profiles enable row level security;
revoke all on public.product_wine_profiles from public, anon, authenticated;
grant select on public.product_wine_profiles to anon, authenticated;
grant insert, update on public.product_wine_profiles to authenticated;

create policy "Published wine profiles" on public.product_wine_profiles
  for select to anon, authenticated
  using (published and exists (
    select 1 from public.produtos p where p.id = product_id and p.publicado
  ));
create policy "Admins read draft profiles" on public.product_wine_profiles
  for select to authenticated using ((select public.is_admin()));
create policy "Admins create profiles" on public.product_wine_profiles
  for insert to authenticated with check ((select public.is_admin()));
create policy "Admins edit profiles" on public.product_wine_profiles
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
