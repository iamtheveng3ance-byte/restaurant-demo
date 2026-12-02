"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";

type Restaurant = {
  id: string;
  name: string;
  takeaway_enabled: boolean;
};

type MenuItem = {
  id: string;
  restaurant_id: string;
  name: string;
  category: string | null;
  price: number;
  photo_url: string | null;
  is_available: boolean;
};

type SaleOrder = {
  order_type: "dine_in" | "takeaway";
  total: number;
};

type Draft = {
  name: string;
  category: string;
  price: string;
  photo_url: string;
};

const emptyDraft: Draft = { name: "", category: "", price: "", photo_url: "" };

function validPhotoUrl(value: string) {
  if (!value.trim()) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export default function OwnerPage() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [noAccess, setNoAccess] = useState(false);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [sales, setSales] = useState<SaleOrder[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [newItem, setNewItem] = useState<Draft>(emptyDraft);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let mounted = true;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setUser(session?.user ?? null);
    });

    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) setLoginError("Session check nahi ho saka. Page refresh karein.");
      setUser(data.session?.user ?? null);
      setChecking(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
      if (messageTimer.current) clearTimeout(messageTimer.current);
    };
  }, []);

  const loadMenu = useCallback(async (restaurantId: string) => {
    const { data, error } = await supabase
      .from("menu_items")
      .select("id, restaurant_id, name, category, price, photo_url, is_available")
      .eq("restaurant_id", restaurantId)
      .order("category")
      .order("name");
    if (error) {
      flash("Menu load nahi hua. Owner setup SQL/RLS check karein.");
      return;
    }
    setItems((data as MenuItem[]) ?? []);
  }, []);

  const loadSales = useCallback(async (restaurantId: string) => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const { data, error } = await supabase
      .from("orders")
      .select("order_type, total")
      .eq("restaurant_id", restaurantId)
      .gte("created_at", start.toISOString());
    if (error) {
      flash("Sales load nahi hui. Owner setup SQL/RLS check karein.");
      return;
    }
    setSales((data as SaleOrder[]) ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setTimeout(() => {
        if (cancelled) return;
        setRestaurant(null);
        setItems([]);
        setSales([]);
        setNoAccess(false);
      }, 0);
      return () => {
        cancelled = true;
      };
    }

    void (async () => {
      const { data: assignment, error: assignmentError } = await supabase
        .from("restaurant_staff")
        .select("restaurant_id")
        .eq("user_id", user.id)
        .eq("role", "owner")
        .maybeSingle();
      if (cancelled) return;
      if (assignmentError || !assignment?.restaurant_id) {
        setNoAccess(true);
        return;
      }

      const { data: assignedRestaurant, error: restaurantError } = await supabase
        .from("restaurants")
        .select("id, name, takeaway_enabled")
        .eq("id", assignment.restaurant_id)
        .maybeSingle();
      if (cancelled) return;
      if (restaurantError || !assignedRestaurant) {
        setNoAccess(true);
        return;
      }

      setNoAccess(false);
      setRestaurant(assignedRestaurant as Restaurant);
      await Promise.all([
        loadMenu(assignedRestaurant.id),
        loadSales(assignedRestaurant.id),
      ]);
    })();

    return () => {
      cancelled = true;
    };
  }, [user, loadMenu, loadSales]);

  useEffect(() => {
    if (!restaurant) return;
    const timer = window.setInterval(() => {
      void loadSales(restaurant.id);
    }, 30000);
    return () => window.clearInterval(timer);
  }, [restaurant, loadSales]);

  function flash(text: string) {
    setMessage(text);
    if (messageTimer.current) clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(""), 3500);
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginError("");
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) setLoginError("Email ya password ghalat hai, ya account Supabase Auth mein nahi bana.");
  }

  async function logout() {
    await supabase.auth.signOut();
    setRestaurant(null);
    setItems([]);
    setSales([]);
    setNoAccess(false);
    setEditingId(null);
  }

  async function toggleTakeaway() {
    if (!restaurant) return;
    setBusy(true);
    const next = !restaurant.takeaway_enabled;
    const { data, error } = await supabase
      .from("restaurants")
      .update({ takeaway_enabled: next })
      .eq("id", restaurant.id)
      .select("id, name, takeaway_enabled");
    setBusy(false);
    if (error || !data?.length) {
      flash("Takeaway setting save nahi hui. Owner setup SQL run karein.");
      return;
    }
    setRestaurant(data[0] as Restaurant);
    flash(next ? "Takeaway on ho gaya." : "Takeaway band ho gaya.");
  }

  function validateDraft(value: Draft) {
    const price = Number(value.price);
    if (!value.name.trim() || !value.price.trim() || !Number.isFinite(price) || price < 0) {
      flash("Item ka naam aur zero ya us se zyada sahi price likhein.");
      return null;
    }
    if (!validPhotoUrl(value.photo_url)) {
      flash("Photo ke liye valid http/https URL dein.");
      return null;
    }
    return price;
  }

  async function addItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurant) return;
    const price = validateDraft(newItem);
    if (price === null) return;
    setBusy(true);
    const { error } = await supabase.from("menu_items").insert({
      restaurant_id: restaurant.id,
      name: newItem.name.trim(),
      category: newItem.category.trim() || null,
      price,
      photo_url: newItem.photo_url.trim() || null,
    });
    setBusy(false);
    if (error) {
      flash("Item add nahi hua. Owner permissions ya input check karein.");
      return;
    }
    setNewItem(emptyDraft);
    flash("Item add ho gaya.");
    await loadMenu(restaurant.id);
  }

  function startEdit(item: MenuItem) {
    setEditingId(item.id);
    setDraft({
      name: item.name,
      category: item.category ?? "",
      price: String(item.price),
      photo_url: item.photo_url ?? "",
    });
  }

  async function saveEdit(id: string) {
    if (!restaurant) return;
    const price = validateDraft(draft);
    if (price === null) return;
    setBusy(true);
    const { data, error } = await supabase
      .from("menu_items")
      .update({
        name: draft.name.trim(),
        category: draft.category.trim() || null,
        price,
        photo_url: draft.photo_url.trim() || null,
      })
      .eq("id", id)
      .eq("restaurant_id", restaurant.id)
      .select("id");
    setBusy(false);
    if (error || !data?.length) {
      flash("Save nahi hua. Owner permissions check karein.");
      return;
    }
    setEditingId(null);
    flash("Item update ho gaya.");
    await loadMenu(restaurant.id);
  }

  async function toggleAvailable(item: MenuItem) {
    if (!restaurant) return;
    setBusy(true);
    const { error } = await supabase
      .from("menu_items")
      .update({ is_available: !item.is_available })
      .eq("id", item.id)
      .eq("restaurant_id", restaurant.id);
    setBusy(false);
    if (error) {
      flash("Availability update nahi hui. Owner permissions check karein.");
      return;
    }
    flash(item.is_available ? "Item menu se temporarily band hai." : "Item menu par available hai.");
    await loadMenu(restaurant.id);
  }

  async function removeItem(item: MenuItem) {
    if (!restaurant || !window.confirm(`“${item.name}” menu se delete karna hai?`)) return;
    setBusy(true);
    const { error } = await supabase
      .from("menu_items")
      .delete()
      .eq("id", item.id)
      .eq("restaurant_id", restaurant.id);
    setBusy(false);
    if (error) {
      flash("Delete nahi hua. Owner permissions check karein.");
      return;
    }
    flash("Item delete ho gaya.");
    await loadMenu(restaurant.id);
  }

  const dineIn = sales.filter((sale) => sale.order_type === "dine_in");
  const takeaway = sales.filter((sale) => sale.order_type === "takeaway");
  const sum = (list: SaleOrder[]) =>
    list.reduce((total, sale) => total + Number(sale.total), 0);
  const formatMoney = (amount: number) => amount.toLocaleString("en-PK");

  if (checking) {
    return <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-8 text-stone-700">Session check ho raha hai…</main>;
  }

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f5f0] p-4 text-stone-900">
        <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-3xl border border-stone-200 bg-white p-7 shadow-lg">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-orange-700">Restaurant Demo</p>
            <h1 className="mt-2 text-2xl font-black">Owner Login</h1>
            <p className="mt-1 text-sm text-stone-600">Apne restaurant ka menu aur aaj ki sales manage karein.</p>
          </div>
          <label className="block text-sm font-semibold">Email
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" required />
          </label>
          <label className="block text-sm font-semibold">Password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" required />
          </label>
          {loginError && <p role="alert" className="text-sm text-red-700">{loginError}</p>}
          <button className="w-full rounded-xl bg-stone-900 py-3 font-bold text-white hover:bg-stone-700">Login</button>
          <p className="text-xs leading-5 text-stone-500">Owner account Supabase Authentication mein create aur restaurant ke saath assign hona chahiye.</p>
        </form>
      </main>
    );
  }

  if (noAccess) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-6 text-center text-stone-900">
        <div className="max-w-md rounded-3xl bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-black">Owner access nahi mila</h1>
          <p className="mt-2 text-stone-600">Is account ko owner role aur restaurant assign karein; Supabase owner setup SQL check karein.</p>
          <button type="button" onClick={() => void logout()} className="mt-5 rounded-xl bg-stone-900 px-5 py-3 font-semibold text-white">Logout</button>
        </div>
      </main>
    );
  }

  if (!restaurant) {
    return <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-8 text-stone-700">Owner dashboard load ho raha hai…</main>;
  }

  return (
    <main className="min-h-screen bg-[#f7f5f0] px-4 py-6 text-stone-900 sm:px-7">
      <div className="mx-auto max-w-5xl">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-orange-700">Owner dashboard</p>
            <h1 className="mt-1 text-2xl font-black sm:text-3xl">{restaurant.name}</h1>
            <p className="mt-1 text-sm text-stone-600">{user.email}</p>
          </div>
          <button type="button" onClick={() => void logout()} className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-700">Logout</button>
        </header>

        {message && <p role="status" className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-900">{message}</p>}

        <section className="mb-7">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold">Aaj ki sale</h2>
              <p className="text-sm text-stone-600">Aaj ke orders · har 30 second mein refresh</p>
            </div>
            <button type="button" disabled={busy} onClick={() => void loadSales(restaurant.id)} className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50">Refresh</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <article className="rounded-2xl bg-stone-900 p-5 text-white shadow-sm">
              <p className="text-sm text-stone-300">Total sales</p>
              <p className="mt-1 text-3xl font-black">Rs. {formatMoney(sum(sales))}</p>
              <p className="mt-1 text-sm text-stone-300">{sales.length} orders</p>
            </article>
            <article className="rounded-2xl bg-emerald-700 p-5 text-white shadow-sm">
              <p className="text-sm text-emerald-100">Dine-in</p>
              <p className="mt-1 text-3xl font-black">Rs. {formatMoney(sum(dineIn))}</p>
              <p className="mt-1 text-sm text-emerald-100">{dineIn.length} orders</p>
            </article>
            <article className="rounded-2xl bg-orange-600 p-5 text-white shadow-sm">
              <p className="text-sm text-orange-100">Takeaway</p>
              <p className="mt-1 text-3xl font-black">Rs. {formatMoney(sum(takeaway))}</p>
              <p className="mt-1 text-sm text-orange-100">{takeaway.length} orders</p>
            </article>
          </div>
        </section>

        <section className="mb-7 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-bold">Takeaway orders</h2>
            <p className="mt-1 text-sm text-stone-600">{restaurant.takeaway_enabled ? "Takeaway abhi customers ke liye on hai." : "Takeaway band hai; customers order nahi kar sakte."}</p>
          </div>
          <button type="button" disabled={busy} onClick={() => void toggleTakeaway()} className={`rounded-xl px-5 py-2.5 font-bold text-white disabled:opacity-50 ${restaurant.takeaway_enabled ? "bg-red-700 hover:bg-red-800" : "bg-emerald-700 hover:bg-emerald-800"}`}>
            {restaurant.takeaway_enabled ? "Band karein" : "On karein"}
          </button>
        </section>

        <section className="mb-7 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-xl font-extrabold">Naya menu item</h2>
          <p className="mt-1 mb-4 text-sm text-stone-600">Naam aur price zaroori hain; photo URL optional hai.</p>
          <form onSubmit={addItem} className="grid gap-3 sm:grid-cols-2">
            <input value={newItem.name} onChange={(event) => setNewItem({ ...newItem, name: event.target.value })} placeholder="Item ka naam" aria-label="Item ka naam" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" required />
            <input value={newItem.category} onChange={(event) => setNewItem({ ...newItem, category: event.target.value })} placeholder="Category, maslan BBQ" aria-label="Category" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" />
            <input value={newItem.price} onChange={(event) => setNewItem({ ...newItem, price: event.target.value })} placeholder="Price (Rs.)" aria-label="Price" inputMode="decimal" min="0" step="0.01" type="number" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" required />
            <input value={newItem.photo_url} onChange={(event) => setNewItem({ ...newItem, photo_url: event.target.value })} placeholder="Photo URL (optional)" aria-label="Photo URL" type="url" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" />
            <button disabled={busy} className="rounded-xl bg-emerald-700 py-3 font-bold text-white hover:bg-emerald-800 disabled:opacity-50 sm:col-span-2">{busy ? "Save ho raha hai…" : "Menu mein add karein"}</button>
          </form>
        </section>

        <section>
          <div className="mb-3 flex items-end justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold">Menu</h2>
              <p className="text-sm text-stone-600">{items.length} items · unavailable items customer menu se chhupe rehte hain</p>
            </div>
            <button type="button" disabled={busy} onClick={() => void loadMenu(restaurant.id)} className="rounded-xl border border-stone-300 bg-white px-4 py-2 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50">Refresh</button>
          </div>
          {items.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-stone-600">Menu khaali hai. Upar se pehla item add karein.</p>
          ) : (
            <div className="space-y-3">
              {items.map((item) => editingId === item.id ? (
                <form key={item.id} onSubmit={(event) => { event.preventDefault(); void saveEdit(item.id); }} className="grid gap-3 rounded-2xl border border-orange-200 bg-white p-4 shadow-sm sm:grid-cols-2">
                  <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} aria-label="Item name" className="rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-orange-600" required />
                  <input value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })} aria-label="Category" placeholder="Category" className="rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-orange-600" />
                  <input value={draft.price} onChange={(event) => setDraft({ ...draft, price: event.target.value })} aria-label="Price" type="number" min="0" step="0.01" className="rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-orange-600" required />
                  <input value={draft.photo_url} onChange={(event) => setDraft({ ...draft, photo_url: event.target.value })} aria-label="Photo URL" type="url" placeholder="Photo URL (optional)" className="rounded-xl border border-stone-300 px-3 py-2 outline-none focus:border-orange-600" />
                  <div className="flex gap-2 sm:col-span-2">
                    <button disabled={busy} className="flex-1 rounded-xl bg-emerald-700 py-2.5 font-semibold text-white disabled:opacity-50">Save</button>
                    <button type="button" onClick={() => setEditingId(null)} className="flex-1 rounded-xl bg-stone-100 py-2.5 font-semibold hover:bg-stone-200">Cancel</button>
                  </div>
                </form>
              ) : (
                <article key={item.id} className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200 bg-white p-4 shadow-sm ${item.is_available ? "" : "opacity-65"}`}>
                  <div className="flex min-w-0 items-center gap-3">
                    {item.photo_url && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.photo_url} alt={item.name} className="h-14 w-14 rounded-xl object-cover" />
                    )}
                    <div className="min-w-0">
                      <h3 className="font-bold">{item.name}</h3>
                      <p className="text-sm text-stone-600">{item.category ?? "Other"} · Rs. {formatMoney(Number(item.price))}{!item.is_available && " · Band hai"}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-sm">
                    <button type="button" disabled={busy} onClick={() => void toggleAvailable(item)} className="rounded-lg border border-stone-300 px-3 py-2 font-semibold hover:bg-stone-50 disabled:opacity-50">{item.is_available ? "Band karein" : "On karein"}</button>
                    <button type="button" disabled={busy} onClick={() => startEdit(item)} className="rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">Edit</button>
                    <button type="button" disabled={busy} onClick={() => void removeItem(item)} className="rounded-lg bg-red-700 px-3 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-50">Delete</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
