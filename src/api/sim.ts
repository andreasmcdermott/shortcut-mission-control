import { ApiError, type Transport } from "./client.ts";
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
	StateType,
	Story,
	StoryLink,
	StoryPatch,
	StoryType,
	Workflow,
} from "./types.ts";

type SimEpic = Epic & { group_ids: string[] };

type Db = {
	me: Me;
	members: Member[];
	workflows: Workflow[];
	groups: Group[];
	iterations: Iteration[];
	epics: SimEpic[];
	stories: Story[];
	labels: Label[];
	nextId: number;
};

const FLIGHT = "sim-member-flight";
const GUIDO = "sim-member-guido";
const EECOM = "sim-member-eecom";
const CAPCOM = "sim-member-capcom";
const FDO = "sim-member-fdo";

const DYNAMICS = "sim-group-dynamics";
const LIFE = "sim-group-life";

const BACKLOG = 101;
const READY = 102;
const DEV = 103;
const REVIEW = 104;
const DEPLOY = 105;
const DONE = 106;

const LS_TRIAGE = 201;
const LS_READY = 202;
const LS_IN_WORK = 203;
const LS_BENCH = 204;
const LS_CREW_REVIEW = 205;
const LS_FLIGHT_READY = 206;
const LS_FLOWN = 207;
const LS_SCRUBBED = 208;

const DAY = 86_400_000;

const isoDate = (now: number, offsetDays: number) =>
	new Date(now + offsetDays * DAY).toISOString().slice(0, 10);

function member(id: string, name: string, mention: string): Member {
	return {
		id,
		disabled: false,
		profile: { name, mention_name: mention, deactivated: false },
	};
}

