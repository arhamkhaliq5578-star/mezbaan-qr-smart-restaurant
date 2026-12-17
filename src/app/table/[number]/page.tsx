import type { Metadata } from "next";
import Link from "next/link";
import { getRepo } from "@/lib/data";
import { CustomerApp } from "@/components/customer/customer-app";

export const metadata: Metadata = { title: "Menu" };

/** Opened by scanning the table's QR code: /table/5?k=<secret token>. */
export default async function TablePage({ params, searchParams }: PageProps<"/table/[number]">) {
  const { number } = await params;
  const { k } = await searchParams;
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

  const [menu, view] = await Promise.all([repo.getMenu(), repo.getGuestView(table.id)]);
  return <CustomerApp menu={menu} tableNumber={table.number} token={token} initialView={view} />;
}
