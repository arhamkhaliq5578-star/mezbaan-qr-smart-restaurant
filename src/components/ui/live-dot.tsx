export function LiveDot({ live }: { live: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
      <span className={`size-2 rounded-full ${live ? "bg-emerald-500 shadow-[0_0_0_3px_rgb(16_185_129/0.25)]" : "bg-zinc-400"}`} />
      {live ? "Live" : "Reconnecting…"}
    </span>
  );
}