function seed(now: number): Db {
	const stamp = (offsetDays: number) => new Date(now + offsetDays * DAY).toISOString();
	let commentId = 9000;
	let taskId = 7000;

	const story = (
		id: number,
		name: string,
		state: number,
		owners: string[],
		extra: Partial<Story> & { notes?: [string, string][]; checklist?: [string, boolean][] } = {},
	): Story => {
		const { notes = [], checklist = [], ...rest } = extra;
		return {
			id,
			name,
			story_type: "feature",
			workflow_id: state >= LS_TRIAGE ? 200 : 100,
			workflow_state_id: state,
			owner_ids: owners,
			estimate: null,
			epic_id: null,
			iteration_id: null,
			group_id: DYNAMICS,
			labels: [],
			deadline: null,
			blocked: false,
			blocker: false,
			archived: false,
			app_url: `https://app.shortcut.com/simulation/story/${id}`,
			created_at: stamp(id - 1981),
			updated_at: stamp(-1),
			completed_at: null,
			story_links: [],
			branches: [],
			pull_requests: [],
			description: "",
			tasks: checklist.map(([description, complete], position) => ({
				id: taskId++,
				description,
				complete,
				position,
			})),
			comments: notes.map(([author_id, text], i): Comment => ({
				id: commentId++,
				text,
				author_id,
				created_at: stamp(-notes.length + i),
				deleted: false,
			})),
			...rest,
		};
	};

	const blocksCanisterSwap: StoryLink = {
		id: 5001,
		verb: "blocks",
		subject_id: 1963,
		object_id: 1962,
	};
	const sharesAbortPad: StoryLink = {
		id: 5002,
		verb: "relates to",
		subject_id: 1961,
		object_id: 1968,
	};

	return {
		nextId: 2001,
		labels: [
			{ id: 1, name: "guidance" },
			{ id: 2, name: "environmental" },
			{ id: 3, name: "caution-and-warning" },
			{ id: 4, name: "telemetry" },
			{ id: 5, name: "crew-procedures" },
		],
		me: {
			id: FLIGHT,
			name: "Margo Halloran",
			mention_name: "margo",
			workspace2: {
				name: "Meridian Station",
				url_slug: "simulation",
				estimate_scale: [0, 1, 2, 3, 5, 8],
				default_workflow_id: 100,
			},
		},
		members: [
			member(FLIGHT, "Margo Halloran", "margo"),
			member(GUIDO, "Dex Okafor", "dex"),
			member(EECOM, "Ines Varga", "ines"),
			member(CAPCOM, "Tobias Lund", "tobias"),
			member(FDO, "Priya Raman", "priya"),
		],
		workflows: [
			{
				id: 100,
				name: "Engineering",
				default_state_id: READY,
				states: [
					{ id: BACKLOG, name: "Backlog", type: "backlog", position: 0 },
					{ id: READY, name: "Ready for Development", type: "unstarted", position: 1 },
					{ id: DEV, name: "In Development", type: "started", position: 2 },
					{ id: REVIEW, name: "In Review", type: "started", position: 3 },
					{ id: DEPLOY, name: "Ready for Deploy", type: "started", position: 4 },
					{ id: DONE, name: "Completed", type: "done", position: 5 },
				],
			},
			{
				id: 200,
				name: "Life Support",
				default_state_id: LS_READY,
				states: [
					{ id: LS_TRIAGE, name: "Triage", type: "backlog", position: 0 },
					{ id: LS_READY, name: "Ready", type: "unstarted", position: 1 },
					{ id: LS_IN_WORK, name: "In Work", type: "started", position: 2 },
					{ id: LS_BENCH, name: "Bench Test", type: "started", position: 3 },
					{ id: LS_CREW_REVIEW, name: "Crew Review", type: "started", position: 4 },
					{ id: LS_FLIGHT_READY, name: "Ready for Flight", type: "started", position: 5 },
					{ id: LS_FLOWN, name: "Flown", type: "done", position: 6 },
					{ id: LS_SCRUBBED, name: "Scrubbed", type: "done", position: 7 },
				],
			},
		],
		groups: [
			{
				id: DYNAMICS,
				name: "Flight Dynamics",
				mention_name: "flight-dynamics",
				archived: false,
				member_ids: [FLIGHT, GUIDO, FDO],
				default_workflow_id: 100,
			},
			{
				id: LIFE,
				name: "Life Support",
				mention_name: "life-support",
				archived: false,
				member_ids: [FLIGHT, EECOM, CAPCOM],
				default_workflow_id: 200,
			},
		],
		iterations: [
			iteration(21, "Rev 21: Translunar Coast", "started", isoDate(now, -5), isoDate(now, 8)),
			iteration(22, "Rev 22: Lunar Orbit", "unstarted", isoDate(now, 9), isoDate(now, 22)),
			iteration(20, "Rev 20: Earth Parking Orbit", "done", isoDate(now, -19), isoDate(now, -6)),
		],
		epics: [
			epic(11, "Lunar Orbit Insertion Burn", "in progress", [DYNAMICS], isoDate(now, 12)),
			epic(12, "Cabin Atmosphere Overhaul", "in progress", [LIFE], null),
			epic(13, "Deep Space Network Handover", "in progress", [DYNAMICS], isoDate(now, 30)),
			epic(14, "Re-entry Corridor Rehearsal", "to do", [DYNAMICS], null),
		],
		stories: [
			story(1961, "Recompute burn window after mid-course correction", DEV, [FLIGHT], {
				estimate: 5,
				epic_id: 11,
				iteration_id: 21,
				labels: [{ id: 1, name: "guidance" }],
				deadline: stamp(3),
				story_links: [sharesAbortPad],
				branches: [
					{
						id: 801,
						name: "margo/sc-1961/recompute-burn-window",
						url: "https://example.com/meridian/guidance/tree/margo/sc-1961/recompute-burn-window",
					},
				],
				pull_requests: [
					{
						id: 901,
						number: 412,
						title: "Recompute the burn window from the latest state vector",
						url: "https://example.com/meridian/guidance/pull/412",
						closed: false,
						merged: false,
						draft: false,
					},
				],
				description: [
					"The mid-course correction moved periapsis by 4.2 km, so the stored burn window is stale.",
					"",
					"## Acceptance",
					"- Window recomputed from the **latest** state vector",
					"- Residuals under 0.3 m/s on the dry run",
					"- Pad read up to the crew by `GET 075:30`",
					"",
					"See the [trajectory memo](https://example.com/memo) for the derivation.",
				].join("\n"),
				checklist: [
					["Pull state vector from tracking", true],
					["Run the targeting program twice and compare", false],
					["Read the pad up to the crew", false],
				],
				notes: [
					[FDO, "Tracking has a fresh vector as of the last pass. Residuals look clean."],
					[
						GUIDO,
						"Loading it now. [@margo](shortcutapp://members/sim) do you want the abort pad at the same time?",
					],
				],
			}),
			story(
				1962,
				"Swap lithium hydroxide canister in the command module",
				LS_IN_WORK,
				[FLIGHT, EECOM],
				{
					estimate: 2,
					epic_id: 12,
					iteration_id: 21,
					group_id: LIFE,
					blocked: true,
					story_links: [blocksCanisterSwap],
					labels: [{ id: 2, name: "environmental" }],
					description:
						"CO2 partial pressure is climbing toward the caution band.\n\nBlocked until the adapter procedure is signed off.",
				},
			),
			story(1963, "Write procedure for the square-peg canister adapter", LS_CREW_REVIEW, [EECOM], {
				estimate: 3,
				epic_id: 12,
				iteration_id: 21,
				group_id: LIFE,
				blocker: true,
				story_links: [blocksCanisterSwap],
				description:
					"Materials on board: cue cards, hose, a sock, and grey tape.\n\n```\n1. Cut the outer bag along one side\n2. Tape the hose to the inlet\n```",
			}),
			story(1964, "Master alarm fires during cryo tank stir", LS_READY, [FLIGHT], {
				story_type: "bug",
				estimate: 3,
				iteration_id: 21,
				group_id: LIFE,
				labels: [{ id: 3, name: "caution-and-warning" }],
				deadline: stamp(-1),
				description: "Stirring tank 2 trips the main bus undervolt light for about a second.",
			}),
			story(1965, "Align the inertial platform against two stars", READY, [FLIGHT, GUIDO], {
				estimate: 2,
				epic_id: 11,
				iteration_id: 21,
			}),
			story(1966, "Rehearse acquisition of signal after far-side pass", BACKLOG, [FLIGHT], {
				story_type: "chore",
				epic_id: 13,
			}),
			story(1967, "Calibrate high-gain antenna pointing table", DEPLOY, [CAPCOM, FLIGHT], {
				pull_requests: [
					{
						id: 902,
						number: 398,
						title: "Regenerate the high-gain pointing table",
						url: "https://example.com/meridian/comms/pull/398",
						closed: true,
						merged: true,
						draft: false,
					},
				],
				estimate: 1,
				epic_id: 13,
				iteration_id: 21,
			}),
			story(1968, "Load abort pad into the backup computer", DEV, [GUIDO], {
				story_links: [sharesAbortPad],
				estimate: 3,
				epic_id: 11,
				iteration_id: 21,
			}),
			story(1969, "Confirm go for lunar orbit insertion", READY, [FDO], {
				estimate: 1,
				epic_id: 11,
				iteration_id: 21,
			}),
			story(1970, "Trim passive thermal control roll rate", DONE, [GUIDO], {
				completed_at: stamp(-3),
				story_type: "chore",
				estimate: 1,
				epic_id: 11,
				iteration_id: 21,
			}),
			story(1971, "Telemetry dropouts on the Madrid handover", REVIEW, [CAPCOM], {
				story_type: "bug",
				estimate: 5,
				epic_id: 13,
				iteration_id: 21,
			}),
			story(1972, "Replace the cabin fan filter", LS_FLOWN, [EECOM], {
				completed_at: stamp(-2),
				story_type: "chore",
				estimate: 1,
				epic_id: 12,
				iteration_id: 21,
				group_id: LIFE,
			}),
			story(1973, "Draft entry checklist for a shallow corridor", BACKLOG, [FDO], {
				estimate: 8,
				epic_id: 14,
			}),
			story(1974, "Fuel cell 3 reads low on the oxygen flow gauge", LS_BENCH, [EECOM], {
				story_type: "bug",
				estimate: 2,
				epic_id: 12,
				iteration_id: 21,
				group_id: LIFE,
			}),
			story(1975, "Schedule the crew sleep period around the burn", DONE, [FLIGHT], {
				completed_at: stamp(-8),
				story_type: "chore",
				estimate: 1,
				iteration_id: 20,
			}),
			story(1976, "Stow the docking probe", DONE, [GUIDO], {
				story_type: "chore",
				estimate: 1,
				iteration_id: 21,
				completed_at: stamp(-4.2),
			}),
			story(1977, "Dump waste water ahead of the burn", DONE, [FDO], {
				story_type: "chore",
				estimate: 1,
				iteration_id: 21,
				completed_at: stamp(-1.5),
			}),
			story(1978, "Realign the optics after the roll", DONE, [GUIDO], {
				estimate: 2,
				epic_id: 11,
				iteration_id: 21,
				completed_at: stamp(-0.6),
			}),
		],
	};
}

