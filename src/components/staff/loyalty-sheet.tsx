"use client";

import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/ui/sheet";
import { api } from "@/components/ui/api";

interface Result {
  member: { name: string; phone: string; cardCode: string; stamps: number; points: number; visits: number; lastStampAt: string | null };
  progress: { current: number; target: number; reward: string; ready: boolean; tier?: string };
}

/** Staff: scan the guest's personal QR (camera or USB scanner) or type their phone to stamp / redeem. */
export function LoyaltySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const run = async (action: "lookup" | "stamp" | "redeem", q = query) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<Result>("/api/staff/loyalty", { body: { query: q, action } });
      setResult(r);
      if (action === "stamp") setMsg({ ok: true, text: `Stamped ✓ ${r.member.name} now has ${r.progress.current}/${r.progress.target}` });
      if (action === "redeem") setMsg({ ok: true, text: `Reward redeemed ✓ Give ${r.member.name}: ${r.progress.reward}` });
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  // Camera scanning where the browser supports BarcodeDetector (Chrome on Android, Edge, etc.).
  useEffect(() => {
    if (!scanning) return;
    type Detector = { detect: (v: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
    const BD = (window as unknown as { BarcodeDetector?: new (o: object) => Detector }).BarcodeDetector;
    let stream: MediaStream | null = null;
    let stop = false;
    (async () => {
      try {
        if (!BD) throw new Error("This browser can't scan. Type the phone number or use a USB scanner.");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const detector = new BD({ formats: ["qr_code"] });
        while (!stop) {
          const codes = await detector.detect(video.current).catch(() => []);
          if (codes[0]?.rawValue) {
            setQuery(codes[0].rawValue);
            setScanning(false);
            void run("lookup", codes[0].rawValue);
            break;
          }
          await new Promise((r) => setTimeout(r, 250));
        }
      } catch (e) {
        setMsg({ ok: false, text: (e as Error).message });
        setScanning(false);
      }
    })();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run is stable enough for a scan session
  }, [scanning]);

  return (
    <Sheet open={open} onClose={() => { setScanning(false); onClose(); }} title="Loyalty: stamp or redeem">
      <form onSubmit={(e) => { e.preventDefault(); void run("lookup"); }} className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} autoFocus placeholder="Scan card or type phone number"
          aria-label="Card code or phone number" className="flex-1 rounded-2xl border border-line bg-surface px-3 py-3 outline-none focus:ring-2 focus:ring-brand/40" />
        <button disabled={busy || query.trim().length < 3} className="rounded-2xl bg-ink px-4 font-semibold text-bg disabled:opacity-50">Find</button>
      </form>
      <button onClick={() => setScanning((s) => !s)} className="mt-2 w-full rounded-2xl border border-line py-2 text-sm font-semibold">
        {scanning ? "Stop camera" : "📷 Scan with camera"}
      </button>
      {scanning && <video ref={video} className="mt-2 aspect-square w-full rounded-2xl bg-black object-cover" muted playsInline />}
      {msg && <p role="status" className={`mt-3 rounded-xl px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200"}`}>{msg.text}</p>}
      {result && (
        <div className="mt-4 rounded-2xl border border-line p-4">
          <p className="text-lg font-bold">{result.member.name}</p>
          <p className="text-sm text-muted">{result.member.phone} · {result.member.visits} visits · card {result.member.cardCode}</p>
          <p className="mt-2 text-sm">Progress: <strong>{result.progress.current}/{result.progress.target}</strong> toward {result.progress.reward}{result.progress.tier ? ` · ${result.progress.tier}` : ""}</p>
          <div className="mt-3 flex gap-2">
            <button disabled={busy} onClick={() => run("stamp", result.member.cardCode)} className="flex-1 rounded-xl bg-brand py-2.5 font-semibold text-brand-ink disabled:opacity-50">⭐ Add visit</button>
            <button disabled={busy || !result.progress.ready || !!result.progress.tier} onClick={() => run("redeem", result.member.cardCode)}
              className="flex-1 rounded-xl border border-line py-2.5 font-semibold disabled:opacity-40">🎁 Redeem</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
