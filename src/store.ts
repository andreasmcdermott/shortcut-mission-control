import { ApiError, type Client, createClient, NO_CARRIER, type Transport } from "./api/client.ts";
import type {
	Epic,
	Group,
	Iteration,
	Me,
	Member,
	Story,
	StoryLink,
	StoryPatch,
	StorySlim,
	StoryType,
	Workflow,
	WorkflowState,
} from "./api/types.ts";
import { arrange } from "./format.ts";

export type Fx = "xmit" | "ack" | "recv" | "alarm" | "deny";

export type KeyStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export type Source =
	| { type: "mywork" }
	| { type: "search"; query: string }
	| { type: "iteration"; id: number; name: string }
	| { type: "epic"; id: number; name: string };

export function sourceKey(source: Source): string {
	switch (source.type) {
		case "mywork":
			return "mywork";
		case "search":
			return `search:${source.query}`;
		case "iteration":
		case "epic":
			return `${source.type}:${source.id}`;
	}
}

export type Screen =
	| { kind: "stories"; source: Source; cursor: number }
	| { kind: "epics"; cursor: number }
	| { kind: "iterations"; cursor: number }
	| { kind: "story"; id: number }
	| { kind: "search"; query: string }
	| { kind: "comment"; storyId: number; text: string }
	| { kind: "new"; name: string; storyType: StoryType; groupId: string | null }
	| { kind: "edit"; storyId: number; field: EditableField; text: string }
	| { kind: "labels"; storyId: number; text: string };

export type EditableField = "name" | "description";

export type Channel = "mywork" | "iterations" | "epics" | "search";

export type Loadable<T> = { status: "loading" | "ready" | "error"; items: T[]; more: boolean };

export type Alarm = { code: string; message: string };

export type BootStep = { label: string; done: boolean };

export type ConsoleState = {
	phase: "boot" | "connecting" | "ready";
	sim: boolean;
	bootSteps: BootStep[];
	me: Me | null;
	members: Record<string, Member>;
	workflows: Workflow[];
	groups: Group[];
	stack: Screen[];
	lists: Record<string, Loadable<StorySlim>>;
	epics: Loadable<Epic> | null;
	iterations: Loadable<Iteration> | null;
	stories: Record<number, Story>;
	epicNames: Record<number, string>;
	iterationNames: Record<number, string>;
	/** The workspace's label names, loaded the first time the label screen opens. */
	labels: string[] | null;
	pending: number;
	alarm: Alarm | null;
	keypad: string;
};

const INITIAL: ConsoleState = {
	phase: "boot",
	sim: false,
	bootSteps: [],
	me: null,
	members: {},
	workflows: [],
	groups: [],
	stack: [],
	lists: {},
	epics: null,
	iterations: null,
	stories: {},
	epicNames: {},
	iterationNames: {},
	labels: null,
	pending: 0,
	alarm: null,
	keypad: "",
};

const TOKEN_KEY = "mission-console.access-key";
const MAX_SEARCH_PAGES = 4;
const MAX_ITERATIONS = 40;
const MAX_EPIC_TEAMS = 4;
const KEYPAD_DIGITS = 7;
const MAX_LINKED_STORIES = 10;
const MAX_LABEL_SUGGESTIONS = 6;

function faultOf(error: ApiError): Alarm {
	if (error.status === NO_CARRIER) return { code: "NO CARRIER", message: "RELAY DID NOT ANSWER" };
	const known: Record<number, string> = {
		401: "ACCESS KEY REJECTED",
		403: "OPERATOR NOT CLEARED FOR THIS ACTION",
		404: "NOT ON FILE",
		429: "RATE LIMIT EXCEEDED, STAND BY",
	};
	return {
		code: `FAULT ${error.status}`,
		message: known[error.status] ?? error.message.toUpperCase(),
	};
}

export function workflowOf(state: ConsoleState, story: StorySlim): Workflow | null {
	return state.workflows.find((w) => w.id === story.workflow_id) ?? null;
}

/** The story the panel controls act on: the open story, or the row under the cursor. */
export function activeStory(state: ConsoleState): StorySlim | null {
	const top = state.stack.at(-1);
	if (!top) return null;
	if (top.kind === "story") return peekStory(state, top.id);
	if (top.kind === "comment" || top.kind === "edit" || top.kind === "labels") {
		return peekStory(state, top.storyId);
	}
	if (top.kind === "stories") return state.lists[sourceKey(top.source)]?.items[top.cursor] ?? null;
	return null;
}

