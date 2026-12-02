-- Run this AFTER schema.sql and kitchen-setup.sql in Supabase SQL Editor.
-- Create owner Auth users first (Authentication > Users), then run this script.

alter table public.restaurant_staff
  add column if not exists role text not null default 'kitchen';

alter table public.restaurant_staff
  drop constraint if exists restaurant_staff_role_check;
alter table public.restaurant_staff
  add constraint restaurant_staff_role_check check (role in ('kitchen', 'owner'));

alter table public.restaurant_staff enable row level security;
alter table public.restaurant_staff force row level security;
alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

-- Keep staff assignments private and readable only by the logged-in user.
drop policy if exists "Staff can view own assignment" on public.restaurant_staff;
create policy "Staff can view own assignment"
  on public.restaurant_staff for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.restaurant_staff from public, anon;
grant select on public.restaurant_staff to authenticated;

-- Owners can view their own restaurant even when it is inactive, and can only
-- change its takeaway_enabled column (not ownership, name, or active status).
drop policy if exists "Owners can view assigned restaurant" on public.restaurants;
create policy "Owners can view assigned restaurant"
  on public.restaurants for select to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = restaurants.id
        and staff.role = 'owner'
    )
  );
drop policy if exists "Owners can update assigned restaurant" on public.restaurants;
create policy "Owners can update assigned restaurant"
  on public.restaurants for update to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = restaurants.id
        and staff.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = restaurants.id
        and staff.role = 'owner'
    )
  );
grant update (takeaway_enabled) on public.restaurants to authenticated;

-- Owners may view all menu rows, including unavailable items, and manage only
-- the menu that belongs to their assigned restaurant.
drop policy if exists "Owners can view assigned menu" on public.menu_items;
create policy "Owners can view assigned menu"
  on public.menu_items for select to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = menu_items.restaurant_id
        and staff.role = 'owner'
    )
  );
drop policy if exists "Owners can add assigned menu items" on public.menu_items;
create policy "Owners can add assigned menu items"
  on public.menu_items for insert to authenticated
  with check (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = menu_items.restaurant_id
        and staff.role = 'owner'
    )
  );
drop policy if exists "Owners can edit assigned menu items" on public.menu_items;
create policy "Owners can edit assigned menu items"
  on public.menu_items for update to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = menu_items.restaurant_id
        and staff.role = 'owner'
    )
  )
  with check (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = menu_items.restaurant_id
        and staff.role = 'owner'
    )
  );
drop policy if exists "Owners can delete assigned menu items" on public.menu_items;
create policy "Owners can delete assigned menu items"
  on public.menu_items for delete to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = menu_items.restaurant_id
        and staff.role = 'owner'
    )
  );
grant select, insert, update, delete on public.menu_items to authenticated;

-- Owners may read their own restaurant's order totals; no public access is
-- granted, and the kitchen's status-only update privilege remains separate.
drop policy if exists "Owners can view assigned orders" on public.orders;
create policy "Owners can view assigned orders"
  on public.orders for select to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
        and staff.role = 'owner'
    )
  );

-- Tighten kitchen policies so owner role is not implicitly granted kitchen actions.
drop policy if exists "Kitchen staff can view assigned orders" on public.orders;
create policy "Kitchen staff can view assigned orders"
  on public.orders for select to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
        and staff.role = 'kitchen'
    )
  );
drop policy if exists "Kitchen staff can update assigned order status" on public.orders;
create policy "Kitchen staff can update assigned order status"
  on public.orders for update to authenticated
  using (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
        and staff.role = 'kitchen'
    )
  )
  with check (
    exists (
      select 1 from public.restaurant_staff staff
      where staff.user_id = (select auth.uid())
        and staff.restaurant_id = orders.restaurant_id
        and staff.role = 'kitchen'
    )
  );

-- Create owner-only order-item read policy for any future owner order details.
drop policy if exists "Owners can view assigned order items" on public.order_items;
create policy "Owners can view assigned order items"
  on public.order_items for select to authenticated
  using (
    exists (
      select 1 from public.orders o
      join public.restaurant_staff staff on staff.restaurant_id = o.restaurant_id
      where o.id = order_items.order_id
        and staff.user_id = (select auth.uid())
        and staff.role = 'owner'
    )
  );

-- Add owner demo accounts to their own restaurant. Create the Auth users first.
insert into public.restaurant_staff (user_id, restaurant_id, role)
select u.id, r.id, 'owner'
from auth.users u
join public.restaurants r on r.slug = 'lahori-tikka'
where lower(u.email) = lower('owner.lahori@demo.com')
on conflict (user_id) do update
set restaurant_id = excluded.restaurant_id, role = excluded.role;

insert into public.restaurant_staff (user_id, restaurant_id, role)
select u.id, r.id, 'owner'
from auth.users u
join public.restaurants r on r.slug = 'burger-point'
where lower(u.email) = lower('owner.burger@demo.com')
on conflict (user_id) do update
set restaurant_id = excluded.restaurant_id, role = excluded.role;
