import { notFound } from "next/navigation";
import MenuClient from "@/components/MenuClient";
import { supabase } from "@/lib/supabase";

export const instant = false;

export default async function RestaurantPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ table?: string }>;
}) {
  const [{ slug }, { table }] = await Promise.all([params, searchParams]);

  const { data: restaurant, error: restaurantError } = await supabase
    .from("restaurants")
    .select("id, name, slug, takeaway_enabled")
    .eq("slug", slug)
    .eq("is_active", true)
    .maybeSingle();

  if (restaurantError || !restaurant) notFound();

  const { data: items, error: itemsError } = await supabase
    .from("menu_items")
    .select("id, name, category, price, photo_url")
    .eq("restaurant_id", restaurant.id)
    .eq("is_available", true)
    .order("category");

  if (itemsError) {
    return (
      <main className="mx-auto max-w-xl p-8 text-center text-stone-800">
        Menu load nahi hua. Supabase schema setup check karke page refresh karein.
      </main>
    );
  }

  const parsedTable = table && /^\d+$/.test(table) ? Number(table) : NaN;
  const tableNo = Number.isSafeInteger(parsedTable) && parsedTable > 0 ? parsedTable : null;

  return <MenuClient restaurant={restaurant} items={items ?? []} tableNo={tableNo} />;
}