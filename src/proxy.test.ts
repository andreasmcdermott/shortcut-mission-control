import { expect, test } from "bun:test";
import { proxy } from "./proxy.ts";

type Call = { url: string; init: RequestInit };

function upstream(response: Response) {
	const calls: Call[] = [];
	const fetcher = (async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return response;
	}) as unknown as typeof fetch;
	return { calls, fetcher };
}

test("relays a GET with its query string and the caller's token", async () => {
	const { calls, fetcher } = upstream(Response.json({ id: "me" }));
	const res = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/search/stories?query=owner%3Amargo&page_size=25", {
			headers: { "Shortcut-Token": "secret" },
		}),
		fetcher,
	);

	expect(res.status).toBe(200);
	expect(await res.json()).toEqual({ id: "me" });
	expect(calls).toHaveLength(1);
	expect(calls[0]?.url).toBe(
		"https://api.app.shortcut.com/api/v3/search/stories?query=owner%3Amargo&page_size=25",
	);
	expect(new Headers(calls[0]?.init.headers).get("Shortcut-Token")).toBe("secret");
	expect(calls[0]?.init.body).toBeUndefined();
});

test("relays a PUT body as JSON", async () => {
	const { calls, fetcher } = upstream(Response.json({ id: 7 }));
	await proxy(
		new Request("http://127.0.0.1:1969/api/v3/stories/7", {
			method: "PUT",
			headers: { "Shortcut-Token": "secret", "Content-Type": "application/json" },
			body: JSON.stringify({ workflow_state_id: 103 }),
		}),
		fetcher,
	);

	expect(calls[0]?.init.method).toBe("PUT");
	expect(calls[0]?.init.body).toBe('{"workflow_state_id":103}');
	expect(new Headers(calls[0]?.init.headers).get("Content-Type")).toBe("application/json");
});

test("passes an upstream error status and body through", async () => {
	const { fetcher } = upstream(Response.json({ message: "Unauthorized" }, { status: 401 }));
	const res = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/member", { headers: { "Shortcut-Token": "bad" } }),
		fetcher,
	);

	expect(res.status).toBe(401);
	expect(await res.json()).toEqual({ message: "Unauthorized" });
});

test("refuses a request without a token, without calling upstream", async () => {
	const { calls, fetcher } = upstream(Response.json({}));
	const res = await proxy(new Request("http://127.0.0.1:1969/api/v3/member"), fetcher);

	expect(res.status).toBe(401);
	expect(calls).toHaveLength(0);
});

test("refuses methods the console never uses", async () => {
	const { calls, fetcher } = upstream(Response.json({}));
	const res = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/stories/7", {
			method: "DELETE",
			headers: { "Shortcut-Token": "secret" },
		}),
		fetcher,
	);

	expect(res.status).toBe(405);
	expect(calls).toHaveLength(0);
});

test("refuses paths outside the v3 API", async () => {
	const { calls, fetcher } = upstream(Response.json({}));
	const res = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/../../admin", {
			headers: { "Shortcut-Token": "secret" },
		}),
		fetcher,
	);

	expect(res.status).toBe(404);
	expect(calls).toHaveLength(0);
});

test("answers 502 when the Shortcut API cannot be reached", async () => {
	const failing = (async () => {
		throw new TypeError("fetch failed");
	}) as unknown as typeof fetch;
	const res = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/member", { headers: { "Shortcut-Token": "secret" } }),
		failing,
	);

	expect(res.status).toBe(502);
});

test("refuses API paths the console never calls", async () => {
	const { calls, fetcher } = upstream(Response.json({}));
	const refused = [
		["GET", "/api/v3/files"],
		["GET", "/api/v3/stories/7/history"],
		["GET", "/api/v3/epics"],
		["POST", "/api/v3/epics"],
		["PUT", "/api/v3/members/abc"],
		["POST", "/api/v3/stories/7"],
	] as const;

	for (const [method, path] of refused) {
		const res = await proxy(
			new Request(`http://127.0.0.1:1969${path}`, {
				method,
				headers: { "Shortcut-Token": "secret" },
				...(method === "GET" ? {} : { body: "{}" }),
			}),
			fetcher,
		);
		expect([method, path, res.status]).toEqual([method, path, 404]);
	}
	expect(calls).toHaveLength(0);
});

test("relays every call the console makes", async () => {
	const { calls, fetcher } = upstream(Response.json({}));
	const allowed = [
		["GET", "/api/v3/member"],
		["GET", "/api/v3/members"],
		["GET", "/api/v3/workflows"],
		["GET", "/api/v3/groups"],
		["GET", "/api/v3/iterations"],
		["GET", "/api/v3/labels?slim=true"],
		["GET", "/api/v3/search/stories?query=x&next=abc"],
		["GET", "/api/v3/search/epics?query=x"],
		["GET", "/api/v3/epics/12"],
		["GET", "/api/v3/epics/12/stories"],
		["GET", "/api/v3/iterations/21"],
		["GET", "/api/v3/iterations/21/stories"],
		["GET", "/api/v3/stories/7"],
		["PUT", "/api/v3/stories/7"],
		["PUT", "/api/v3/stories/7/tasks/3"],
		["POST", "/api/v3/stories"],
		["POST", "/api/v3/stories/7/comments"],
	] as const;

	for (const [method, path] of allowed) {
		const res = await proxy(
			new Request(`http://127.0.0.1:1969${path}`, {
				method,
				headers: { "Shortcut-Token": "secret" },
				...(method === "GET" ? {} : { body: "{}" }),
			}),
			fetcher,
		);
		expect([method, path, res.status]).toEqual([method, path, 200]);
	}
	expect(calls).toHaveLength(allowed.length);
});

test("refuses an oversized body or token without calling upstream", async () => {
	const { calls, fetcher } = upstream(Response.json({}));

	const bigBody = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/stories/7", {
			method: "PUT",
			headers: { "Shortcut-Token": "secret" },
			body: "x".repeat(300 * 1024),
		}),
		fetcher,
	);
	const bigToken = await proxy(
		new Request("http://127.0.0.1:1969/api/v3/member", {
			headers: { "Shortcut-Token": "t".repeat(500) },
		}),
		fetcher,
	);

	expect(bigBody.status).toBe(413);
	expect(bigToken.status).toBe(401);
	expect(calls).toHaveLength(0);
});
