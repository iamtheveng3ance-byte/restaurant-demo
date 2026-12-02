"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";

type Restaurant = {
  id: string;
  name: string;
  slug: string;
  takeaway_enabled: boolean;
  is_active: boolean;
};

type SaleOrder = {
  restaurant_id: string;
  order_type: "dine_in" | "takeaway";
  total: number;
};

type StaffRole = "owner" | "kitchen";

function makeSlug(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export default function AdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [sales, setSales] = useState<SaleOrder[]>([]);
  const [message, setMessage] = useState("");
  const [newName, setNewName] = useState("");
  const [newSlug, setNewSlug] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffRestaurant, setStaffRestaurant] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>("owner");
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

  const flash = useCallback((text: string) => {
    setMessage(text);
    if (messageTimer.current) clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(""), 4000);
  }, []);

  const loadAll = useCallback(async () => {
    const [{ data: restaurantData, error: restaurantError }, { data: saleData, error: saleError }] = await Promise.all([
      supabase
        .from("restaurants")
        .select("id, name, slug, takeaway_enabled, is_active")
        .order("created_at", { ascending: true }),
      (() => {
        const start = new Date();
        start.setHours(0, 0, 0, 0);
        return supabase
          .from("orders")
          .select("restaurant_id, order_type, total")
          .gte("created_at", start.toISOString());
      })(),
    ]);

    if (restaurantError || saleError) {
      flash("Data load nahi hua. Admin setup SQL aur RLS permissions check karein.");
      return;
    }
    setRestaurants((restaurantData as Restaurant[]) ?? []);
    setSales((saleData as SaleOrder[]) ?? []);
  }, [flash]);

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      const resetTimer = window.setTimeout(() => {
        if (cancelled) return;
        setIsAdmin(null);
        setRestaurants([]);
        setSales([]);
      }, 0);
      return () => {
        cancelled = true;
        window.clearTimeout(resetTimer);
      };
    }

    void (async () => {
      const { data, error } = await supabase
        .from("super_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        setIsAdmin(false);
        flash("Admin membership check nahi hua. admin-setup.sql run hua hai?");
        return;
      }
      const allowed = Boolean(data);
      setIsAdmin(allowed);
      if (allowed) await loadAll();
    })();

    return () => {
      cancelled = true;
    };
  }, [user, loadAll, flash]);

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
    setRestaurants([]);
    setSales([]);
    setIsAdmin(null);
  }

  async function addRestaurant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newName.trim();
    const slug = makeSlug(newSlug || newName);
    if (!name || !slug) {
      flash("Restaurant ka naam aur valid link/slug likhein.");
      return;
    }

    setBusy(true);
    const { error } = await supabase.from("restaurants").insert({ name, slug });
    setBusy(false);
    if (error) {
      flash(error.code === "23505" ? "Yeh restaurant link pehle se maujood hai." : "Restaurant create nahi hua. Admin permissions check karein.");
      return;
    }
    setNewName("");
    setNewSlug("");
    flash("Restaurant create ho gaya.");
    await loadAll();
  }

  async function toggleActive(restaurant: Restaurant) {
    const next = !restaurant.is_active;
    if (!next && !window.confirm(`“${restaurant.name}” band karna hai? Customer uska menu nahi khol sakenge.`)) return;

    setBusy(true);
    const { data, error } = await supabase
      .from("restaurants")
      .update({ is_active: next })
      .eq("id", restaurant.id)
      .select("id");
    setBusy(false);
    if (error || !data?.length) {
      flash("Restaurant status update nahi hua. Admin permissions check karein.");
      return;
    }
    flash(next ? "Restaurant chalu ho gaya." : "Restaurant band ho gaya.");
    await loadAll();
  }

  async function assignStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!staffEmail.trim() || !staffRestaurant) {
      flash("Email aur restaurant select karein.");
      return;
    }

    setBusy(true);
    const { error } = await supabase.rpc("assign_staff", {
      p_email: staffEmail.trim(),
      p_restaurant_id: staffRestaurant,
      p_role: staffRole,
    });
    setBusy(false);
    if (error) {
      flash(error.message.includes("No Supabase Auth user")
        ? "Is email ka user Supabase Authentication mein pehle create karein."
        : "User assign nahi hua. Admin setup aur permissions check karein.");
      return;
    }
    setStaffEmail("");
    flash("User restaurant aur role ke saath assign ho gaya.");
  }

  const sum = (list: SaleOrder[]) =>
    list.reduce((total, sale) => total + Number(sale.total), 0);
  const money = (amount: number) => amount.toLocaleString("en-PK");
  const dineInAll = sales.filter((sale) => sale.order_type === "dine_in");
  const takeawayAll = sales.filter((sale) => sale.order_type === "takeaway");

  if (checking) {
    return <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-8 text-stone-700">Session check ho raha hai…</main>;
  }

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f7f5f0] p-4 text-stone-900">
        <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-3xl border border-stone-200 bg-white p-7 shadow-lg">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-orange-700">Restaurant Demo</p>
            <h1 className="mt-2 text-2xl font-black">Super Admin Login</h1>
            <p className="mt-1 text-sm text-stone-600">Restaurants aur unki aaj ki sales manage karein.</p>
          </div>
          <label className="block text-sm font-semibold">Email
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" required />
          </label>
          <label className="block text-sm font-semibold">Password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" required />
          </label>
          {loginError && <p role="alert" className="text-sm text-red-700">{loginError}</p>}
          <button className="w-full rounded-xl bg-stone-900 py-3 font-bold text-white hover:bg-stone-700">Login</button>
          <p className="text-xs leading-5 text-stone-500">Admin user Supabase Authentication mein pehle create ho aur super admin ke taur par assign ho.</p>
        </form>
      </main>
    );
  }

  if (isAdmin === null) {
    return <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-8 text-stone-700">Admin access check ho raha hai…</main>;
  }

  if (!isAdmin) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f7f5f0] p-6 text-center text-stone-900">
        <div className="max-w-md rounded-3xl bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-black">Super admin access nahi mila</h1>
          <p className="mt-2 text-stone-600">Is account ko Supabase mein super admin ke taur par authorize karein.</p>
          <button type="button" onClick={() => void logout()} className="mt-5 rounded-xl bg-stone-900 px-5 py-3 font-semibold text-white">Logout</button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f7f5f0] px-4 py-6 text-stone-900 sm:px-7">
      <div className="mx-auto max-w-6xl">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.22em] text-orange-700">Platform control</p>
            <h1 className="mt-1 text-3xl font-black">Super Admin</h1>
            <p className="mt-1 text-sm text-stone-600">{user.email}</p>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => void loadAll()} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm font-semibold hover:bg-stone-50 disabled:opacity-50">Refresh</button>
            <button type="button" onClick={() => void logout()} className="rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-stone-700">Logout</button>
          </div>
        </header>

        {message && <p role="status" className="mb-5 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm font-medium text-sky-900">{message}</p>}

        <section className="mb-8">
          <h2 className="mb-3 text-xl font-extrabold">Sab restaurants ki aaj ki sale</h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <article className="rounded-2xl bg-stone-900 p-5 text-white shadow-sm"><p className="text-sm text-stone-300">Total</p><p className="mt-1 text-3xl font-black">Rs. {money(sum(sales))}</p><p className="mt-1 text-sm text-stone-300">{sales.length} orders</p></article>
            <article className="rounded-2xl bg-emerald-700 p-5 text-white shadow-sm"><p className="text-sm text-emerald-100">Dine-in</p><p className="mt-1 text-3xl font-black">Rs. {money(sum(dineInAll))}</p><p className="mt-1 text-sm text-emerald-100">{dineInAll.length} orders</p></article>
            <article className="rounded-2xl bg-orange-600 p-5 text-white shadow-sm"><p className="text-sm text-orange-100">Takeaway</p><p className="mt-1 text-3xl font-black">Rs. {money(sum(takeawayAll))}</p><p className="mt-1 text-sm text-orange-100">{takeawayAll.length} orders</p></article>
            <article className="rounded-2xl bg-blue-800 p-5 text-white shadow-sm"><p className="text-sm text-blue-100">Restaurants</p><p className="mt-1 text-3xl font-black">{restaurants.length}</p><p className="mt-1 text-sm text-blue-100">{restaurants.filter((restaurant) => restaurant.is_active).length} chalu</p></article>
          </div>
        </section>

        <section className="mb-8">
          <div className="mb-3 flex items-end justify-between gap-3">
            <div><h2 className="text-xl font-extrabold">Restaurants</h2><p className="text-sm text-stone-600">Har restaurant ki aaj ki sale aur customer links.</p></div>
          </div>
          {restaurants.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-stone-300 bg-white p-6 text-center text-stone-600">Abhi restaurants nahi hain. Neeche se pehla restaurant banayein.</p>
          ) : (
            <div className="space-y-3">
              {restaurants.map((restaurant) => {
                const restaurantSales = sales.filter((sale) => sale.restaurant_id === restaurant.id);
                const dineIn = restaurantSales.filter((sale) => sale.order_type === "dine_in");
                const takeaway = restaurantSales.filter((sale) => sale.order_type === "takeaway");
                const customerPath = `/r/${restaurant.slug}`;
                return (
                  <article key={restaurant.id} className={`rounded-2xl border border-stone-200 bg-white p-5 shadow-sm ${restaurant.is_active ? "" : "opacity-70"}`}>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold">{restaurant.name}<span className={`rounded-full px-2.5 py-1 text-xs font-bold text-white ${restaurant.is_active ? "bg-emerald-700" : "bg-red-700"}`}>{restaurant.is_active ? "Chalu" : "Band"}</span></h3>
                        <p className="mt-1 text-sm text-stone-600">Customer link: <Link href={customerPath} className="font-medium text-blue-800 underline">{customerPath}</Link></p>
                      </div>
                      <button type="button" disabled={busy} onClick={() => void toggleActive(restaurant)} className={`rounded-xl px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50 ${restaurant.is_active ? "bg-red-700 hover:bg-red-800" : "bg-emerald-700 hover:bg-emerald-800"}`}>{restaurant.is_active ? "Band karein" : "Chalu karein"}</button>
                    </div>
                    <div className="mt-4 grid gap-2 sm:grid-cols-3">
                      <div className="rounded-xl bg-stone-100 p-3"><p className="text-sm text-stone-600">Aaj ki sale</p><p className="font-bold">Rs. {money(sum(restaurantSales))} <span className="font-normal">({restaurantSales.length} orders)</span></p></div>
                      <div className="rounded-xl bg-emerald-50 p-3"><p className="text-sm text-stone-600">Dine-in</p><p className="font-bold">Rs. {money(sum(dineIn))} <span className="font-normal">({dineIn.length})</span></p></div>
                      <div className="rounded-xl bg-orange-50 p-3"><p className="text-sm text-stone-600">Takeaway</p><p className="font-bold">Rs. {money(sum(takeaway))} <span className="font-normal">({takeaway.length})</span></p></div>
                    </div>
                    <p className="mt-3 text-xs text-stone-500">Dine-in table link: {customerPath}?table=NUMBER</p>
                  </article>
                );
              })}
            </div>
          )}
        </section>

        <section className="mb-8 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-xl font-extrabold">Naya restaurant</h2>
          <p className="mt-1 mb-4 text-sm text-stone-600">Link slug unique hoga, misal: karachi-biryani.</p>
          <form onSubmit={addRestaurant} className="grid gap-3 sm:grid-cols-2">
            <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Restaurant ka naam" aria-label="Restaurant ka naam" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" required />
            <input value={newSlug} onChange={(event) => setNewSlug(event.target.value)} onBlur={() => { if (!newSlug.trim() && newName.trim()) setNewSlug(makeSlug(newName)); }} placeholder="Link slug (optional)" aria-label="Link slug" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" title="Lowercase English letters, numbers aur hyphens use karein" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" />
            <button disabled={busy} className="rounded-xl bg-emerald-700 py-3 font-bold text-white hover:bg-emerald-800 disabled:opacity-50 sm:col-span-2">{busy ? "Create ho raha hai…" : "Restaurant banayein"}</button>
          </form>
        </section>

        <section className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-xl font-extrabold">Owner / Kitchen account assign karein</h2>
          <p className="mt-1 mb-4 text-sm text-stone-600">Pehle user ko Supabase Authentication mein create karein. Yahan email, restaurant aur role select karein.</p>
          <form onSubmit={assignStaff} className="grid gap-3 sm:grid-cols-3">
            <input type="email" value={staffEmail} onChange={(event) => setStaffEmail(event.target.value)} placeholder="User ki email" aria-label="User ki email" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" required />
            <select value={staffRestaurant} onChange={(event) => setStaffRestaurant(event.target.value)} aria-label="Restaurant select karein" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600" required>
              <option value="">Restaurant select karein</option>
              {restaurants.map((restaurant) => <option key={restaurant.id} value={restaurant.id}>{restaurant.name}</option>)}
            </select>
            <select value={staffRole} onChange={(event) => setStaffRole(event.target.value as StaffRole)} aria-label="Role select karein" className="rounded-xl border border-stone-300 px-3 py-2.5 outline-none focus:border-orange-600">
              <option value="owner">Owner</option><option value="kitchen">Kitchen</option>
            </select>
            <button disabled={busy} className="rounded-xl bg-blue-800 py-3 font-bold text-white hover:bg-blue-900 disabled:opacity-50 sm:col-span-3">{busy ? "Assign ho raha hai…" : "User assign karein"}</button>
          </form>
        </section>
      </div>
    </main>
  );
}