/** Best available copy of a story: the full record if fetched, else a row from any list. */
export function peekStory(state: ConsoleState, id: number): StorySlim | null {
	const full = state.stories[id];
	if (full) return full;
	for (const list of Object.values(state.lists)) {
		const row = list.items.find((s) => s.id === id);
		if (row) return row;
	}
	return null;
}

/** The epic or iteration under the cursor of a list screen, as a story source. */
function highlightedSource(state: ConsoleState, screen: Screen): Source | null {
	if (screen.kind === "epics") {
		const epic = state.epics?.items[screen.cursor];
		return epic ? { type: "epic", id: epic.id, name: epic.name } : null;
	}
	if (screen.kind === "iterations") {
		const iteration = state.iterations?.items[screen.cursor];
		return iteration ? { type: "iteration", id: iteration.id, name: iteration.name } : null;
	}
	return null;
}

export type LinkedStory = { relation: string; id: number; story: StorySlim | null };

const otherEnd = (story: StorySlim, link: StoryLink) =>
	link.subject_id === story.id ? link.object_id : link.subject_id;

/** A story's links, each read from this story's side: "BLOCKED BY", "BLOCKS", and so on. */
export function linkedStories(state: ConsoleState, story: StorySlim): LinkedStory[] {
	return story.story_links.map((link) => {
		const isSubject = link.subject_id === story.id;
		let relation = "RELATES TO";
		if (link.verb === "blocks") relation = isSubject ? "BLOCKS" : "BLOCKED BY";
		else if (link.verb === "duplicates") relation = isSubject ? "DUPLICATES" : "DUPLICATED BY";
		const id = otherEnd(story, link);
		return { relation, id, story: peekStory(state, id) };
	});
}

/** Workspace labels matching what has been typed, names that start with it first. */
export function labelSuggestions(state: ConsoleState, text: string): string[] {
	const needle = text.trim().toLowerCase();
	if (!needle) return [];
	const matches = (state.labels ?? []).filter((name) => name.toLowerCase().includes(needle));
	const startsWith = (name: string) => (name.toLowerCase().startsWith(needle) ? 0 : 1);
	return matches.toSorted((a, b) => startsWith(a) - startsWith(b)).slice(0, MAX_LABEL_SUGGESTIONS);
}

export type ScopeSubject =
	| { kind: "iteration"; iteration: Iteration; stories: StorySlim[] | null }
	| { kind: "epic"; name: string; stories: StorySlim[] | null };

/**
 * What the burndown scope should plot: the epic or iteration being browsed or highlighted.
 * `stories` is null while they are still loading.
 */
export function scopeSubject(state: ConsoleState): ScopeSubject | null {
	const screen = state.stack.findLast(
		(s) => s.kind === "stories" || s.kind === "epics" || s.kind === "iterations",
	);
	if (!screen) return null;
	const source = screen.kind === "stories" ? screen.source : highlightedSource(state, screen);
	if (!source || source.type === "mywork" || source.type === "search") return null;

	const list = state.lists[sourceKey(source)];
	const stories = list && (list.status === "ready" || list.items.length > 0) ? list.items : null;
	if (source.type === "epic") return { kind: "epic", name: source.name, stories };
	const iteration = state.iterations?.items.find((it) => it.id === source.id);
	return iteration ? { kind: "iteration", iteration, stories } : null;
}

export function rootChannel(state: ConsoleState): Channel | null {
	const root = state.stack[0];
	if (!root) return null;
	if (root.kind === "iterations" || root.kind === "epics" || root.kind === "search")
		return root.kind;
	if (root.kind === "stories") return root.source.type === "search" ? "search" : "mywork";
	return null;
}

/** The Shortcut web URL for whatever is selected, for the EXT VIEW button. The simulation has none. */
export function externalUrl(state: ConsoleState): string | null {
	if (state.sim) return null;
	const top = state.stack.at(-1);
	if (top?.kind === "epics") return state.epics?.items[top.cursor]?.app_url ?? null;
	if (top?.kind === "iterations") return state.iterations?.items[top.cursor]?.app_url ?? null;
	return activeStory(state)?.app_url ?? null;
}

