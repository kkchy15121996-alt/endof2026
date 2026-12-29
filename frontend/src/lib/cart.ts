// Tiny localStorage cart for delivered products (books / printed notes).
import { useSyncExternalStore } from "react";
import type { CartItemIn } from "@/lib/types";

const KEY = "kr_cart_v1";
const listeners = new Set<() => void>();
let cache: CartItemIn[] | null = null;

function read(): CartItemIn[] {
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    cache = Array.isArray(v) ? (v as CartItemIn[]).filter((i) => typeof i.product_id === "string" && i.qty > 0) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(items: CartItemIn[]) {
  cache = items;
  localStorage.setItem(KEY, JSON.stringify(items));
  listeners.forEach((l) => l());
}

export const cart = {
  add(product_id: string) {
    const items = read();
    const hit = items.find((i) => i.product_id === product_id);
    write(hit ? items.map((i) => (i.product_id === product_id ? { ...i, qty: Math.min(20, i.qty + 1) } : i)) : [...items, { product_id, qty: 1 }]);
  },
  setQty(product_id: string, qty: number) {
    write(qty < 1 ? read().filter((i) => i.product_id !== product_id) : read().map((i) => (i.product_id === product_id ? { ...i, qty: Math.min(20, qty) } : i)));
  },
  clear() { write([]); },
};

export function useCart(): CartItemIn[] {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, read, () => []);
}
