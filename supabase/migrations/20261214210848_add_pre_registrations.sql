create table public.pre_registrations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  email text not null unique check (email = lower(btrim(email)) and char_length(email) between 3 and 255),
  whatsapp text not null check (whatsapp ~ '^[1-9][0-9][1-9][0-9]{7,8}$'),
  created_at timestamptz not null default now()
);

alter table public.pre_registrations enable row level security;
revoke all on public.pre_registrations from public, anon, authenticated, service_role;
grant insert on public.pre_registrations to service_role;

grant select on public.pre_registrations to authenticated;
create policy "Admins can view pre-registrations"
  on public.pre_registrations for select to authenticated
  using ((select public.is_admin()));
