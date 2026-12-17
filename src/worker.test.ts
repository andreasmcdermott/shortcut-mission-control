import { expect, test } from "bun:test";
import { type Env, handle } from "./worker.ts";

function limiter(allowed: number) {
	const keys: string[] = [];
	return {
		keys,
		limit: async ({ key }: { key: string }) => {
			keys.push(key);
			return { success: keys.length <= allowed };
		},
	};
}

const relayed = () => {
	const calls: Request[] = [];
	const relay = async (request: Request) => {
		calls.push(request);
		return Response.json({ ok: true });
	};
	return { calls, relay };
};

const request = (path: string, ip = "203.0.113.9") =>
	new Request(`https://mission-control.example.workers.dev${path}`, {
		headers: { "Shortcut-Token": "secret", "CF-Connecting-IP": ip },
	});

test("relays while under both limits, counting the caller by address", async () => {
	const env = { RELAY_PER_CALLER: limiter(5), RELAY_TOTAL: limiter(5) };
	const { calls, relay } = relayed();

	const res = await handle(request("/api/v3/member"), env, relay);

	expect(res.status).toBe(200);
	expect(calls).toHaveLength(1);
	expect(env.RELAY_PER_CALLER.keys).toEqual(["203.0.113.9"]);
	expect(env.RELAY_TOTAL.keys).toEqual(["all"]);
});

test("answers 429 once a caller is over its limit", async () => {
	const env = { RELAY_PER_CALLER: limiter(1), RELAY_TOTAL: limiter(100) };
	const { calls, relay } = relayed();

	await handle(request("/api/v3/member"), env, relay);
	const res = await handle(request("/api/v3/member"), env, relay);

	expect(res.status).toBe(429);
	expect(res.headers.get("Retry-After")).toBe("60");
	expect(calls).toHaveLength(1);
});

test("answers 429 once all callers together are over the ceiling", async () => {
	const env = { RELAY_PER_CALLER: limiter(100), RELAY_TOTAL: limiter(1) };
	const { calls, relay } = relayed();

	await handle(request("/api/v3/member", "203.0.113.1"), env, relay);
	const res = await handle(request("/api/v3/member", "203.0.113.2"), env, relay);

	expect(res.status).toBe(429);
	expect(calls).toHaveLength(1);
});

test("turns junk away without spending a limit on it", async () => {
	const env = { RELAY_PER_CALLER: limiter(5), RELAY_TOTAL: limiter(5) };
	const { calls, relay } = relayed();

	const res = await handle(request("/wp-login.php"), env, relay);

	expect(res.status).toBe(404);
	expect(env.RELAY_TOTAL.keys).toHaveLength(0);
	expect(calls).toHaveLength(0);
});

test("still relays where no limiter is bound", async () => {
	const { calls, relay } = relayed();
	const env: Env = {};

	const res = await handle(request("/api/v3/member"), env, relay);

	expect(res.status).toBe(200);
	expect(calls).toHaveLength(1);
});
