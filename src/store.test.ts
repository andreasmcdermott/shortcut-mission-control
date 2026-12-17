import { expect, test } from "bun:test";
import { ApiError, type Transport } from "./api/client.ts";
import { simTransport } from "./api/sim.ts";
import { activeStory, ConsoleStore, type Fx, type KeyStorage, rootChannel } from "./store.ts";

function memoryStorage(initial: Record<string, string> = {}): KeyStorage & {
	data: Map<string, string>;
} {
	const data = new Map(Object.entries(initial));
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => void data.set(key, value),
		removeItem: (key) => void data.delete(key),
	};
}

function build(
	options: { http?: (token: string) => Transport; stored?: Record<string, string> } = {},
) {
	const fx: Fx[] = [];
	const storage = memoryStorage(options.stored);
	const store = new ConsoleStore({
		http: options.http ?? (() => simTransport({ latencyMs: 0 })),
		sim: () => simTransport({ latencyMs: 0 }),
		storage,
		fx: (name) => fx.push(name),
	});
	return { store, fx, storage };
}

/** Waits until every request the store started has come back. */
async function settled(store: ConsoleStore): Promise<void> {
	for (let quiet = 0; quiet < 3;) {
		await Bun.sleep(0);
		quiet = store.getState().pending === 0 ? quiet + 1 : 0;
	}
}

async function simulation() {
	const built = build();
	await built.store.startSimulation();
	await settled(built.store);
	return built;
}

const myWorkIds = (store: ConsoleStore) =>
	(store.getState().lists.mywork?.items ?? []).map((s) => s.id);

test("booting lands on My Work, arranged with work in flight first", async () => {
	const { store } = await simulation();
	const state = store.getState();

	expect(state.phase).toBe("ready");
	expect(state.sim).toBe(true);
	expect(rootChannel(state)).toBe("mywork");
	expect(myWorkIds(store)).toEqual([1967, 1962, 1961, 1965, 1964, 1966]);
	expect(activeStory(state)?.id).toBe(1967);
});

test("the cursor follows a story when a state change reorders the list", async () => {
	const { store, fx } = await simulation();
	store.move(2);
	expect(activeStory(store.getState())?.id).toBe(1961);

	await store.stepWorkflowState(1);
	await store.stepWorkflowState(1);

	const story = activeStory(store.getState());
	expect(story?.id).toBe(1961);
	expect(story?.workflow_state_id).toBe(105);
	expect(myWorkIds(store).indexOf(1961)).toBeLessThan(myWorkIds(store).indexOf(1962));
	expect(fx.filter((name) => name === "ack")).toHaveLength(2);
});

test("stepping past the last state is refused without a request", async () => {
	const { store, fx } = await simulation();
	store.move(100);
	expect(activeStory(store.getState())?.id).toBe(1966);

	await store.stepWorkflowState(-1);

	expect(activeStory(store.getState())?.workflow_state_id).toBe(101);
	expect(fx.at(-1)).toBe("deny");
});

test("assigning toggles the operator in and out of the crew", async () => {
	const { store } = await simulation();
	const me = store.getState().me?.id ?? "";
	expect(activeStory(store.getState())?.owner_ids).toContain(me);

	await store.toggleOwnership();
	expect(activeStory(store.getState())?.owner_ids).not.toContain(me);

	await store.toggleOwnership();
	expect(activeStory(store.getState())?.owner_ids).toContain(me);
});

test("the keypad recalls a story by number", async () => {
	const { store } = await simulation();
	for (const digit of "1971") store.keypad(digit);
	expect(store.getState().keypad).toBe("1971");

	store.keypad("ENTR");
	await settled(store);

	const state = store.getState();
	expect(state.keypad).toBe("");
	expect(state.stack.at(-1)).toEqual({ kind: "story", id: 1971 });
	expect(state.stories[1971]?.name).toBe("Telemetry dropouts on the Madrid handover");
	expect(state.epicNames[13]).toBe("Deep Space Network Handover");
	expect(state.iterationNames[21]).toBe("Rev 21: Translunar Coast");
});

test("recalling a story that is not on file raises the alarm and returns to the list", async () => {
	const { store, fx } = await simulation();
	for (const digit of "9999") store.keypad(digit);
	store.keypad("ENTR");
	await settled(store);

	const state = store.getState();
	expect(state.alarm).toEqual({ code: "FAULT 404", message: "NOT ON FILE" });
	expect(state.stack.at(-1)?.kind).toBe("stories");
	expect(fx).toContain("alarm");

	store.acknowledge();
	expect(store.getState().alarm).toBeNull();
});

