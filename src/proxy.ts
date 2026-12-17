const UPSTREAM = "https://api.app.shortcut.com";
const ALLOWED_METHODS = new Set(["GET", "POST", "PUT"]);

function json(status: number, message: string): Response {
	return Response.json({ message }, { status });
}

/**
 * Relays `/api/v3/*` to the Shortcut API. The API answers no CORS preflight, so the browser
 * cannot call it directly. The access key comes from the browser on every request and is
 * never stored here.
 */
export async function proxy(req: Request, upstreamFetch: typeof fetch = fetch): Promise<Response> {
	const url = new URL(req.url);
	if (!url.pathname.startsWith("/api/v3/")) return json(404, "Not found.");
	if (!ALLOWED_METHODS.has(req.method)) return json(405, "Method not allowed.");

	const token = req.headers.get("Shortcut-Token");
	if (!token) return json(401, "Missing Shortcut-Token header.");

	const headers = new Headers({ "Shortcut-Token": token });
	const init: RequestInit = { method: req.method, headers };
	if (req.method !== "GET") {
		headers.set("Content-Type", "application/json");
		init.body = await req.text();
	}

	let upstream: Response;
	try {
		upstream = await upstreamFetch(`${UPSTREAM}${url.pathname}${url.search}`, init);
	} catch {
		return json(502, "Could not reach the Shortcut API.");
	}

	return new Response(upstream.body, {
		status: upstream.status,
		headers: { "Content-Type": upstream.headers.get("Content-Type") ?? "application/json" },
	});
}
