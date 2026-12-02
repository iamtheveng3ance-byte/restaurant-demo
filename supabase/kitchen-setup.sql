-- Run this AFTER schema.sql in Supabase SQL Editor.
-- First create kitchen users in Authentication > Users (email/password), then run
-- this script to assign each account to exactly one restaurant.

create table if not exists public.restaurant_staff (
  user_id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.restaurant_staff enable row level security;
alter table public.restaurant_staff force row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- A signed-in kitchen user can read only their own restaurant assignment.
drop policy if exists "Staff can view own assignment" on public.restaurant_staff;
create policy "Staff can view own assignment"
  on public.restaurant_staff for select to authenticated
  using (user_id = (select auth.uid()));

grant select on public.restaurant_staff to authenticated;
revoke all on public.restaurant_staff from anon;

-- Kitchen users may read orders only for the restaurant assigned to their Auth UID.
drop policy if exists "Kitchen staff can view assigned orders" on public.orders;
create policy "Kitchen staff can view assigned orders"
  on public.orders for select to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
    )
  );

-- Only the status column may be updated through the client. The row still has
-- to belong to the authenticated user's assigned restaurant.
drop policy if exists "Kitchen staff can update assigned order status" on public.orders;
create policy "Kitchen staff can update assigned order status"
  on public.orders for update to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
    )
  )
  with check (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
    )
  );

-- Item details are visible only when the parent order belongs to that staff member.
drop policy if exists "Kitchen staff can view assigned order items" on public.order_items;
create policy "Kitchen staff can view assigned order items"
  on public.order_items for select to authenticated
  using (
    exists (
      select 1
      from public.orders o
      join public.restaurant_staff staff
        on staff.restaurant_id = o.restaurant_id
      where o.id = order_items.order_id
        and staff.user_id = (select auth.uid())
    )
  );

revoke all on public.orders, public.order_items from public, anon, authenticated;
grant select on public.orders, public.order_items to authenticated;
grant update (status) on public.orders to authenticated;

-- Map the two optional demo Auth users to their respective restaurants.
-- Create these emails in Supabase Authentication > Users before running this block.
insert into public.restaurant_staff (user_id, restaurant_id)
select u.id, r.id
from auth.users u
join public.restaurants r on r.slug = 'lahori-tikka'
where lower(u.email) = lower('kitchen.lahori@demo.com')
on conflict (user_id) do update set restaurant_id = excluded.restaurant_id;

insert into public.restaurant_staff (user_id, restaurant_id)
select u.id, r.id
from auth.users u
join public.restaurants r on r.slug = 'burger-point'
where lower(u.email) = lower('kitchen.burger@demo.com')
on conflict (user_id) do update set restaurant_id = excluded.restaurant_id;

-- Ensure order changes can be delivered to authorized Realtime subscribers.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end
$$;
