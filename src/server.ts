import index from "./index.html";
import { proxy } from "./proxy.ts";

const server = Bun.serve({
	hostname: "127.0.0.1",
	port: Number(process.env.PORT ?? 1969),
	development: process.env.NODE_ENV !== "production",
	routes: {
		"/": index,
		"/api/v3/*": (req) => proxy(req),
	},
});

console.log(`Mission console on the pad at ${server.url}`);
