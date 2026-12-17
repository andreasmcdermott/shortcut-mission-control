import { proxy } from "./proxy.ts";

/**
 * The Cloudflare entry point. Static assets are served before this runs, so the Worker only
 * sees requests that matched no file: the API relay, and anything that should be a 404.
 */
export default {
	fetch: (request: Request): Promise<Response> => proxy(request),
};