function iteration(
	id: number,
	name: string,
	status: Iteration["status"],
	start_date: string,
	end_date: string,
): Iteration {
	return {
		id,
		name,
		status,
		start_date,
		end_date,
		app_url: `https://app.shortcut.com/simulation/iteration/${id}`,
		stats: {
			num_stories_done: 0,
			num_stories_started: 0,
			num_stories_unstarted: 0,
			num_stories_backlog: 0,
		},
	};
}

function epic(
	id: number,
	name: string,
	state: Epic["state"],
	group_ids: string[],
	deadline: string | null,
): SimEpic {
	return {
		id,
		name,
		state,
		group_ids,
		deadline,
		archived: false,
		app_url: `https://app.shortcut.com/simulation/epic/${id}`,
		stats: { num_stories_total: 0, num_stories_done: 0, num_stories_started: 0 },
	};
}

function stateType(db: Db, story: Story): StateType {
	for (const workflow of db.workflows) {
		const state = workflow.states.find((s) => s.id === story.workflow_state_id);
		if (state) return state.type;
	}
	return "unstarted";
}

function countByType(db: Db, stories: Story[]): Record<StateType, number> {
	const counts: Record<StateType, number> = { backlog: 0, unstarted: 0, started: 0, done: 0 };
	for (const story of stories) counts[stateType(db, story)]++;
	return counts;
}