export class ConsoleStore {
	private state: ConsoleState = INITIAL;
	private client: Client | null = null;
	private states = new Map<number, WorkflowState>();
	/** Counts writes, so a background refresh that started before one can discard its stale answer. */
	private writes = 0;
	private readonly listeners = new Set<() => void>();
	private readonly deps: {
		http: (token: string) => Transport;
		sim: () => Transport;
		storage: KeyStorage;
		fx: (fx: Fx) => void;
	};

	constructor(deps: ConsoleStore["deps"]) {
		this.deps = deps;
	}

	getState = (): ConsoleState => this.state;

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	private set(patch: Partial<ConsoleState>): void {
		this.state = { ...this.state, ...patch };
		for (const listener of this.listeners) listener();
	}

	private get top(): Screen | undefined {
		return this.state.stack.at(-1);
	}

	private replaceTop(screen: Screen): void {
		this.set({ stack: [...this.state.stack.slice(0, -1), screen] });
	}

	private push(screen: Screen): void {
		this.set({ stack: [...this.state.stack, screen] });
	}

	/**
	 * Runs an API task, tracking it for the XMIT lamp and raising the alarm if it fails.
	 * A quiet task fails silently, for lookups the screen can do without.
	 */
	private async run<T>(
		task: (client: Client) => Promise<T>,
		options: { quiet?: boolean } = {},
	): Promise<T | undefined> {
		const client = this.client;
		if (!client) return undefined;
		this.set({ pending: this.state.pending + 1 });
		try {
			return await task(client);
		} catch (error) {
			if (!(error instanceof ApiError)) throw error;
			if (!options.quiet) {
				this.set({ alarm: faultOf(error) });
				this.deps.fx("alarm");
			}
			return undefined;
		} finally {
			this.set({ pending: this.state.pending - 1 });
		}
	}

	// ── Session ────────────────────────────────────────────────────────────

	/** Reconnects with the access key left in the console from a previous session. */
	async resume(): Promise<void> {
		const token = this.deps.storage.getItem(TOKEN_KEY);
		if (!token) return;
		const error = await this.connect(this.deps.http(token), false);
		if (error === 401) this.deps.storage.removeItem(TOKEN_KEY);
	}

	async insertKey(token: string): Promise<void> {
		const key = token.trim();
		if (!key) {
			this.deps.fx("deny");
			return;
		}
		const error = await this.connect(this.deps.http(key), false);
		if (error === null) this.deps.storage.setItem(TOKEN_KEY, key);
	}

	async startSimulation(): Promise<void> {
		await this.connect(this.deps.sim(), true);
	}

	eject(): void {
		this.deps.storage.removeItem(TOKEN_KEY);
		this.client = null;
		this.states = new Map();
		this.set({ ...INITIAL, pending: this.state.pending });
	}

	/** Returns null on success, else the HTTP status that stopped the boot. */
	private async connect(transport: Transport, sim: boolean): Promise<number | null> {
		this.client = createClient(transport);
		this.set({ ...INITIAL, phase: "connecting", sim, pending: this.state.pending });

		let failure: number | null = null;
		const step = async <T>(label: string, task: (client: Client) => Promise<T>) => {
			this.set({ bootSteps: [...this.state.bootSteps, { label, done: false }] });
			const client = this.client;
			if (!client) throw new ApiError(NO_CARRIER, "Console was reset during boot.");
			const result = await task(client);
			this.set({
				bootSteps: this.state.bootSteps.map((s) => (s.label === label ? { ...s, done: true } : s)),
			});
			return result;
		};

		const boot = await this.run(async () => {
			try {
				const me = await step("OPERATOR IDENT", (c) => c.me());
				const members = await step("CREW ROSTER", (c) => c.members());
				const workflows = await step("WORKFLOW TABLES", (c) => c.workflows());
				const groups = await step("TEAM REGISTRY", (c) => c.groups());
				return { me, members, workflows, groups };
			} catch (error) {
				if (error instanceof ApiError) failure = error.status;
				throw error;
			}
		});

		if (!boot) {
			this.client = null;
			this.set({ phase: "boot", bootSteps: [] });
			return failure ?? NO_CARRIER;
		}

		this.states = new Map(boot.workflows.flatMap((w) => w.states).map((s) => [s.id, s]));
		this.set({
			phase: "ready",
			me: boot.me,
			members: Object.fromEntries(boot.members.map((m) => [m.id, m])),
			workflows: boot.workflows,
			groups: boot.groups,
		});
		this.deps.fx("recv");
		this.channel("mywork");
		return null;
	}

