const UPSTREAM = "https://api.app.shortcut.com";
const PREFIX = "/api/v3";
const MAX_BODY_BYTES = 256 * 1024;
const MAX_URL_LENGTH = 2048;
const MAX_TOKEN_LENGTH = 128;
const UPSTREAM_TIMEOUT_MS = 20_000;

/** Every call the console makes. Anything else is refused, so the relay is no general proxy. */
const ROUTES: Record<string, RegExp[]> = {
	GET: [
		/^\/(member|members|workflows|groups|iterations|labels)$/,
		/^\/search\/(stories|epics)$/,
		/^\/(epics|iterations)\/\d+(\/stories)?$/,
		/^\/stories\/\d+$/,
	],
	POST: [/^\/stories$/, /^\/stories\/\d+\/comments$/],
	PUT: [/^\/stories\/\d+$/, /^\/stories\/\d+\/tasks\/\d+$/],
};

function json(status: number, message: string, headers: Record<string, string> = {}): Response {
	return Response.json(
		{ message },
		{ status, headers: { "Cache-Control": "no-store", ...headers } },
	);
}

export function tooManyRequests(retryAfterSeconds: number): Response {
	return json(429, "Too many requests.", { "Retry-After": String(retryAfterSeconds) });
}

/**
 * Decides from the request line and headers alone whether to refuse a request, so a caller can
 * turn junk away before spending anything on it. Returns null when the request may be relayed.
 */
export function refusal(req: Request): Response | null {
	const url = new URL(req.url);
	if (!url.pathname.startsWith(`${PREFIX}/`)) return json(404, "Not found.");
	const routes = ROUTES[req.method];
	if (!routes) return json(405, "Method not allowed.");
	const path = url.pathname.slice(PREFIX.length);
	if (!routes.some((route) => route.test(path))) return json(404, "Not found.");
	if (req.url.length > MAX_URL_LENGTH) return json(414, "Request URL too long.");

	const token = req.headers.get("Shortcut-Token");
	if (!token) return json(401, "Missing Shortcut-Token header.");
	if (token.length > MAX_TOKEN_LENGTH) return json(401, "Malformed Shortcut-Token header.");

	if (Number(req.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return tooLarge();
	return null;
}

const tooLarge = () => json(413, "Request body too large.");

/** Reads a request body, giving up as soon as it passes the size cap. Null means it was too big. */
async function readCapped(req: Request): Promise<string | null> {
	if (!req.body) return "";
	const reader = req.body.getReader();
	const decoder = new TextDecoder();
	let text = "";
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) return text + decoder.decode();
		size += value.byteLength;
		if (size > MAX_BODY_BYTES) {
			await reader.cancel();
			return null;
		}
		text += decoder.decode(value, { stream: true });
	}
}

/**
 * Relays the console's `/api/v3/*` calls to the Shortcut API. The API answers no CORS preflight,
 * so the browser cannot call it directly. The access key comes from the browser on every request
 * and is never stored here.
 */
export async function proxy(req: Request, upstreamFetch: typeof fetch = fetch): Promise<Response> {
	const refused = refusal(req);
	if (refused) return refused;

	const url = new URL(req.url);
	const headers = new Headers({ "Shortcut-Token": req.headers.get("Shortcut-Token") ?? "" });
	const init: RequestInit = {
		method: req.method,
		headers,
		signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
	};
	if (req.method !== "GET") {
		const body = await readCapped(req);
		if (body === null) return tooLarge();
		headers.set("Content-Type", "application/json");
		init.body = body;
	}

	let upstream: Response;
	try {
		upstream = await upstreamFetch(`${UPSTREAM}${url.pathname}${url.search}`, init);
	} catch {
		return json(502, "Could not reach the Shortcut API.");
	}

	return new Response(upstream.body, {
		status: upstream.status,
		headers: {
			"Content-Type": upstream.headers.get("Content-Type") ?? "application/json",
			"Cache-Control": "no-store",
		},
	});
}
