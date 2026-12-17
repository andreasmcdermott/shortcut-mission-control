import type {
	Comment,
	Epic,
	Group,
	Iteration,
	Label,
	Me,
	Member,
	NewStory,
	SearchPage,
	Story,
	StoryPatch,
	StorySlim,
	Task,
	Workflow,
} from "./types.ts";

export class ApiError extends Error {
	readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.name = "ApiError";
		this.status = status;
	}
}

/** The status an `ApiError` carries when the request never reached a server. */
export const NO_CARRIER = 0;

export type Method = "GET" | "POST" | "PUT";

/** Sends one Shortcut REST call. `path` is relative to `/api/v3`. */
export type Transport = (method: Method, path: string, body?: unknown) => Promise<unknown>;

export function httpTransport(token: string): Transport {
	return async (method, path, body) => {
		const init: RequestInit = { method, headers: { "Shortcut-Token": token } };
		if (body !== undefined) {
			init.headers = { "Shortcut-Token": token, "Content-Type": "application/json" };
			init.body = JSON.stringify(body);
		}
		const res = await fetch(`/api/v3${path}`, init).catch(() => {
			throw new ApiError(NO_CARRIER, "The console relay did not answer.");
		});
		if (!res.ok) {
			const detail = (await res.json().catch(() => null)) as { message?: string } | null;
			throw new ApiError(res.status, detail?.message ?? res.statusText);
		}
		return res.json();
	};
}

const SEARCH_PAGE_SIZE = "25";

export function createClient(transport: Transport) {
	const get = <T>(path: string) => transport("GET", path) as Promise<T>;
	const search = <T>(entity: "stories" | "epics", query: string) =>
		get<SearchPage<T>>(
			`/search/${entity}?${new URLSearchParams({ query, page_size: SEARCH_PAGE_SIZE, detail: "slim" })}`,
		);

	return {
		me: () => get<Me>("/member"),
		members: () => get<Member[]>("/members"),
		workflows: () => get<Workflow[]>("/workflows"),
		groups: () => get<Group[]>("/groups"),
		iterations: () => get<Iteration[]>("/iterations"),
		labels: () => get<(Label & { archived: boolean })[]>("/labels?slim=true"),
		searchStories: (query: string) => search<StorySlim>("stories", query),
		searchEpics: (query: string) => search<Epic>("epics", query),
		/** Follows the `next` link of a search page, which the API returns as a full `/api/v3/...` path. */
		nextPage: <T>(next: string) => get<SearchPage<T>>(next.replace(/^\/api\/v3/, "")),
		epic: (id: number) => get<Epic>(`/epics/${id}`),
		iteration: (id: number) => get<Iteration>(`/iterations/${id}`),
		iterationStories: (id: number) => get<StorySlim[]>(`/iterations/${id}/stories`),
		epicStories: (id: number) => get<StorySlim[]>(`/epics/${id}/stories`),
		story: (id: number) => get<Story>(`/stories/${id}`),
		updateStory: (id: number, patch: StoryPatch) =>
			transport("PUT", `/stories/${id}`, patch) as Promise<Story>,
		createStory: (story: NewStory) => transport("POST", "/stories", story) as Promise<Story>,
		addComment: (storyId: number, text: string) =>
			transport("POST", `/stories/${storyId}/comments`, { text }) as Promise<Comment>,
		setTaskComplete: (storyId: number, taskId: number, complete: boolean) =>
			transport("PUT", `/stories/${storyId}/tasks/${taskId}`, { complete }) as Promise<Task>,
	};
}

export type Client = ReturnType<typeof createClient>;