	// ── Navigation ─────────────────────────────────────────────────────────

	channel(channel: Channel): void {
		if (this.state.phase !== "ready") {
			this.deps.fx("deny");
			return;
		}
		switch (channel) {
			case "mywork": {
				const source: Source = { type: "mywork" };
				this.set({ stack: [{ kind: "stories", source, cursor: 0 }] });
				void this.loadList(source);
				return;
			}
			case "iterations":
				this.set({ stack: [{ kind: "iterations", cursor: 0 }] });
				if (!this.state.iterations) void this.loadIterations();
				return;
			case "epics":
				this.set({ stack: [{ kind: "epics", cursor: 0 }] });
				if (!this.state.epics) void this.loadEpics();
				return;
			case "search":
				this.set({ stack: [{ kind: "search", query: "" }] });
				return;
		}
	}

	back(): void {
		if (this.state.stack.length > 1) this.set({ stack: this.state.stack.slice(0, -1) });
		else this.deps.fx("deny");
	}

	/** Moves the list cursor. Returns false when the current screen has no cursor. */
	move(delta: number): boolean {
		const top = this.top;
		if (!top || !("cursor" in top)) return false;
		const count =
			top.kind === "stories"
				? (this.state.lists[sourceKey(top.source)]?.items.length ?? 0)
				: top.kind === "epics"
					? (this.state.epics?.items.length ?? 0)
					: (this.state.iterations?.items.length ?? 0);
		const cursor = Math.max(0, Math.min(count - 1, top.cursor + delta));
		if (cursor !== top.cursor) this.replaceTop({ ...top, cursor });
		return true;
	}

	select(cursor: number): void {
		const top = this.top;
		if (top && "cursor" in top) this.replaceTop({ ...top, cursor });
	}

	open(): void {
		const top = this.top;
		if (top?.kind === "stories") {
			const story = this.state.lists[sourceKey(top.source)]?.items[top.cursor];
			if (story) return void this.openStory(story.id);
		} else if (top) {
			const source = highlightedSource(this.state, top);
			if (source) {
				this.push({ kind: "stories", source, cursor: 0 });
				return void this.loadList(source);
			}
		}
		this.deps.fx("deny");
	}

	async openStory(id: number): Promise<void> {
		if (this.state.phase !== "ready") {
			this.deps.fx("deny");
			return;
		}
		this.push({ kind: "story", id });
		const story = await this.fetchStory(id);
		if (!story && !peekStory(this.state, id)) {
			const top = this.top;
			if (top?.kind === "story" && top.id === id) this.back();
		}
	}

	/** Fetches a full story, then the names and linked stories its screen shows. */
	private async fetchStory(
		id: number,
		options: { quiet?: boolean } = {},
	): Promise<Story | undefined> {
		const writes = this.writes;
		const story = await this.run((c) => c.story(id), options);
		if (!story || (options.quiet && writes !== this.writes)) return undefined;
		this.absorb(story);
		void this.nameParents(story);
		void this.loadLinked(story);
		return story;
	}

	private async loadLinked(story: StorySlim): Promise<void> {
		const unknown = [...new Set(story.story_links.map((link) => otherEnd(story, link)))]
			.filter((id) => !peekStory(this.state, id))
			.slice(0, MAX_LINKED_STORIES);
		await Promise.all(
			unknown.map(async (id) => {
				const linked = await this.run((c) => c.story(id), { quiet: true });
				if (linked) this.absorb(linked);
			}),
		);
	}

	/** Fetches the epic and iteration names a story screen shows, if not already known. */
	private async nameParents(story: StorySlim): Promise<void> {
		const { epic_id, iteration_id } = story;
		if (epic_id !== null && !(epic_id in this.state.epicNames)) {
			const epic = await this.run((c) => c.epic(epic_id), { quiet: true });
			if (epic) this.set({ epicNames: { ...this.state.epicNames, [epic.id]: epic.name } });
		}
		if (iteration_id !== null && !(iteration_id in this.state.iterationNames)) {
			const iteration = await this.run((c) => c.iteration(iteration_id), { quiet: true });
			if (iteration) {
				this.set({
					iterationNames: { ...this.state.iterationNames, [iteration.id]: iteration.name },
				});
			}
		}
	}

