import "server-only";

/** Gateway callbacks arrive as form posts, JSON or query strings. Collect every string field. */
export async function readFields(req: Request): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URL(req.url).searchParams) out[k] = v;
  if (req.method === "GET" || req.method === "HEAD") return out;
  const type = req.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const body = (await req.json()) as Record<string, unknown>;
      for (const [k, v] of Object.entries(body ?? {})) if (v !== null && v !== undefined) out[k] = String(v);
    } else {
      const form = await req.formData();
      for (const [k, v] of form) if (typeof v === "string") out[k] = v;
    }
  } catch {
    // empty or unreadable body: query string only
  }
  return out;
}

/** 303 so the browser follows with GET after a gateway's form post. */
export const seeOther = (url: string) => new Response(null, { status: 303, headers: { location: url, "cache-control": "no-store" } });

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A tiny page that auto-submits a form (used to hand the guest to a gateway step). */
export function autoPostPage(url: string, fields: Record<string, string>, message = "Connecting to the payment page…") {
  const inputs = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mezbaan</title></head>
<body style="font-family:system-ui;padding:40px;text-align:center"><p>${esc(message)}</p>
<form id="f" method="post" action="${esc(url)}">${inputs}<noscript><button>Continue</button></noscript></form>
<script>document.getElementById("f").submit()</script></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
