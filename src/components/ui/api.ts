"use client";

/** Small fetch wrapper: JSON in/out, throws with the server's friendly error message. */
export async function api<T = unknown>(url: string, opts: { method?: string; body?: unknown; token?: string; location?: string | null } = {}): Promise<T> {
  const res = await fetch(url, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers: {
      "content-type": "application/json",
      ...(opts.token ? { "x-table-token": opts.token } : {}),
      ...(opts.location ? { "x-guest-location": opts.location } : {}),
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}