	refresh(): void {
		const top = this.top;
		if (top?.kind === "stories") void this.loadList(top.source, { force: true });
		else if (top?.kind === "epics") void this.loadEpics();
		else if (top?.kind === "iterations") void this.loadIterations();
		else if (top?.kind === "story") void this.fetchStory(top.id);
		else this.deps.fx("deny");
	}

	/**
	 * Quietly reloads what the current screen shows, for the background refresh timer. The
	 * iteration list is left out: a workspace's full list is large and rarely changes.
	 */
	poll(): void {
		if (this.state.phase !== "ready" || this.state.pending > 0 || this.state.alarm) return;
		const top = this.top;
		if (top?.kind === "stories") void this.loadList(top.source, { force: true, quiet: true });
		else if (top?.kind === "epics") void this.loadEpics({ quiet: true });
		else if (top?.kind === "story") void this.fetchStory(top.id, { quiet: true });
	}

	/** Loads the stories of the highlighted epic or iteration ahead of opening it, for the scope. */
	prefetch(): void {
		const top = this.top;
		const source = top && highlightedSource(this.state, top);
		if (source && !this.state.lists[sourceKey(source)]) {
			void this.loadList(source, { quiet: true });
		}
	}

	keypad(key: string): void {
		if (key === "CLR") {
			this.set({ keypad: "" });
		} else if (key === "ENTR") {
			const entry = this.state.keypad;
			if (!entry) return this.open();
			this.set({ keypad: "" });
			void this.openStory(Number(entry));
		} else if (/^\d$/.test(key) && this.state.keypad.length < KEYPAD_DIGITS) {
			this.set({ keypad: this.state.keypad + key });
		}
	}

	acknowledge(): void {
		this.set({ alarm: null });
	}

	// ── Loading ────────────────────────────────────────────────────────────

	myGroups(): Group[] {
		const me = this.state.me;
		return me ? this.state.groups.filter((g) => !g.archived && g.member_ids.includes(me.id)) : [];
	}

	private setList(key: string, list: Loadable<StorySlim>): void {
		this.set({ lists: { ...this.state.lists, [key]: list } });
	}

	/** A quiet load shows no loading state, raises no alarm, and keeps the old rows if it fails. */
	private async loadList(
		source: Source,
		options: { force?: boolean; quiet?: boolean } = {},
	): Promise<void> {
		const { force = false, quiet = false } = options;
		const key = sourceKey(source);
		const cached = this.state.lists[key];
		if (cached && !force && cached.status !== "error") return;
		if (!quiet) {
			this.setList(key, { status: "loading", items: cached?.items ?? [], more: false });
		}

		const writes = this.writes;
		const load = async (client: Client) => {
			switch (source.type) {
				case "mywork":
					return this.searchAll(
						client,
						`owner:${this.state.me?.mention_name ?? ""} !is:done !is:archived`,
					);
				case "search":
					return this.searchAll(client, source.query);
				case "iteration":
					return { items: await client.iterationStories(source.id), more: false };
				case "epic":
					return { items: await client.epicStories(source.id), more: false };
			}
		};
		const loaded = await this.run(load, { quiet });

		if (quiet && (!loaded || writes !== this.writes)) return;
		if (!loaded) {
			this.setList(key, { status: "error", items: [], more: false });
			return;
		}
		const cursorIds = this.cursorIds();
		this.setList(key, {
			status: "ready",
			items: arrange(
				loaded.items.filter((s) => !s.archived),
				this.states,
			),
			more: loaded.more,
		});
		this.restoreCursors(cursorIds);
		if (!quiet) this.deps.fx("recv");
	}

	private async searchAll(
		client: Client,
		query: string,
	): Promise<{ items: StorySlim[]; more: boolean }> {
		let page = await client.searchStories(query);
		const items = [...page.data];
		for (let n = 1; n < MAX_SEARCH_PAGES && page.next; n++) {
			page = await client.nextPage<StorySlim>(page.next);
			items.push(...page.data);
		}
		return { items, more: page.next !== null };
	}

