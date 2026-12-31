// Razorpay Standard Checkout: the server creates the order/subscription (amount from its catalog);
// the browser only opens Razorpay's hosted modal and sends the signed result back for verification.
import type { QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ApiError, apiPost } from "@/lib/api";
import type { CheckoutOut, Course, MyAccess } from "@/lib/types";

interface RazorpayInstance { open(): void; on(event: string, cb: (r: unknown) => void): void }
declare global {
  interface Window { Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance }
}

let loader: Promise<void> | null = null;
export function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  loader ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => resolve();
    s.onerror = () => { loader = null; reject(new Error("Checkout failed to load")); };
    document.body.appendChild(s);
  });
  return loader;
}

export function errDetail(err: unknown, fallback = "Something went wrong"): string {
  if (err instanceof ApiError) {
    const d = (err.body as { detail?: unknown } | null)?.detail;
    if (typeof d === "string") return d;
  }
  return err instanceof Error && err.message ? err.message : fallback;
}

/** Resolves true once the server has verified the payment and unlocked the course. */
export async function buyCourse(course: Course, qc: QueryClient, brand: string, color: string, coinsToApply = 0): Promise<boolean> {
  const co = await apiPost<CheckoutOut>("/billing/checkout", { course_id: course.id, coins_to_apply: coinsToApply, checkout_id: globalThis.crypto?.randomUUID?.() || `course-${course.id}-${Date.now()}` });
  if (co.mode === "coins") {
    toast.success(`${course.title} unlocked with ${co.coins_used} KapaCoins`);
    await qc.invalidateQueries();
    return true;
  }
  if (co.mode === "demo") {  // admin runs Razorpay on the dummy test key: simulated payment, no money moves
    await apiPost<MyAccess>("/billing/demo-confirm", { order_id: co.order_id });
    toast.success(`DEMO payment done — ${course.title} unlocked (no real money moved)`);
    await qc.invalidateQueries();
    return true;
  }
  await loadCheckout();
  return new Promise<boolean>((resolve) => {
    const rz = new window.Razorpay!({
      key: co.key_id,
      name: brand,
      description: `${co.name} — ${co.description}`,
      ...(co.mode === "order" ? { order_id: co.order_id, amount: co.amount, currency: co.currency } : { subscription_id: co.subscription_id }),
      prefill: { name: co.prefill_name, email: co.prefill_email },
      theme: { color },
      handler: async (resp: Record<string, string>) => {
        try {
          await apiPost<MyAccess>("/billing/verify", resp);
          toast.success(`${course.title} unlocked — happy learning!`);
          await qc.invalidateQueries();
          resolve(true);
        } catch (err) {
          toast.error(errDetail(err, "We could not confirm the payment yet"));
          resolve(false);
        }
      },
      modal: { ondismiss: () => resolve(false) },
    });
    rz.on("payment.failed", () => toast.error("Payment failed. If money was deducted, the bank will reverse it."));
    rz.open();
  });
}

export async function buyTeacherBatch(
  batch: { id: string; title: string },
  qc: QueryClient,
  brand: string,
  color: string,
  coinsToApply = 0,
): Promise<boolean> {
  const checkoutId = globalThis.crypto?.randomUUID?.() || `batch-${batch.id}-${Date.now()}`;
  const checkout = await apiPost<{
    mode: "coins" | "free" | "demo" | "order";
    batch_id?: string;
    coins_used?: number;
    key_id?: string;
    order_id?: string;
    amount?: number;
    currency?: string;
    name?: string;
    prefill_name?: string;
    prefill_email?: string;
  }>("/batches/enroll", { batch_id: batch.id, coins_to_apply: coinsToApply, checkout_id: checkoutId });
  if (checkout.mode === "coins" || checkout.mode === "free") {
    toast.success(checkout.mode === "coins" ? `${batch.title} unlocked with ${checkout.coins_used ?? 0} KapaCoins` : `${batch.title} is free — enrolment confirmed`);
    await qc.invalidateQueries();
    return true;
  }
  if (checkout.mode === "demo") {
    await apiPost("/batches/demo-confirm", { order_id: checkout.order_id });
    toast.success(`DEMO payment done — ${batch.title} unlocked (no real money moved)`);
    await qc.invalidateQueries();
    return true;
  }
  if (!checkout.key_id || !checkout.order_id) throw new Error("Payment checkout details are incomplete");
  const result = await openRazorpay({
    key_id: checkout.key_id,
    order_id: checkout.order_id,
    amount: checkout.amount ?? 0,
    name: checkout.name ?? batch.title,
    prefill_name: checkout.prefill_name ?? "",
    prefill_email: checkout.prefill_email ?? "",
    prefill_contact: "",
  }, brand, color);
  if (!result) {
    await apiPost("/batches/cancel", { checkout_id: checkoutId });
    return false;
  }
  await apiPost("/batches/verify", result);
  toast.success(`${batch.title} unlocked — happy learning!`);
  await qc.invalidateQueries();
  return true;
}

/** Opens Razorpay for a store order; resolves with the signed result, or null if the buyer closes it. */
export async function openRazorpay(o: { key_id: string; order_id: string; amount: number; name: string; prefill_name: string; prefill_email: string; prefill_contact: string }, brand: string, color: string): Promise<Record<string, string> | null> {
  await loadCheckout();
  return new Promise((resolve) => {
    const rz = new window.Razorpay!({
      key: o.key_id, name: brand, description: o.name, order_id: o.order_id, amount: o.amount, currency: "INR",
      prefill: { name: o.prefill_name, email: o.prefill_email, contact: o.prefill_contact }, theme: { color },
      handler: (resp: Record<string, string>) => resolve(resp),
      modal: { ondismiss: () => resolve(null) },
    });
    rz.on("payment.failed", () => toast.error("Payment failed. If money was deducted, the bank will reverse it."));
    rz.open();
  });
}

export const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
