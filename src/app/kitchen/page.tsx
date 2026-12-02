"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import type { FormEvent } from "react";
import { supabase } from "@/lib/supabase";

type OrderItem = {
  id: string;
  item_name: string;
  price: number;
  qty: number;
};

type Order = {
  id: string;
  restaurant_id: string;
  order_type: "dine_in" | "takeaway";
  table_no: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  pickup_note: string | null;
  status: "new" | "ready" | "completed";
  total: number;
  created_at: string;
  order_items: OrderItem[];
};

type WindowWithWebkitAudio = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export default function KitchenPage() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [restaurantId, setRestaurantId] = useState<string | null>(null);
  const [restaurantName, setRestaurantName] = useState("");
  const [screenError, setScreenError] = useState("");
  const [soundOn, setSoundOn] = useState(false);
  const [updatingOrder, setUpdatingOrder] = useState<string | null>(null);
  const soundRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);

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
      if (audioRef.current) void audioRef.current.close();
    };
  }, []);

  const beep = useCallback(() => {
    const context = audioRef.current;
    if (!soundRef.current || !context) return;

    for (let index = 0; index < 3; index += 1) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.frequency.value = 880;
      gain.gain.value = 0.25;
      const startAt = context.currentTime + index * 0.3;
      oscillator.start(startAt);
      oscillator.stop(startAt + 0.18);
    }
  }, []);

  async function enableSound() {
    const AudioContextConstructor =
      window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioContextConstructor) {
      setScreenError("Is browser mein notification sound supported nahi hai.");
      return;
    }

    const context = audioRef.current ?? new AudioContextConstructor();
    await context.resume();
    audioRef.current = context;
    soundRef.current = true;
    setSoundOn(true);
    beep();
  }

  const loadOrders = useCallback(async (assignedRestaurantId: string) => {
    const { data, error } = await supabase
      .from("orders")
      .select("id, restaurant_id, order_type, table_no, customer_name, customer_phone, pickup_note, status, total, created_at, order_items(id, item_name, price, qty)")
      .eq("restaurant_id", assignedRestaurantId)
      .in("status", ["new", "ready"])
      .order("created_at", { ascending: true });

    if (error) {
      setScreenError("Orders load nahi huay. Supabase kitchen setup aur RLS policies check karein.");
      return;
    }

    setScreenError("");
    setOrders((data as Order[]) ?? []);
  }, []);

  useEffect(() => {
    let cancelled = false;

    if (!user) return;

    void (async () => {
      const { data: staff, error: staffError } = await supabase
        .from("restaurant_staff")
        .select("restaurant_id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (cancelled) return;
      if (staffError || !staff?.restaurant_id) {
        setScreenError("Is login ko restaurant assign nahi hai. Kitchen setup SQL run karein aur user assignment check karein.");
        return;
      }

      const { data: restaurant, error: restaurantError } = await supabase
        .from("restaurants")
        .select("name")
        .eq("id", staff.restaurant_id)
        .maybeSingle();

      if (cancelled) return;
      if (restaurantError || !restaurant) {
        setScreenError("Assigned restaurant nahi mila. Supabase staff assignment check karein.");
        return;
      }

      setRestaurantName(restaurant.name);
      setRestaurantId(staff.restaurant_id);
    })();

    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !restaurantId) return;

    const initialLoadTimer = window.setTimeout(() => {
      void loadOrders(restaurantId);
    }, 0);
    const channel = supabase
      .channel(`kitchen-orders-${restaurantId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "orders" },
        (payload) => {
          if (payload.new.restaurant_id === restaurantId) beep();
          void loadOrders(restaurantId);
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "orders" },
        () => void loadOrders(restaurantId),
      )
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setScreenError("Live connection nahi ban saki. 15-second refresh phir bhi kaam karega.");
        }
      });

    const refreshTimer = window.setInterval(() => {
      void loadOrders(restaurantId);
    }, 15000);

    return () => {
      window.clearTimeout(initialLoadTimer);
      window.clearInterval(refreshTimer);
      void supabase.removeChannel(channel);
    };
  }, [user, restaurantId, loadOrders, beep]);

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
    setOrders([]);
    setRestaurantId(null);
    setRestaurantName("");
  }

  async function setOrderStatus(id: string, status: "ready" | "completed") {
    if (!restaurantId) return;
    setUpdatingOrder(id);
    const { error } = await supabase
      .from("orders")
      .update({ status })
      .eq("id", id)
      .eq("restaurant_id", restaurantId);

    if (error) {
      setScreenError("Order status update nahi hua. Kitchen RLS setup check karein.");
      setUpdatingOrder(null);
      return;
    }

    await loadOrders(restaurantId);
    setUpdatingOrder(null);
  }

  if (checking) {
    return <main className="grid min-h-screen place-items-center bg-stone-100 p-8 text-stone-700">Session check ho raha hai…</main>;
  }

  if (!user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-100 p-4 text-stone-900">
        <form onSubmit={login} className="w-full max-w-sm space-y-4 rounded-3xl border border-stone-200 bg-white p-7 shadow-lg">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.2em] text-orange-700">Restaurant Demo</p>
            <h1 className="mt-2 text-2xl font-black">Kitchen Login</h1>
            <p className="mt-1 text-sm text-stone-600">Apne restaurant ke kitchen account se login karein.</p>
          </div>
          <label className="block text-sm font-semibold">
            Email
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" required />
          </label>
          <label className="block text-sm font-semibold">
            Password
            <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" className="mt-1 w-full rounded-xl border border-stone-300 px-3 py-2.5 font-normal outline-none focus:border-orange-600" required />
          </label>
          {loginError && <p role="alert" className="text-sm text-red-700">{loginError}</p>}
          <button className="w-full rounded-xl bg-stone-900 py-3 font-bold text-white hover:bg-stone-700">Login</button>
          <p className="text-xs leading-5 text-stone-500">Account Supabase Dashboard ke Authentication section mein pehle create aur assign hona chahiye.</p>
        </form>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-stone-950 p-4 text-white sm:p-6">
      <header className="mx-auto mb-6 flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.22em] text-orange-400">Live orders</p>
          <h1 className="mt-1 text-2xl font-black sm:text-3xl">Kitchen{restaurantName ? ` · ${restaurantName}` : ""}</h1>
          <p className="mt-1 text-sm text-stone-400">{user.email}</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void enableSound()} className={`rounded-xl px-4 py-2.5 text-sm font-bold ${soundOn ? "bg-emerald-700" : "bg-amber-400 text-stone-950 hover:bg-amber-300"}`}>
            {soundOn ? "🔔 Sound on" : "🔕 Sound on karo"}
          </button>
          <button type="button" onClick={() => void logout()} className="rounded-xl bg-stone-800 px-4 py-2.5 text-sm font-semibold hover:bg-stone-700">Logout</button>
        </div>
      </header>

      <section className="mx-auto max-w-7xl">
        {screenError && <p role="alert" className="mb-4 rounded-xl border border-amber-700 bg-amber-950/60 p-4 text-amber-100">{screenError}</p>}
        {!restaurantId ? (
          <p className="mt-20 text-center text-lg text-stone-400">Restaurant assignment load ho raha hai… Agar yeh paigham rahe to kitchen setup SQL run karein.</p>
        ) : orders.length === 0 ? (
          <p className="mt-20 text-center text-lg text-stone-400">Abhi koi pending order nahi. Naye orders yahan live aayenge.</p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {orders.map((order) => {
              const isDineIn = order.order_type === "dine_in";
              return (
                <article key={order.id} className={`rounded-2xl p-4 text-stone-900 shadow-lg ${order.status === "ready" ? "bg-stone-300" : "bg-white"}`}>
                  <div className={`mb-3 rounded-xl p-3 text-center text-white ${isDineIn ? "bg-emerald-700" : "bg-orange-600"}`}>
                    <p className="text-3xl font-black">{isDineIn ? `TABLE ${String(order.table_no ?? "").padStart(2, "0")}` : "TAKEAWAY"}</p>
                    {!isDineIn && <p className="mt-1 text-sm">{order.customer_name} · {order.customer_phone}</p>}
                  </div>
                  {!isDineIn && order.pickup_note && <p className="mb-3 text-sm italic text-stone-700">Note: {order.pickup_note}</p>}
                  <ul className="space-y-2 text-lg font-medium">
                    {(order.order_items ?? []).map((item) => (
                      <li key={item.id} className="flex justify-between gap-3"><span>{item.qty} × {item.item_name}</span><span className="text-sm text-stone-600">Rs. {(Number(item.price) * item.qty).toLocaleString("en-PK")}</span></li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-center justify-between border-t border-stone-300 pt-3 text-sm text-stone-600">
                    <span>#{order.id.replace(/-/g, "").slice(0, 8).toUpperCase()} · {new Date(order.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                    <span className="font-bold text-stone-900">Rs. {Number(order.total).toLocaleString("en-PK")}</span>
                  </div>
                  {order.status === "new" ? (
                    <button type="button" disabled={updatingOrder === order.id} onClick={() => void setOrderStatus(order.id, "ready")} className="mt-4 w-full rounded-xl bg-blue-700 py-3 text-lg font-bold text-white hover:bg-blue-800 disabled:opacity-60">{updatingOrder === order.id ? "Update ho raha hai…" : "Order tayar hai"}</button>
                  ) : (
                    <button type="button" disabled={updatingOrder === order.id} onClick={() => void setOrderStatus(order.id, "completed")} className="mt-4 w-full rounded-xl bg-stone-900 py-3 text-lg font-bold text-white hover:bg-stone-700 disabled:opacity-60">{updatingOrder === order.id ? "Update ho raha hai…" : "Complete (hata do)"}</button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