test("a comment is transmitted and appears in the story's log", async () => {
	const { store } = await simulation();
	store.open();
	await settled(store);
	store.composeComment();
	store.edit({ text: "  Go for the burn.  " });

	await store.transmit();

	const state = store.getState();
	expect(state.stack.at(-1)).toEqual({ kind: "story", id: 1967 });
	expect(state.stories[1967]?.comments.at(-1)?.text).toBe("Go for the burn.");
});

test("an empty comment is refused", async () => {
	const { store, fx } = await simulation();
	store.composeComment();
	store.edit({ text: "   " });

	await store.transmit();

	expect(store.getState().stack.at(-1)?.kind).toBe("comment");
	expect(fx.at(-1)).toBe("deny");
});

test("a new story is filed in the chosen team's default state and joins My Work", async () => {
	const { store } = await simulation();
	store.composeStory();
	store.cycleTeam();
	store.edit({ name: "Check the docking probe latches", storyType: "chore" });

	await store.transmit();
	await settled(store);

	const state = store.getState();
	const top = state.stack.at(-1);
	if (top?.kind !== "story") throw new Error(`Expected the new story screen, got ${top?.kind}`);
	const created = state.stories[top.id];
	expect(created).toMatchObject({
		name: "Check the docking probe latches",
		story_type: "chore",
		workflow_id: 200,
		workflow_state_id: 202,
		group_id: "sim-group-life",
		owner_ids: [state.me?.id ?? ""],
	});
	expect(myWorkIds(store)).toContain(top.id);
});

test("search replaces the prompt with its results", async () => {
	const { store } = await simulation();
	store.channel("search");
	store.edit({ query: "type:bug" });

	await store.transmit();

	const state = store.getState();
	expect(rootChannel(state)).toBe("search");
	expect(state.lists["search:type:bug"]?.items.map((s) => s.id)).toEqual([1974, 1971, 1964]);
});

test("epics lists what the operator's teams have in progress, and opens their stories", async () => {
	const { store } = await simulation();
	store.channel("epics");
	await settled(store);
	expect(store.getState().epics?.items.map((e) => e.name)).toEqual([
		"Cabin Atmosphere Overhaul",
		"Deep Space Network Handover",
		"Lunar Orbit Insertion Burn",
	]);

	store.open();
	await settled(store);

	const state = store.getState();
	expect(state.stack).toHaveLength(2);
	expect(state.lists["epic:12"]?.items.map((s) => s.id)).toEqual([1963, 1974, 1962, 1972]);

	store.back();
	expect(store.getState().stack.at(-1)?.kind).toBe("epics");
});

test("iterations lists the active one first", async () => {
	const { store } = await simulation();
	store.channel("iterations");
	await settled(store);

	expect(store.getState().iterations?.items.map((it) => it.id)).toEqual([21, 22, 20]);
});

test("ticking a checklist item updates the open story", async () => {
	const { store } = await simulation();
	store.move(2);
	store.open();
	await settled(store);
	const task = store.getState().stories[1961]?.tasks[1];
	expect(task?.complete).toBe(false);

	await store.toggleTask(task?.id ?? 0);

	expect(store.getState().stories[1961]?.tasks[1]?.complete).toBe(true);
});

test("an accepted access key is kept for the next session", async () => {
	const { store, storage } = build();

	await store.insertKey("  good-key  ");
	await settled(store);

	expect(store.getState().phase).toBe("ready");
	expect(store.getState().sim).toBe(false);
	expect([...storage.data.values()]).toEqual(["good-key"]);
});

test("a rejected access key raises the alarm and is not kept", async () => {
	const rejecting: Transport = async () => {
		throw new ApiError(401, "Unauthorized");
	};
	const { store, storage } = build({ http: () => rejecting });

	await store.insertKey("bad-key");

	const state = store.getState();
	expect(state.phase).toBe("boot");
	expect(state.alarm).toEqual({ code: "FAULT 401", message: "ACCESS KEY REJECTED" });
	expect(storage.data.size).toBe(0);
});

test("resuming with a key the API now rejects discards it, but an outage keeps it", async () => {
	const failingWith = (status: number) => (): Transport => async () => {
		throw new ApiError(status, "nope");
	};
	const stored = { "mission-console.access-key": "old-key" };

	const revoked = build({ http: failingWith(401), stored });
	await revoked.store.resume();
	expect(revoked.storage.data.size).toBe(0);

	const outage = build({ http: failingWith(0), stored });
	await outage.store.resume();
	expect(outage.storage.data.get("mission-console.access-key")).toBe("old-key");
	expect(outage.store.getState().alarm?.code).toBe("NO CARRIER");
});

test("ejecting the key returns the console to the boot screen", async () => {
	const { store, storage } = build();
	await store.insertKey("good-key");
	await settled(store);

	store.eject();

	expect(store.getState().phase).toBe("boot");
	expect(store.getState().me).toBeNull();
	expect(storage.data.size).toBe(0);
});