function withIterationStats(db: Db, it: Iteration): Iteration {
	const counts = countByType(
		db,
		db.stories.filter((s) => s.iteration_id === it.id),
	);
	return {
		...it,
		stats: {
			num_stories_done: counts.done,
			num_stories_started: counts.started,
			num_stories_unstarted: counts.unstarted,
			num_stories_backlog: counts.backlog,
		},
	};
}

function withEpicStats(db: Db, e: SimEpic): SimEpic {
	const stories = db.stories.filter((s) => s.epic_id === e.id);
	const counts = countByType(db, stories);
	return {
		...e,
		stats: {
			num_stories_total: stories.length,
			num_stories_done: counts.done,
			num_stories_started: counts.started,
		},
	};
}

type Term = { negated: boolean; operator: string | null; value: string };

function parseQuery(query: string): Term[] {
	return query
		.split(/\s+/)
		.filter(Boolean)
		.map((raw) => {
			const negated = raw.startsWith("!");
			const body = negated ? raw.slice(1) : raw;
			const colon = body.indexOf(":");
			return colon > 0
				? { negated, operator: body.slice(0, colon), value: body.slice(colon + 1).toLowerCase() }
				: { negated, operator: null, value: body.toLowerCase() };
		});
}

function storyMatches(db: Db, story: Story, terms: Term[]): boolean {
	return terms.every(({ negated, operator, value }) => {
		let hit: boolean;
		if (operator === "owner") {
			hit = story.owner_ids.some(
				(id) => db.members.find((m) => m.id === id)?.profile.mention_name === value,
			);
		} else if (operator === "is") {
			hit = value === "archived" ? story.archived : stateType(db, story) === value;
		} else if (operator === "type") {
			hit = story.story_type === value;
		} else if (operator === "team") {
			hit = db.groups.find((g) => g.id === story.group_id)?.mention_name === value;
		} else {
			hit = story.name.toLowerCase().includes(value) || String(story.id) === value;
		}
		return hit !== negated;
	});
}

function epicMatches(db: Db, e: SimEpic, terms: Term[]): boolean {
	return terms.every(({ negated, operator, value }) => {
		let hit: boolean;
		if (operator === "is") {
			hit = value === "archived" ? e.archived : value === "started" && e.state === "in progress";
		} else if (operator === "team") {
			hit = e.group_ids.some((id) => db.groups.find((g) => g.id === id)?.mention_name === value);
		} else {
			hit = e.name.toLowerCase().includes(value);
		}
		return hit !== negated;
	});
}

function page<T>(data: T[]): SearchPage<T> {
	return { data, next: null, total: data.length };
}

const notFound = () => new ApiError(404, "Resource not found.");

