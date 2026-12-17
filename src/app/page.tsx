import Link from "next/link";
import { headers } from "next/headers";
import QRCode from "qrcode";
import { getRepo } from "@/lib/data";
import { ThemeToggle } from "@/components/ui/theme-toggle";

/** Launcher: staff screens plus a printable QR code for every table. */
export default async function Home() {
  const repo = getRepo();
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const view = await repo.getStaffView();

  const qrs = await Promise.all(
    view.tables.map(async (t) => {
      const url = `${proto}://${host}/table/${t.number}?k=${encodeURIComponent(t.qrToken)}`;
      const svg = await QRCode.toString(url, { type: "svg", margin: 1, color: { dark: "#1f1a17", light: "#ffffff" } });
      return { t, url, svg };
    }),
  );

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <header className="flex items-center justify-between">
        <div>
          <p className="text-3xl font-black tracking-tight text-brand">Mezbaan <span className="font-urdu text-xl font-normal text-muted" lang="ur">میزبان</span></p>
          <p className="text-muted">Smart QR dining · {repo.kind === "memory" ? "Demo mode (data resets on restart)" : "Connected to Supabase"}</p>
        </div>
        <ThemeToggle />
      </header>

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        <Card href={qrs[4]?.url ?? "#"} emoji="📱" title="Guest menu" text="What a guest sees after scanning table 5's QR code." />
        <Card href="/floor" emoji="🗺️" title="Staff floor map" text="Live tables, order approvals and waiter calls." />
        <Card href="/kitchen" emoji="👨‍🍳" title="Kitchen display" text="Station queues with urgency timers." />
      </section>

      <section className="mt-10">
        <h2 className="text-xl font-bold">Table QR codes</h2>
        <p className="text-sm text-muted">Print these for each table, or open one on your phone to try ordering. Each code carries the table&apos;s secret token.</p>
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {qrs.map(({ t, url, svg }) => (
            <a key={t.id} href={url} className="rounded-2xl border border-line bg-surface p-3 text-center transition hover:-translate-y-0.5 hover:shadow">
              <div className="mx-auto aspect-square w-full overflow-hidden rounded-lg bg-white" dangerouslySetInnerHTML={{ __html: svg }} />
              <p className="mt-2 font-semibold">Table {t.number}</p>
              <p className="text-xs text-muted">{t.zone} · {t.seats} seats</p>
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}

function Card({ href, emoji, title, text }: { href: string; emoji: string; title: string; text: string }) {
  return (
    <Link href={href} className="rounded-3xl border border-line bg-surface p-5 transition hover:-translate-y-0.5 hover:shadow-lg">
      <p className="text-3xl">{emoji}</p>
      <p className="mt-2 text-lg font-semibold">{title}</p>
      <p className="text-sm text-muted">{text}</p>
    </Link>
  );
}
