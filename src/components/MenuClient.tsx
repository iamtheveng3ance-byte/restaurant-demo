"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

type Restaurant = {
  id: string;
  name: string;
  slug: string;
  takeaway_enabled: boolean;
};

type MenuItem = {
  id: string;
  name: string;
  category: string | null;
  price: number;
  photo_url: string | null;
};

export default function MenuClient({
  restaurant,
  items,
  tableNo,
}: {
  restaurant: Restaurant;
  items: MenuItem[];
  tableNo: number | null;
}) {
  const [cart, setCart] = useState<Record<string, number>>({});
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [orderCode, setOrderCode] = useState<string | null>(null);
  const isDineIn = tableNo !== null;

  const cartItems = items.filter((item) => (cart[item.id] ?? 0) > 0);
  const total = cartItems.reduce(
    (sum, item) => sum + Number(item.price) * cart[item.id],
    0,
  );
  const categories = useMemo(
    () => Array.from(new Set(items.map((item) => item.category ?? "Other"))),
    [items],
  );

  function changeQuantity(id: string, delta: number) {
    setCart((current) => {
      const quantity = (current[id] ?? 0) + delta;
      const updated = { ...current };
      if (quantity <= 0) delete updated[id];
      else if (quantity <= 99) updated[id] = quantity;
      return updated;
    });
  }

  async function placeOrder() {
    setError("");
    if (cartItems.length === 0) {
      setError("Pehle menu se koi item select karein.");
      return;
    }
    if (!isDineIn && (!name.trim() || !phone.trim())) {
      setError("Takeaway ke liye naam aur phone number zaroori hain.");
      return;
    }

    setLoading(true);
    const { data, error: orderError } = await supabase.rpc("place_order", {
      p_restaurant_id: restaurant.id,
      p_order_type: isDineIn ? "dine_in" : "takeaway",
      p_table_no: isDineIn ? tableNo : null,
      p_customer_name: isDineIn ? null : name.trim(),
      p_customer_phone: isDineIn ? null : phone.trim(),
      p_pickup_note: isDineIn ? null : note.trim() || null,
      p_items: cartItems.map((item) => ({
        id: item.id,
        qty: cart[item.id],
      })),
    });

    if (orderError || !data) {
      setError(
        "Order save nahi hua. Database setup check karke dobara koshish karein.",
      );
      setLoading(false);
      return;
    }

    setOrderCode(data);
    setCart({});
    setLoading(false);
  }

  if (!isDineIn && !restaurant.takeaway_enabled) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-6 text-center text-stone-800">
        Is restaurant mein filhal takeaway band hai.
      </main>
    );
  }

  if (orderCode) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#f7f5f0] p-6 text-center text-stone-900">
        <div className="text-5xl" aria-hidden="true">✅</div>
        <p className="mt-5 text-sm font-bold uppercase tracking-[0.2em] text-emerald-700">Order confirmed</p>
        <h1 className="mt-2 text-3xl font-black">Order place ho gaya!</h1>
        <p className="mt-3 text-lg">Order number: <span className="font-bold">#{orderCode}</span></p>
        <p className="mt-2 text-stone-600">
          {isDineIn
            ? `Table ${tableNo} ka order kitchen ko bhej diya gaya hai.`
            : "Aapka takeaway order kitchen ko bhej diya gaya hai."}
        </p>
        <button
          onClick={() => setOrderCode(null)}
          className="mt-7 rounded-xl bg-stone-900 px-5 py-3 font-semibold text-white hover:bg-stone-700"
        >
          Naya order
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f7f5f0] pb-12 text-stone-900">
      <header className="sticky top-0 z-10 border-b border-stone-200 bg-white/95 px-5 py-4 shadow-sm backdrop-blur sm:px-8">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <div>
            <Link href="/" className="text-xs font-semibold text-orange-700 hover:underline">← Restaurants</Link>
            <h1 className="mt-1 text-xl font-black">{restaurant.name}</h1>
            <p className="text-sm text-stone-600">
              {isDineIn ? `Dine-in · Table ${String(tableNo).padStart(2, "0")}` : "Takeaway order"}
            </p>
          </div>
          {cartItems.length > 0 && (
            <a href="#your-order" className="rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white">
              Cart · {cartItems.reduce((sum, item) => sum + cart[item.id], 0)}
            </a>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-3xl space-y-7 px-5 py-7 sm:px-8">
        {items.length === 0 ? (
          <p className="rounded-2xl bg-white p-5 text-stone-600">Is restaurant ka menu abhi khaali hai.</p>
        ) : categories.map((category) => (
          <section key={category}>
            <h2 className="mb-3 text-xl font-extrabold">{category}</h2>
            <div className="space-y-3">
              {items.filter((item) => (item.category ?? "Other") === category).map((item) => (
                <article key={item.id} className="flex items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
                  <div className="flex min-w-0 items-center gap-3">
                    {item.photo_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={item.photo_url}
                        alt={item.name}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                        className="h-16 w-16 shrink-0 rounded-xl object-cover"
                      />
                    )}
                    <div className="min-w-0">
                      <h3 className="font-bold">{item.name}</h3>
                      <p className="mt-1 text-sm text-stone-600">Rs. {Number(item.price).toLocaleString("en-PK")}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {(cart[item.id] ?? 0) > 0 && (
                      <>
                        <button
                          type="button"
                          aria-label={`Remove one ${item.name}`}
                          onClick={() => changeQuantity(item.id, -1)}
                          className="grid h-9 w-9 place-items-center rounded-full bg-stone-100 text-xl hover:bg-stone-200"
                        >−</button>
                        <span className="w-4 text-center font-semibold">{cart[item.id]}</span>
                      </>
                    )}
                    <button
                      type="button"
                      aria-label={`Add one ${item.name}`}
                      onClick={() => changeQuantity(item.id, 1)}
                      className="grid h-9 w-9 place-items-center rounded-full bg-emerald-700 text-xl text-white hover:bg-emerald-800"
                    >+</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}

        {cartItems.length > 0 && (
          <section id="your-order" className="scroll-mt-28 space-y-4 rounded-3xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-xl font-extrabold">Aapka order</h2>
            <div className="space-y-2">
              {cartItems.map((item) => (
                <div key={item.id} className="flex justify-between gap-4 text-sm">
                  <span>{item.name} × {cart[item.id]}</span>
                  <span>Rs. {(Number(item.price) * cart[item.id]).toLocaleString("en-PK")}</span>
                </div>
              ))}
            </div>
            <div className="flex justify-between border-t border-stone-200 pt-3 font-bold">
              <span>Estimated total</span>
              <span>Rs. {total.toLocaleString("en-PK")}</span>
            </div>

            {!isDineIn && (
              <div className="space-y-3 pt-1">
                <label className="block text-sm font-medium">
                  Aapka naam
                  <input value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" />
                </label>
                <label className="block text-sm font-medium">
                  Phone number
                  <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" autoComplete="tel" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" />
                </label>
                <label className="block text-sm font-medium">
                  Pickup note <span className="font-normal text-stone-500">(optional)</span>
                  <input value={note} onChange={(event) => setNote(event.target.value)} className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" />
                </label>
              </div>
            )}

            <div className="rounded-xl bg-stone-50 p-3 text-sm">
              <p className="font-semibold">Payment</p>
              <p className="mt-1 text-stone-600">Cash</p>
            </div>
            {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
            <button
              type="button"
              onClick={placeOrder}
              disabled={loading}
              className="w-full rounded-xl bg-emerald-700 px-4 py-3.5 font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Order bheja ja raha hai…" : "Order place karein"}
            </button>
            <p className="text-center text-xs text-stone-500">Payment restaurant par cash mein hogi.</p>
          </section>
        )}
      </div>
    </main>
  );
}