function route(db: Db, method: string, path: string, body: unknown, now: number): unknown {
	const url = new URL(path, "http://simulation");
	const p = url.pathname;
	const findStory = (id: string | undefined) => {
		const found = db.stories.find((s) => s.id === Number(id));
		if (!found) throw notFound();
		return found;
	};
	let m: RegExpMatchArray | null;

	if (method === "GET") {
		if (p === "/member") return db.me;
		if (p === "/members") return db.members;
		if (p === "/workflows") return db.workflows;
		if (p === "/groups") return db.groups;
		if (p === "/labels") return db.labels.map((label) => ({ ...label, archived: false }));
		if (p === "/iterations") return db.iterations.map((it) => withIterationStats(db, it));
		if (p === "/search/stories") {
			const terms = parseQuery(url.searchParams.get("query") ?? "");
			return page(db.stories.filter((s) => storyMatches(db, s, terms)));
		}
		if (p === "/search/epics") {
			const terms = parseQuery(url.searchParams.get("query") ?? "");
			return page(
				db.epics.filter((e) => epicMatches(db, e, terms)).map((e) => withEpicStats(db, e)),
			);
		}
		if ((m = p.match(/^\/iterations\/(\d+)\/stories$/))) {
			const id = Number(m[1]);
			return db.stories.filter((s) => s.iteration_id === id);
		}
		if ((m = p.match(/^\/epics\/(\d+)\/stories$/))) {
			const id = Number(m[1]);
			return db.stories.filter((s) => s.epic_id === id);
		}
		if ((m = p.match(/^\/iterations\/(\d+)$/))) {
			const found = db.iterations.find((it) => it.id === Number(m?.[1]));
			if (!found) throw notFound();
			return withIterationStats(db, found);
		}
		if ((m = p.match(/^\/epics\/(\d+)$/))) {
			const found = db.epics.find((e) => e.id === Number(m?.[1]));
			if (!found) throw notFound();
			return withEpicStats(db, found);
		}
		if ((m = p.match(/^\/stories\/(\d+)$/))) return findStory(m[1]);
	}

	if (method === "PUT") {
		if ((m = p.match(/^\/stories\/(\d+)$/))) {
			const story = findStory(m[1]);
			const { labels, ...fields } = body as StoryPatch;
			const stamp = new Date(now).toISOString();
			Object.assign(story, fields, { updated_at: stamp });
			if (labels) {
				story.labels = labels.map(({ name }) => {
					const known = db.labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
					if (known) return known;
					const created = { id: db.nextId++, name };
					db.labels.push(created);
					return created;
				});
			}
			if (fields.workflow_state_id !== undefined) {
				story.completed_at = stateType(db, story) === "done" ? (story.completed_at ?? stamp) : null;
			}
			return story;
		}
		if ((m = p.match(/^\/stories\/(\d+)\/tasks\/(\d+)$/))) {
			const story = findStory(m[1]);
			const task = story.tasks.find((t) => t.id === Number(m?.[2]));
			if (!task) throw notFound();
			task.complete = (body as { complete: boolean }).complete;
			return task;
		}
	}

	if (method === "POST") {
		if (p === "/stories") {
			const input = body as NewStory;
			const workflow = db.workflows.find((w) =>
				w.states.some((s) => s.id === input.workflow_state_id),
			);
			if (!workflow) throw new ApiError(400, "Unknown workflow_state_id.");
			const id = db.nextId++;
			const created: Story = {
				id,
				name: input.name,
				story_type: input.story_type satisfies StoryType,
				workflow_id: workflow.id,
				workflow_state_id: input.workflow_state_id,
				owner_ids: input.owner_ids,
				estimate: null,
				epic_id: null,
				iteration_id: null,
				group_id: input.group_id ?? null,
				labels: [],
				deadline: null,
				blocked: false,
				blocker: false,
				archived: false,
				app_url: `https://app.shortcut.com/simulation/story/${id}`,
				created_at: new Date(now).toISOString(),
				updated_at: new Date(now).toISOString(),
				completed_at: null,
				story_links: [],
				branches: [],
				pull_requests: [],
				description: "",
				tasks: [],
				comments: [],
			};
			db.stories.push(created);
			return created;
		}
		if ((m = p.match(/^\/stories\/(\d+)\/comments$/))) {
			const story = findStory(m[1]);
			const comment: Comment = {
				id: db.nextId++,
				text: (body as { text: string }).text,
				author_id: db.me.id,
				created_at: new Date(now).toISOString(),
				deleted: false,
			};
			story.comments.push(comment);
			return comment;
		}
	}

	throw notFound();
}

/**
 * An in-memory stand-in for the Shortcut API, so the console can run without an access key.
 * Responses are deep-copied so callers cannot mutate the simulated database by reference.
 */
export function simTransport(options: { latencyMs?: number; now?: () => number } = {}): Transport {
	const { latencyMs = 350, now = Date.now } = options;
	const db = seed(now());
	return async (method, path, body) => {
		if (latencyMs > 0) await new Promise((resolve) => setTimeout(resolve, latencyMs));
		return structuredClone(route(db, method, path, body, now()));
	};
}
