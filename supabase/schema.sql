-- Run once in Supabase Dashboard > SQL Editor.
-- RLS stays enabled: menu data is public, customer/order rows are not.

create table if not exists public.restaurants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique not null,
  takeaway_enabled boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  name text not null,
  category text,
  price numeric(10, 2) not null check (price >= 0),
  photo_url text,
  is_available boolean not null default true
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants(id) on delete cascade,
  order_type text not null check (order_type in ('dine_in', 'takeaway')),
  table_no int,
  customer_name text,
  customer_phone text,
  pickup_note text,
  payment_method text not null default 'cash',
  status text not null default 'new' check (status in ('new', 'ready', 'completed')),
  total numeric(10, 2) not null check (total >= 0),
  created_at timestamptz not null default now(),
  check (
    (order_type = 'dine_in' and table_no is not null)
    or (order_type = 'takeaway' and table_no is null)
  )
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  item_name text not null,
  price numeric(10, 2) not null check (price >= 0),
  qty int not null check (qty > 0)
);

alter table public.restaurants enable row level security;
alter table public.menu_items enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

drop policy if exists "Anyone can view active restaurants" on public.restaurants;
create policy "Anyone can view active restaurants"
  on public.restaurants for select to anon, authenticated
  using (is_active = true);

drop policy if exists "Anyone can view available menu items" on public.menu_items;
create policy "Anyone can view available menu items"
  on public.menu_items for select to anon, authenticated
  using (
    is_available = true
    and exists (
      select 1 from public.restaurants r
      where r.id = restaurant_id and r.is_active = true
    )
  );

grant select on public.restaurants, public.menu_items to anon, authenticated;

-- Create an order atomically, calculate prices from the DB, and return only a
-- short receipt code. Public clients cannot SELECT customer/order records.
create or replace function public.place_order(
  p_restaurant_id uuid,
  p_order_type text,
  p_table_no integer,
  p_customer_name text,
  p_customer_phone text,
  p_pickup_note text,
  p_items jsonb
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_restaurant public.restaurants%rowtype;
  v_item jsonb;
  v_menu_item public.menu_items%rowtype;
  v_lines jsonb := '[]'::jsonb;
  v_order_id uuid;
  v_qty integer;
  v_total numeric(10, 2) := 0;
begin
  if p_order_type is null or p_order_type not in ('dine_in', 'takeaway') then
    raise exception 'Invalid order type';
  end if;

  select * into v_restaurant
  from public.restaurants
  where id = p_restaurant_id and is_active = true;
  if not found then
    raise exception 'Restaurant is unavailable';
  end if;

  if p_order_type = 'dine_in' then
    if p_table_no is null or p_table_no < 1 then
      raise exception 'A valid table number is required';
    end if;
  else
    if not v_restaurant.takeaway_enabled then
      raise exception 'Takeaway is unavailable';
    end if;
    if nullif(trim(p_customer_name), '') is null
       or nullif(trim(p_customer_phone), '') is null then
      raise exception 'Name and phone are required for takeaway';
    end if;
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'At least one menu item is required';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_qty := (v_item->>'qty')::integer;
    if v_qty < 1 or v_qty > 99 then
      raise exception 'Invalid item quantity';
    end if;

    select * into v_menu_item
    from public.menu_items
    where id = (v_item->>'id')::uuid
      and restaurant_id = p_restaurant_id
      and is_available = true;
    if not found then
      raise exception 'A selected menu item is unavailable';
    end if;

    v_total := v_total + v_menu_item.price * v_qty;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'name', v_menu_item.name,
      'price', v_menu_item.price,
      'qty', v_qty
    ));
  end loop;

  insert into public.orders (
    restaurant_id, order_type, table_no, customer_name, customer_phone,
    pickup_note, payment_method, total
  ) values (
    p_restaurant_id,
    p_order_type,
    case when p_order_type = 'dine_in' then p_table_no else null end,
    case when p_order_type = 'takeaway' then trim(p_customer_name) else null end,
    case when p_order_type = 'takeaway' then trim(p_customer_phone) else null end,
    case when p_order_type = 'takeaway' then nullif(trim(p_pickup_note), '') else null end,
    'cash',
    v_total
  ) returning id into v_order_id;

  insert into public.order_items (order_id, item_name, price, qty)
  select v_order_id, line->>'name', (line->>'price')::numeric, (line->>'qty')::integer
  from jsonb_array_elements(v_lines) as line;

  return upper(substr(replace(v_order_id::text, '-', ''), 1, 8));
end;
$$;

revoke all on function public.place_order(uuid, text, integer, text, text, text, jsonb) from public;
grant execute on function public.place_order(uuid, text, integer, text, text, text, jsonb) to anon, authenticated;

insert into public.restaurants (name, slug)
values ('Lahori Tikka House', 'lahori-tikka'), ('Burger Point', 'burger-point')
on conflict (slug) do nothing;

insert into public.menu_items (restaurant_id, name, category, price)
select r.id, seed.name, seed.category, seed.price
from (values
  ('lahori-tikka', 'Chicken Tikka', 'BBQ', 450::numeric),
  ('lahori-tikka', 'Seekh Kabab', 'BBQ', 350::numeric),
  ('lahori-tikka', 'Naan', 'Bread', 40::numeric),
  ('burger-point', 'Zinger Burger', 'Burgers', 550::numeric),
  ('burger-point', 'Fries', 'Sides', 200::numeric),
  ('burger-point', 'Cold Drink', 'Drinks', 100::numeric)
) as seed(slug, name, category, price)
join public.restaurants r on r.slug = seed.slug
where not exists (
  select 1 from public.menu_items m
  where m.restaurant_id = r.id and m.name = seed.name
);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end
$$;