import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getRepo } from "@/lib/data";
import { formatMoney } from "@/lib/domain/pricing";
import { verifyDemoSig } from "@/lib/payments/service";
import { PAYMENT_METHOD_LABEL } from "@/lib/payments/types";

export const metadata: Metadata = { title: "Demo payment" };

/** Stands in for JazzCash / Easypaisa in demo mode so the whole flow can be tried without keys. */
export default async function DemoPayPage({ searchParams }: PageProps<"/pay/demo">) {
  await connection();
  const sp = await searchParams;
  const ref = typeof sp.ref === "string" ? sp.ref : "";
  const sig = typeof sp.sig === "string" ? sp.sig : "";
  if (!ref || !(await verifyDemoSig(ref, sig))) notFound();
  const p = await getRepo().getPayment(ref);
  if (!p || p.gateway !== "demo") notFound();
  const label = p.method === "cash" ? "Cash" : PAYMENT_METHOD_LABEL[p.method].label;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-5 p-6">
      <div className="rounded-3xl border border-line bg-surface p-6 text-center shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted">Demo payment page</p>
        <p className="mt-2 text-lg font-semibold">{label}</p>
        <p className="mt-1 text-4xl font-black">{formatMoney(p.amount)}</p>
        <p className="mt-2 text-xs text-muted">Ref {p.ref}</p>
        {p.status !== "pending" ? (
          <p className="mt-4 text-sm">This payment is already {p.status}.</p>
        ) : (
          <form method="post" action="/api/payments/demo" className="mt-6 grid gap-3">
            <input type="hidden" name="ref" value={ref} />
            <input type="hidden" name="sig" value={sig} />
            <button name="result" value="approve" className="rounded-2xl bg-emerald-600 py-3 font-semibold text-white">Approve payment</button>
            <button name="result" value="decline" className="rounded-2xl border border-line py-3 font-semibold">Decline</button>
          </form>
        )}
      </div>
      <p className="text-center text-xs text-muted">
        In live mode guests see the real JazzCash or Easypaisa page here. No money moves in demo mode.
      </p>
    </main>
  );
}
