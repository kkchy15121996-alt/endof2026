import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { toast } from "sonner";
import { BookOpen, Minus, Plus, ShoppingBag, Truck } from "lucide-react";
import { apiGet } from "@/lib/api";
import { cart, useCart } from "@/lib/cart";
import { inr } from "@/lib/checkout";
import type { Product } from "@/lib/types";
import { useMe } from "@/hooks/useMe";
import { PageLoader } from "@/components/AppShell";

export const card = "rounded-2xl border border-slate-200/90 bg-white shadow-[0_2px_12px_-4px_rgba(15,23,42,0.06)]";

export default function Store() {
  const { data, isLoading } = useQuery({ queryKey: ["store", "products"], queryFn: () => apiGet<Product[]>("/store/products") });
  const items = useCart();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const byId = new Map((data ?? []).map((p) => [p.id, p]));
  const lines = items.filter((i) => byId.has(i.product_id));
  const subtotal = lines.reduce((s, i) => s + byId.get(i.product_id)!.price * i.qty, 0);

  function checkout() {
    if (!me) { toast("Sign in to place your order"); navigate("/login"); return; }
    navigate("/checkout");
  }

  if (isLoading) return <PageLoader label="Loading the store" />;
  return (
    <div className="space-y-8" data-testid="store-page">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-700">Books & printed notes</p>
        <h1 className="mt-2 font-heading text-4xl tracking-tight sm:text-5xl">Delivered to your door.</h1>
        <p className="mt-2 flex items-center gap-2 text-sm text-slate-500"><Truck className="size-4 text-emerald-600" /> Pan-India delivery · Pay online, by UPI QR or Cash on Delivery</p>
      </div>
      <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="product-grid">
          {!data?.length && <p className="text-sm text-slate-500" data-testid="store-empty">No products yet — the admin can add them in Admin → Store.</p>}
          {data?.map((p, i) => (
            <motion.div key={p.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              className={`${card} flex flex-col overflow-hidden transition-shadow hover:shadow-lg`} data-testid={`product-card-${p.id}`}>
              {p.image_url ? <img src={p.image_url} alt={p.title} className="h-44 w-full object-cover" />
                : <div className="flex h-32 items-end bg-gradient-to-br from-amber-100 via-orange-50 to-sky-100 p-4"><BookOpen className="size-9 text-amber-700" /></div>}
              <div className="flex flex-1 flex-col p-5">
                <p className="text-[11px] font-bold uppercase tracking-widest text-amber-700">{p.kind}</p>
                <h3 className="mt-1 font-heading text-xl leading-snug" data-testid={`product-title-${p.id}`}>{p.title}</h3>
                {p.subtitle && <p className="text-xs text-slate-400">{p.subtitle}</p>}
                <p className="mt-2 flex-1 text-sm text-slate-600">{p.description}</p>
                <p className="mt-3"><span className="font-mono text-2xl font-bold" data-testid={`product-price-${p.id}`}>{inr(p.price)}</span>
                  {p.mrp > p.price && <span className="ml-2 text-sm text-slate-400 line-through">{inr(p.mrp)}</span>}</p>
                <button data-testid={`product-add-${p.id}`} onClick={() => { cart.add(p.id); toast.success(`${p.title} added to cart`); }}
                  className="mt-4 rounded-full bg-slate-900 py-2.5 text-sm font-semibold text-white transition-[transform,background-color] hover:-translate-y-0.5 hover:bg-slate-700">Add to cart</button>
              </div>
            </motion.div>
          ))}
        </div>
        <aside className={`${card} h-fit p-5 lg:sticky lg:top-24`} data-testid="cart-panel">
          <p className="flex items-center gap-2 font-heading text-xl"><ShoppingBag className="size-5 text-sky-700" /> Your cart</p>
          {!lines.length ? <p className="mt-3 text-sm text-slate-500" data-testid="cart-empty">Your cart is empty.</p> : (
            <ul className="mt-4 space-y-3">
              {lines.map((i) => {
                const p = byId.get(i.product_id)!;
                return (
                  <li key={i.product_id} className="flex items-center gap-3 text-sm" data-testid={`cart-line-${p.id}`}>
                    <span className="flex-1 leading-tight">{p.title}</span>
                    <span className="flex items-center gap-1 rounded-full border border-slate-200 px-1">
                      <button aria-label="Decrease" data-testid={`cart-dec-${p.id}`} onClick={() => cart.setQty(p.id, i.qty - 1)} className="p-1 hover:text-sky-700"><Minus className="size-3" /></button>
                      <span className="w-5 text-center font-mono" data-testid={`cart-qty-${p.id}`}>{i.qty}</span>
                      <button aria-label="Increase" data-testid={`cart-inc-${p.id}`} onClick={() => cart.setQty(p.id, i.qty + 1)} className="p-1 hover:text-sky-700"><Plus className="size-3" /></button>
                    </span>
                    <span className="w-16 text-right font-mono">{inr(p.price * i.qty)}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-4 flex justify-between border-t border-slate-100 pt-3 text-sm"><span>Subtotal</span><span className="font-mono font-semibold" data-testid="cart-subtotal">{inr(subtotal)}</span></div>
          <p className="mt-1 text-xs text-slate-400">Delivery charge is calculated at checkout from your state.</p>
          <button data-testid="cart-checkout-button" disabled={!lines.length} onClick={checkout}
            className="mt-4 w-full rounded-full bg-sky-600 py-3 font-semibold text-white transition-[transform,background-color] hover:-translate-y-0.5 hover:bg-sky-700 disabled:opacity-50">Checkout</button>
          <Link to="/orders" className="mt-3 block text-center text-xs text-sky-700 hover:underline" data-testid="store-my-orders-link">My orders & tracking</Link>
        </aside>
      </div>
    </div>
  );
}
