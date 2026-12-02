import Link from "next/link";
import { supabase } from "@/lib/supabase";

export const instant = false;

export default async function Home() {
  const { data: restaurants, error } = await supabase
    .from("restaurants")
    .select("id, name, slug, takeaway_enabled")
    .eq("is_active", true)
    .order("name");

  return (
    <main className="min-h-screen bg-[#f7f5f0] px-5 py-12 text-stone-900 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <p className="text-sm font-bold uppercase tracking-[0.25em] text-orange-700">
          Table & Takeaway
        </p>
        <h1 className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">
          Restaurant Demo
        </h1>
        <p className="mt-3 max-w-xl text-stone-600">
          Restaurant chunein, phir dine-in ya takeaway order shuru karein.
        </p>

        {error ? (
          <div className="mt-8 rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950">
            <h2 className="font-bold">Database setup abhi baqi hai</h2>
            <p className="mt-1 text-sm">
              Supabase SQL Editor mein <span className="font-semibold">supabase/schema.sql</span> run karein, phir page refresh karein.
            </p>
          </div>
        ) : restaurants?.length ? (
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {restaurants.map((restaurant) => (
              <article
                key={restaurant.id}
                className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm"
              >
                <div className="text-3xl" aria-hidden="true">🍽️</div>
                <h2 className="mt-3 text-xl font-bold">{restaurant.name}</h2>
                <div className="mt-5 flex flex-col gap-2">
                  <Link
                    href={`/r/${restaurant.slug}?table=5`}
                    className="rounded-xl bg-emerald-700 px-4 py-3 text-center font-semibold text-white transition hover:bg-emerald-800"
                  >
                    Dine-in · Table 5
                  </Link>
                  {restaurant.takeaway_enabled && (
                    <Link
                      href={`/r/${restaurant.slug}`}
                      className="rounded-xl bg-orange-600 px-4 py-3 text-center font-semibold text-white transition hover:bg-orange-700"
                    >
                      Takeaway order
                    </Link>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="mt-8 rounded-2xl bg-white p-5 text-stone-600">
            Abhi koi active restaurant nahi mila.
          </p>
        )}

        <footer className="mt-12 border-t border-stone-200 pt-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-stone-500">
            Staff login
          </p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
            <Link
              href="/kitchen"
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100"
            >
              Kitchen
            </Link>
            <Link
              href="/owner"
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100"
            >
              Owner
            </Link>
            <Link
              href="/admin"
              className="rounded-lg border border-stone-300 bg-white px-4 py-2 hover:bg-stone-100"
            >
              Super Admin
            </Link>
          </div>
        </footer>
      </div>
    </main>
  );
}