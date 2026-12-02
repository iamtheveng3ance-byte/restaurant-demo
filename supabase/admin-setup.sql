-- Run AFTER schema.sql, kitchen-setup.sql, and owner-setup.sql.
-- Create the admin Auth user first in Supabase Dashboard > Authentication > Users.
-- Then replace admin@demo.com below with that account's actual email and run this file.

create table if not exists public.super_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.super_admins enable row level security;
alter table public.super_admins force row level security;
alter table public.restaurant_staff enable row level security;
alter table public.restaurants enable row level security;
alter table public.orders enable row level security;

-- A signed-in user can only check their own super-admin membership.
drop policy if exists "Users can check own super admin membership" on public.super_admins;
create policy "Users can check own super admin membership"
  on public.super_admins for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.super_admins from public, anon;
grant select on public.super_admins to authenticated;

-- Restrict management of all restaurants to super admins.
drop policy if exists "Super admins can view all restaurants" on public.restaurants;
create policy "Super admins can view all restaurants"
  on public.restaurants for select to authenticated
  using (
    exists (
      select 1 from public.super_admins admin
      where admin.user_id = (select auth.uid())
    )
  );
drop policy if exists "Super admins can create restaurants" on public.restaurants;
create policy "Super admins can create restaurants"
  on public.restaurants for insert to authenticated
  with check (
    exists (
      select 1 from public.super_admins admin
      where admin.user_id = (select auth.uid())
    )
  );
drop policy if exists "Super admins can update restaurant activity" on public.restaurants;
create policy "Super admins can update restaurant activity"
  on public.restaurants for update to authenticated
  using (
    exists (
      select 1 from public.super_admins admin
      where admin.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.super_admins admin
      where admin.user_id = (select auth.uid())
    )
  );
grant select, insert on public.restaurants to authenticated;
grant update (is_active) on public.restaurants to authenticated;

-- Super admins can see order totals for every restaurant; no order write access.
drop policy if exists "Super admins can view all orders" on public.orders;
create policy "Super admins can view all orders"
  on public.orders for select to authenticated
  using (
    exists (
      select 1 from public.super_admins admin
      where admin.user_id = (select auth.uid())
    )
  );
grant select on public.orders to authenticated;

-- Admin-only RPC finds an already-created Supabase Auth user by email and
-- assigns that user to exactly one restaurant with an owner/kitchen role.
create or replace function public.assign_staff(
  p_email text,
  p_restaurant_id uuid,
  p_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid;
begin
  if auth.uid() is null or not exists (
    select 1 from public.super_admins admin
    where admin.user_id = (select auth.uid())
  ) then
    raise exception 'Super admin access required';
  end if;

  if p_role is null or p_role not in ('owner', 'kitchen') then
    raise exception 'Role must be owner or kitchen';
  end if;

  if not exists (
    select 1 from public.restaurants r where r.id = p_restaurant_id
  ) then
    raise exception 'Restaurant not found';
  end if;

  select u.id into v_user_id
  from auth.users u
  where lower(u.email) = lower(trim(p_email))
  limit 1;

  if v_user_id is null then
    raise exception 'No Supabase Auth user exists for this email';
  end if;

  insert into public.restaurant_staff (user_id, restaurant_id, role)
  values (v_user_id, p_restaurant_id, p_role)
  on conflict (user_id) do update
    set restaurant_id = excluded.restaurant_id,
        role = excluded.role;
end;
$$;

revoke all on function public.assign_staff(text, uuid, text) from public;
grant execute on function public.assign_staff(text, uuid, text) to authenticated;

-- Bootstrap exactly the chosen Auth user as the first super admin.
-- Ensure this email is yours before running. Do not expose an admin password in SQL.
insert into public.super_admins (user_id)
select u.id
from auth.users u
where lower(u.email) = lower('admin@demo.com')
on conflict (user_id) do nothing;
