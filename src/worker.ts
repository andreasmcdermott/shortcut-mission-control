import { proxy, refusal, tooManyRequests } from "./proxy.ts";

type RateLimiter = { limit: (options: { key: string }) => Promise<{ success: boolean }> };

/** The bindings declared under `ratelimits` in wrangler.jsonc. */
export type Env = { RELAY_PER_CALLER?: RateLimiter; RELAY_TOTAL?: RateLimiter };

const RATE_PERIOD_SECONDS = 60;

/**
 * The Cloudflare entry point. Static assets are served before this runs, so the Worker only
 * sees requests that matched no file: the API relay, and anything that should be a 404.
 * Requests the relay would refuse anyway are answered first and do not count against a limit.
 */
export async function handle(request: Request, env: Env, relay = proxy): Promise<Response> {
	const refused = refusal(request);
	if (refused) return refused;

	const caller = request.headers.get("CF-Connecting-IP") ?? "unknown";
	const verdicts = await Promise.all([
		env.RELAY_PER_CALLER?.limit({ key: caller }),
		env.RELAY_TOTAL?.limit({ key: "all" }),
	]);
	if (verdicts.some((verdict) => verdict && !verdict.success)) {
		return tooManyRequests(RATE_PERIOD_SECONDS);
	}
	return relay(request);
}

export default {
	fetch: (request: Request, env: Env): Promise<Response> => handle(request, env),
};
