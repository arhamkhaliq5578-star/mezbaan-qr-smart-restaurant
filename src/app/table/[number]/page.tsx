import type { Metadata } from "next";
import Link from "next/link";
import { getRepo } from "@/lib/data";
import { toPublicHub } from "@/lib/domain/settings";
import { CustomerApp } from "@/components/customer/customer-app";
import { connectedGateways } from "@/lib/payments/service";

export const metadata: Metadata = { title: "Menu" };

/** Opened by scanning the table's QR code: /table/5?k=<secret token>. */
export default async function TablePage({ params, searchParams }: PageProps<"/table/[number]">) {
  const { number } = await params;
  const { k, source: src, pay } = await searchParams;
  const source = src === "nfc" || src === "qr" ? src : "link";
  const token = typeof k === "string" ? k : "";
  const n = Number(number);
  const repo = getRepo();
  const table = Number.isInteger(n) && token ? await repo.findTable(n, token) : null;

  if (!table) {
    return (
      <main className="mx-auto grid min-h-dvh max-w-md place-items-center p-6 text-center">
        <div>
          <p className="text-5xl">📷</p>
          <h1 className="mt-4 text-2xl font-bold">Please scan the QR code on your table</h1>
          <p className="mt-2 text-muted">This link is missing its table code or has expired. Scanning the code again fixes it.</p>
          <Link href="/" className="mt-6 inline-block text-sm text-brand underline">Mezbaan home</Link>
        </div>
      </main>
    );
  }

  const [account, settings] = await Promise.all([repo.getAccount(table.restaurantId), repo.getSettings(table.restaurantId)]);
  if (!account || account.status === "suspended") {
    return (
      <main className="mx-auto grid min-h-dvh max-w-md place-items-center p-6 text-center">
        <div>
          <p className="text-5xl">🕰️</p>
          <h1 className="mt-4 text-2xl font-bold">Ordering is paused here</h1>
          <p className="mt-2 text-muted">Please ask a member of staff for a menu.</p>
        </div>
      </main>
    );
  }
  const [menu, view] = await Promise.all([repo.getMenu(table.restaurantId), repo.getGuestView(table.id)]);
  const hub = toPublicHub(account.id, account.name, settings, account.allowedModules, await connectedGateways(table.restaurantId));
  return <CustomerApp menu={menu} tableNumber={table.number} token={token} initialView={{ ...view, hub }} source={source}
    payRef={typeof pay === "string" && /^MZ[A-Z0-9]{6,18}$/.test(pay) ? pay : null} />;
}