	private async loadEpics(options: { quiet?: boolean } = {}): Promise<void> {
		const { quiet = false } = options;
		if (!quiet) {
			this.set({
				epics: { status: "loading", items: this.state.epics?.items ?? [], more: false },
			});
		}
		const teams = this.myGroups().slice(0, MAX_EPIC_TEAMS);
		const queries =
			teams.length > 0
				? teams.map((g) => `is:started !is:archived team:${g.mention_name}`)
				: [`is:started !is:archived owner:${this.state.me?.mention_name ?? ""}`];
		const pages = await this.run((c) => Promise.all(queries.map((q) => c.searchEpics(q))), {
			quiet,
		});
		if (quiet && !pages) return;
		if (!pages) {
			this.set({ epics: { status: "error", items: [], more: false } });
			return;
		}
		const unique = new Map(pages.flatMap((p) => p.data).map((e) => [e.id, e]));
		this.set({
			epicNames: {
				...this.state.epicNames,
				...Object.fromEntries([...unique.values()].map((e) => [e.id, e.name])),
			},
			epics: {
				status: "ready",
				items: [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)),
				more: pages.some((p) => p.next !== null),
			},
		});
		this.clampCursor();
		if (!quiet) this.deps.fx("recv");
	}

	private async loadIterations(): Promise<void> {
		this.set({
			iterations: { status: "loading", items: this.state.iterations?.items ?? [], more: false },
		});
		const all = await this.run((c) => c.iterations());
		if (!all) {
			this.set({ iterations: { status: "error", items: [], more: false } });
			return;
		}
		const rank = { started: 0, unstarted: 1, done: 2 } as const;
		const sorted = all.toSorted(
			(a, b) =>
				rank[a.status] - rank[b.status] ||
				(a.status === "unstarted"
					? a.start_date.localeCompare(b.start_date)
					: b.end_date.localeCompare(a.end_date)),
		);
		this.set({
			iterationNames: {
				...this.state.iterationNames,
				...Object.fromEntries(all.map((it) => [it.id, it.name])),
			},
			iterations: {
				status: "ready",
				items: sorted.slice(0, MAX_ITERATIONS),
				more: sorted.length > MAX_ITERATIONS,
			},
		});
		this.clampCursor();
		this.deps.fx("recv");
	}

	private clampCursor(): void {
		this.move(0);
	}

	/** The story id under the cursor of every story list on the stack, by stack depth. */
	private cursorIds(): (number | undefined)[] {
		return this.state.stack.map((screen) =>
			screen.kind === "stories"
				? this.state.lists[sourceKey(screen.source)]?.items[screen.cursor]?.id
				: undefined,
		);
	}

	/** Keeps each cursor on the same story after its list was reordered. */
	private restoreCursors(ids: (number | undefined)[]): void {
		this.set({
			stack: this.state.stack.map((screen, depth) => {
				if (screen.kind !== "stories") return screen;
				const items = this.state.lists[sourceKey(screen.source)]?.items ?? [];
				const found = items.findIndex((s) => s.id === ids[depth]);
				const cursor = found >= 0 ? found : Math.max(0, Math.min(items.length - 1, screen.cursor));
				return cursor === screen.cursor ? screen : { ...screen, cursor };
			}),
		});
	}

	/** Stores a fresh full story and updates every list row that shows it. */
	private absorb(story: Story): void {
		const cursorIds = this.cursorIds();
		const lists = Object.fromEntries(
			Object.entries(this.state.lists).map(([key, list]) => [
				key,
				list.items.some((s) => s.id === story.id)
					? {
							...list,
							items: arrange(
								list.items.map((s) => (s.id === story.id ? story : s)),
								this.states,
							),
						}
					: list,
			]),
		);
		this.set({ lists, stories: { ...this.state.stories, [story.id]: story } });
		this.restoreCursors(cursorIds);
	}

	// ── Story controls ─────────────────────────────────────────────────────

	private async mutate(patch: (story: StorySlim) => StoryPatch | null): Promise<void> {
		const story = activeStory(this.state);
		const change = story && patch(story);
		if (!story || !change) {
			this.deps.fx("deny");
			return;
		}
		this.writes++;
		this.deps.fx("xmit");
		const updated = await this.run((c) => c.updateStory(story.id, change));
		if (updated) {
			this.absorb(updated);
			this.deps.fx("ack");
		}
	}

	setWorkflowState(stateId: number): Promise<void> {
		return this.mutate((story) =>
			story.workflow_state_id === stateId ? null : { workflow_state_id: stateId },
		);
	}

	stepWorkflowState(delta: 1 | -1): Promise<void> {
		return this.mutate((story) => {
			const states = (workflowOf(this.state, story)?.states ?? []).toSorted(
				(a, b) => a.position - b.position,
			);
			const next = states[states.findIndex((s) => s.id === story.workflow_state_id) + delta];
			return next ? { workflow_state_id: next.id } : null;
		});
	}

	toggleOwnership(): Promise<void> {
		return this.mutate((story) => {
			const me = this.state.me;
			if (!me) return null;
			return {
				owner_ids: story.owner_ids.includes(me.id)
					? story.owner_ids.filter((id) => id !== me.id)
					: [...story.owner_ids, me.id],
			};
		});
	}

	setEstimate(estimate: number | null): Promise<void> {
		return this.mutate((story) => (story.estimate === estimate ? null : { estimate }));
	}

	async toggleTask(taskId: number): Promise<void> {
		const top = this.top;
		const story = top?.kind === "story" ? this.state.stories[top.id] : undefined;
		const task = story?.tasks.find((t) => t.id === taskId);
		if (!story || !task) {
			this.deps.fx("deny");
			return;
		}
		this.writes++;
		this.deps.fx("xmit");
		const updated = await this.run((c) => c.setTaskComplete(story.id, taskId, !task.complete));
		const current = this.state.stories[story.id];
		if (!updated || !current) return;
		this.set({
			stories: {
				...this.state.stories,
				[story.id]: {
					...current,
					tasks: current.tasks.map((t) => (t.id === taskId ? updated : t)),
				},
			},
		});
		this.deps.fx("ack");
	}

	// ── Composition ────────────────────────────────────────────────────────

	composeComment(): void {
		const story = activeStory(this.state);
		if (!story || this.top?.kind === "comment") {
			this.deps.fx("deny");
			return;
		}
		this.push({ kind: "comment", storyId: story.id, text: "" });
	}

	/** Opens a prompt holding the story's current title or description. */
	async composeEdit(field: EditableField): Promise<void> {
		const story = activeStory(this.state);
		if (!story || this.top?.kind === "edit") {
			this.deps.fx("deny");
			return;
		}
		let text = story.name;
		if (field === "description") {
			const depth = this.state.stack.length;
			const full = this.state.stories[story.id] ?? (await this.fetchStory(story.id));
			const moved = this.state.stack.length !== depth || activeStory(this.state)?.id !== story.id;
			if (!full || moved) return;
			text = full.description;
		}
		this.push({ kind: "edit", storyId: story.id, field, text });
	}

	composeLabels(): void {
		const story = activeStory(this.state);
		if (!story || this.top?.kind === "labels") {
			this.deps.fx("deny");
			return;
		}
		this.push({ kind: "labels", storyId: story.id, text: "" });
		if (this.state.labels) return;
		void this.run((c) => c.labels(), { quiet: true }).then((all) => {
			if (!all) return;
			const names = all.filter((label) => !label.archived).map((label) => label.name);
			this.set({ labels: names.sort((a, b) => a.localeCompare(b)) });
		});
	}

	/** Fills the label prompt with the first suggestion. */
	completeLabel(): void {
		const top = this.top;
		const first = top?.kind === "labels" ? labelSuggestions(this.state, top.text)[0] : undefined;
		if (top?.kind === "labels" && first) this.replaceTop({ ...top, text: first });
		else this.deps.fx("deny");
	}

	composeStory(): void {
		if (this.state.phase !== "ready" || this.top?.kind === "new") {
			this.deps.fx("deny");
			return;
		}
		this.push({
			kind: "new",
			name: "",
			storyType: "feature",
			groupId: this.myGroups()[0]?.id ?? null,
		});
	}

	/** Updates the draft on an input screen. Ignored when the screen has no such field. */
	edit(draft: { query?: string; text?: string; name?: string; storyType?: StoryType }): void {
		const top = this.top;
		if (top?.kind === "search" && draft.query !== undefined) {
			this.replaceTop({ ...top, query: draft.query });
		} else if (
			(top?.kind === "comment" || top?.kind === "edit" || top?.kind === "labels") &&
			draft.text !== undefined
		) {
			this.replaceTop({ ...top, text: draft.text });
		} else if (top?.kind === "new") {
			this.replaceTop({
				...top,
				name: draft.name ?? top.name,
				storyType: draft.storyType ?? top.storyType,
			});
		}
	}

	cycleTeam(): void {
		const top = this.top;
		if (top?.kind !== "new") return;
		const options: (string | null)[] = [...this.myGroups().map((g) => g.id), null];
		const next = options[(options.indexOf(top.groupId) + 1) % options.length] ?? null;
		this.replaceTop({ ...top, groupId: next });
	}

	/** Sends whatever the current input screen holds. */
	async transmit(): Promise<void> {
		const top = this.top;
		if (top?.kind === "search") {
			const query = top.query.trim();
			if (!query) return this.deps.fx("deny");
			const source: Source = { type: "search", query };
			this.replaceTop({ kind: "stories", source, cursor: 0 });
			await this.loadList(source, { force: true });
		} else if (top?.kind === "comment") {
			await this.transmitComment(top);
		} else if (top?.kind === "new") {
			await this.transmitStory(top);
		} else if (top?.kind === "edit") {
			await this.transmitEdit(top);
		} else if (top?.kind === "labels") {
			await this.transmitLabel(top);
		} else {
			this.deps.fx("deny");
		}
	}

	private async transmitComment(screen: Extract<Screen, { kind: "comment" }>): Promise<void> {
		const text = screen.text.trim();
		if (!text) return this.deps.fx("deny");
		this.writes++;
		this.deps.fx("xmit");
		const comment = await this.run((c) => c.addComment(screen.storyId, text));
		if (!comment) return;
		const story = this.state.stories[screen.storyId];
		if (story) {
			this.set({
				stories: {
					...this.state.stories,
					[story.id]: { ...story, comments: [...story.comments, comment] },
				},
			});
		}
		if (this.top === screen) this.back();
		this.deps.fx("ack");
	}

	private async transmitEdit(screen: Extract<Screen, { kind: "edit" }>): Promise<void> {
		const patch: StoryPatch =
			screen.field === "name" ? { name: screen.text.trim() } : { description: screen.text };
		if (patch.name === "") return this.deps.fx("deny");
		this.writes++;
		this.deps.fx("xmit");
		const updated = await this.run((c) => c.updateStory(screen.storyId, patch));
		if (!updated) return;
		this.absorb(updated);
		if (this.top === screen) this.back();
		this.deps.fx("ack");
	}

	/** Adds the typed label to the story, or removes it if the story already carries it. */
	private async transmitLabel(screen: Extract<Screen, { kind: "labels" }>): Promise<void> {
		const name = screen.text.trim();
		const story = peekStory(this.state, screen.storyId);
		if (!name || !story) return this.deps.fx("deny");

		const same = (label: { name: string }) => label.name.toLowerCase() === name.toLowerCase();
		const current = story.labels.map((label) => ({ name: label.name }));
		const labels = current.some(same) ? current.filter((l) => !same(l)) : [...current, { name }];
		this.writes++;
		this.deps.fx("xmit");
		const updated = await this.run((c) => c.updateStory(story.id, { labels }));
		if (!updated) return;
		this.absorb(updated);
		const known = this.state.labels;
		if (known && !known.some((label) => label.toLowerCase() === name.toLowerCase())) {
			this.set({ labels: [...known, name].sort((a, b) => a.localeCompare(b)) });
		}
		if (this.top === screen) this.replaceTop({ ...screen, text: "" });
		this.deps.fx("ack");
	}

	private async transmitStory(screen: Extract<Screen, { kind: "new" }>): Promise<void> {
		const name = screen.name.trim();
		const me = this.state.me;
		if (!name || !me) return this.deps.fx("deny");

		const group = this.state.groups.find((g) => g.id === screen.groupId);
		const workflowId = group?.default_workflow_id ?? me.workspace2.default_workflow_id;
		const workflow = this.state.workflows.find((w) => w.id === workflowId);
		if (!workflow) {
			this.set({ alarm: { code: "FAULT", message: "NO WORKFLOW TABLE FOR THAT TEAM" } });
			return this.deps.fx("alarm");
		}

		this.writes++;
		this.deps.fx("xmit");
		const created = await this.run((c) =>
			c.createStory({
				name,
				story_type: screen.storyType,
				workflow_state_id: workflow.default_state_id,
				owner_ids: [me.id],
				...(group ? { group_id: group.id } : {}),
			}),
		);
		if (!created) return;
		this.set({ stories: { ...this.state.stories, [created.id]: created } });
		if (this.top === screen) this.replaceTop({ kind: "story", id: created.id });
		this.deps.fx("ack");
		void this.loadList({ type: "mywork" }, { force: true });
	}
}
