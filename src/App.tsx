import {
	type CSSProperties,
	type RefObject,
	useEffect,
	useEffectEvent,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import type { StateType, WorkflowState } from "./api/types.ts";
import { epicTrace, iterationTrace } from "./burndown.ts";
import { callsign } from "./format.ts";
import {
	cx,
	Gauge,
	type Hue,
	Keycap,
	Knob,
	Lamp,
	Panel,
	PushButton,
	Rotary,
	SegDisplay,
	TapeDrive,
	Toggle,
} from "./hardware.tsx";
import { Scope, type ScopeReading } from "./scope.tsx";
import { BOOT_LINES, hintLine, ScreenContent, screenKey } from "./screens.tsx";
import { soundBoard } from "./sound.ts";
import {
	activeStory,
	type ConsoleState,
	type ConsoleStore,
	externalUrl,
	rootChannel,
	scopeSubject,
	sourceKey,
	workflowOf,
} from "./store.ts";

const PHOSPHORS = ["green", "amber", "white", "red"] as const;
type Phosphor = (typeof PHOSPHORS)[number];
const PHOSPHOR_LEGENDS = ["GRN", "AMB", "WHT", "RED"];

type Prefs = {
	phosphor: Phosphor;
	audio: boolean;
	deepSpace: boolean;
	autoSync: boolean;
	/** The brightness knob's position, 0 to 1. */
	brightness: number;
};

const PREFS_KEY = "mission-console.prefs";
const KNOB_CENTRE = 0.5;
const DEFAULT_PREFS: Prefs = {
	phosphor: "green",
	audio: true,
	deepSpace: false,
	autoSync: true,
	brightness: KNOB_CENTRE,
};

function readPrefs(): Prefs {
	try {
		const stored = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<Prefs>;
		return {
			phosphor: PHOSPHORS.find((p) => p === stored.phosphor) ?? DEFAULT_PREFS.phosphor,
			audio: typeof stored.audio === "boolean" ? stored.audio : DEFAULT_PREFS.audio,
			deepSpace: typeof stored.deepSpace === "boolean" ? stored.deepSpace : DEFAULT_PREFS.deepSpace,
			autoSync: typeof stored.autoSync === "boolean" ? stored.autoSync : DEFAULT_PREFS.autoSync,
			brightness:
				typeof stored.brightness === "number"
					? Math.min(1, Math.max(0, stored.brightness))
					: DEFAULT_PREFS.brightness,
		};
	} catch {
		return DEFAULT_PREFS;
	}
}

const STATE_HUE: Record<StateType, Hue> = {
	backlog: "blue",
	unstarted: "white",
	started: "amber",
	done: "green",
};

const KEYPAD = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "CLR", "0", "ENTR"];
const MAX_ESTIMATE_POSITIONS = 9;
const PRESS_FLASH_MS = 120;
const POLL_MS = 30_000;
const POLL_MIN_GAP_MS = 10_000;
const PREFETCH_DWELL_MS = 600;
const DEGAUSS_MS = 1400;
const SCOPE_CAPTION_LENGTH = 22;

/** What the burndown scope shows for the epic or iteration in view. */
function scopeReading(state: ConsoleState, now: number): ScopeReading | null {
	const subject = scopeSubject(state);
	if (!subject) return null;
	const name = subject.kind === "epic" ? subject.name : subject.iteration.name;
	const prefix = subject.kind === "epic" ? "EPIC" : "ITER";
	const caption = `${prefix} ${name}`.toUpperCase().slice(0, SCOPE_CAPTION_LENGTH);
	const key = `${subject.kind}:${name}`;
	if (!subject.stories) return { key, caption, readout: "ACQUIRING", trace: null };
	const trace =
		subject.kind === "epic"
			? epicTrace(subject.stories, now)
			: iterationTrace(subject.stories, subject.iteration, now);
	if (!trace) return { key, caption, readout: "NO STORIES", trace: null };
	return { key, caption, readout: `OPEN ${trace.remaining}/${trace.peak}`, trace };
}

/** How fast and which way the picture rolls for a vertical-hold knob position, or null when locked. */
function rollOf(vhold: number): { seconds: number; reverse: boolean } | null {
	const offset = vhold - KNOB_CENTRE;
	if (offset === 0) return null;
	return { seconds: 0.6 / Math.abs(offset), reverse: offset < 0 };
}

function Picture(props: {
	state: ConsoleState;
	store: ConsoleStore;
	tube?: RefObject<HTMLDivElement | null>;
	ghost?: boolean;
}) {
	const { state, store, tube, ghost } = props;
	const me = state.me;
	const ready = state.phase === "ready";
	return (
		<div
			className={cx("crt__picture", ghost && "crt__picture--ghost")}
			aria-hidden={ghost}
			inert={ghost}
		>
			<div className="crt__status">
				<span>SC-69</span>
				<span>{me ? `OPERATOR ${callsign(me.name)}` : "NO OPERATOR"}</span>
				<span>{me?.workspace2.name.toUpperCase()}</span>
				<span>{state.sim ? "SIMULATION" : ready ? "UPLINK" : "STANDBY"}</span>
			</div>
			<div className="crt__content" ref={tube} key={screenKey(state)}>
				<ScreenContent state={state} store={store} />
			</div>
			<div className="crt__hints">{hintLine(state)}</div>
			{state.alarm && (
				<div className="crt__alarm" role={ghost ? undefined : "alert"}>
					<p>MASTER ALARM</p>
					<p>{state.alarm.code}</p>
					<p>{state.alarm.message}</p>
				</div>
			)}
		</div>
	);
}

/** How far along the selected thing is, 0 to 1, for the panel meter. */
function progressOf(state: ConsoleState): number | null {
	const top = state.stack.at(-1);
	if (top?.kind === "epics") {
		const stats = state.epics?.items[top.cursor]?.stats;
		return stats && stats.num_stories_total > 0
			? stats.num_stories_done / stats.num_stories_total
			: null;
	}
	if (top?.kind === "iterations") {
		const s = state.iterations?.items[top.cursor]?.stats;
		if (!s) return null;
		const total =
			s.num_stories_done + s.num_stories_started + s.num_stories_unstarted + s.num_stories_backlog;
		return total > 0 ? s.num_stories_done / total : null;
	}
	const story = activeStory(state);
	const states = story && sortedStates(workflowOf(state, story)?.states ?? []);
	if (!story || !states || states.length < 2) return null;
	const index = states.findIndex((s) => s.id === story.workflow_state_id);
	return index < 0 ? null : index / (states.length - 1);
}

function sortedStates(states: WorkflowState[]): WorkflowState[] {
	return states.toSorted((a, b) => a.position - b.position);
}

/** The number of rows in the nearest list on the stack, for the QUEUE readout. */
function queueLength(state: ConsoleState): number | null {
	for (const screen of state.stack.toReversed()) {
		if (screen.kind === "stories") {
			return state.lists[sourceKey(screen.source)]?.items.length ?? null;
		}
		if (screen.kind === "epics") return state.epics?.items.length ?? null;
		if (screen.kind === "iterations") return state.iterations?.items.length ?? null;
	}
	return null;
}

function useClock(intervalMs: number): Date {
	const [now, setNow] = useState(() => new Date());
	useEffect(() => {
		const timer = setInterval(() => setNow(new Date()), intervalMs);
		return () => clearInterval(timer);
	}, [intervalMs]);
	return now;
}

function Clock() {
	const now = useClock(1000);
	return <SegDisplay label="GMT" cells={8} value={now.toISOString().slice(11, 19)} />;
}

export function App(props: { store: ConsoleStore }) {
	const { store } = props;
	const state = useSyncExternalStore(store.subscribe, store.getState);
	const [prefs, setPrefs] = useState(readPrefs);
	const [pressed, setPressed] = useState<string | null>(null);
	const [vhold, setVhold] = useState(KNOB_CENTRE);
	const [degaussing, setDegaussing] = useState(false);
	const tube = useRef<HTMLDivElement>(null);
	const lastPoll = useRef(0);
	const now = useClock(30_000);

	useEffect(() => {
		soundBoard.enabled = prefs.audio;
		localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
	}, [prefs]);

	const poll = useEffectEvent(() => {
		if (!prefs.autoSync || document.visibilityState !== "visible") return;
		if (Date.now() - lastPoll.current < POLL_MIN_GAP_MS) return;
		lastPoll.current = Date.now();
		store.poll();
	});

	useEffect(() => {
		const timer = setInterval(poll, POLL_MS);
		document.addEventListener("visibilitychange", poll);
		window.addEventListener("focus", poll);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", poll);
			window.removeEventListener("focus", poll);
		};
	}, []);

	const ready = state.phase === "ready";
	const story = activeStory(state);
	const me = state.me;
	const workflow =
		(story && workflowOf(state, story)) ??
		state.workflows.find((w) => w.id === me?.workspace2.default_workflow_id);
	const states = sortedStates(workflow?.states ?? []);
	const currentState = states.find((s) => s.id === story?.workflow_state_id);
	const channel = rootChannel(state);
	const top = state.stack.at(-1);
	const composing =
		top?.kind === "search" ||
		top?.kind === "comment" ||
		top?.kind === "new" ||
		top?.kind === "edit" ||
		top?.kind === "labels";

	// Resting on an epic or iteration row long enough fetches its stories, so the scope can plot it.
	const browsing =
		top?.kind === "epics"
			? `epics:${top.cursor}:${state.epics?.items.length ?? 0}`
			: top?.kind === "iterations"
				? `iterations:${top.cursor}:${state.iterations?.items.length ?? 0}`
				: null;
	useEffect(() => {
		if (!browsing) return;
		const timer = setTimeout(() => store.prefetch(), PREFETCH_DWELL_MS);
		return () => clearTimeout(timer);
	}, [browsing, store]);
	const mine = Boolean(story && me && story.owner_ids.includes(me.id));
	const overdue = Boolean(
		story?.deadline && currentState?.type !== "done" && new Date(story.deadline) < now,
	);
	const scale = (me?.workspace2.estimate_scale ?? []).slice(0, MAX_ESTIMATE_POSITIONS - 1);
	const estimateIndex = !story
		? -1
		: story.estimate === null
			? 0
			: scale.indexOf(story.estimate) + 1 || -1;

	const actions: Record<string, () => void> = {
		mywork: () => store.channel("mywork"),
		iterations: () => store.channel("iterations"),
		epics: () => store.channel("epics"),
		search: () => store.channel("search"),
		new: () => store.composeStory(),
		back: () => (state.keypad ? store.keypad("CLR") : store.back()),
		open: () => (composing ? void store.transmit() : store.keypad("ENTR")),
		retreat: () => void store.stepWorkflowState(-1),
		advance: () => void store.stepWorkflowState(1),
		assign: () => void store.toggleOwnership(),
		comment: () => store.composeComment(),
		rename: () => void store.composeEdit("name"),
		describe: () => void store.composeEdit("description"),
		labels: () => store.composeLabels(),
		resync: () => store.refresh(),
		ext: () => {
			const url = externalUrl(state);
			if (url) window.open(url, "_blank", "noopener");
			else soundBoard.play("deny");
		},
		ack: () => store.acknowledge(),
	};

	const flash = (id: string) => {
		setPressed(id);
		setTimeout(() => setPressed((current) => (current === id ? null : current)), PRESS_FLASH_MS);
	};

	const scrollTube = (lines: number) => {
		const el = tube.current;
		if (el) el.scrollBy({ top: lines * parseFloat(getComputedStyle(el).lineHeight) });
	};

	const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
		if (event.metaKey || event.ctrlKey || event.altKey) return;
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (target?.matches("input, textarea")) return;
		const onButton = target?.matches("button") ?? false;

		const viaPanel = (id: string) => {
			event.preventDefault();
			soundBoard.play("press");
			flash(id);
			actions[id]?.();
		};
		const cursor = (delta: number) => {
			event.preventDefault();
			if (store.move(delta)) soundBoard.play("tick");
			else scrollTube(delta * 2);
		};

		if (state.alarm && (event.key === "Escape" || event.key === "Enter")) return viaPanel("ack");
		if (/^\d$/.test(event.key)) {
			event.preventDefault();
			soundBoard.play("key");
			flash(`key:${event.key}`);
			return store.keypad(event.key);
		}

		switch (event.key) {
			case "ArrowDown":
			case "j":
				return cursor(1);
			case "ArrowUp":
			case "k":
				return cursor(-1);
			case "PageDown":
				return cursor(10);
			case "PageUp":
				return cursor(-10);
			case "Enter":
				// A focused control handles its own Return.
				return onButton ? undefined : viaPanel("open");
			case " ":
				return onButton ? undefined : cursor(5);
			case "Escape":
			case "Backspace":
				return viaPanel("back");
			case "m":
				return viaPanel("mywork");
			case "i":
				return viaPanel("iterations");
			case "e":
				return viaPanel("epics");
			case "/":
			case "s":
				return viaPanel("search");
			case "n":
				return viaPanel("new");
			case "[":
				return viaPanel("retreat");
			case "]":
				return viaPanel("advance");
			case "t":
				return viaPanel("assign");
			case "c":
				return viaPanel("comment");
			case "w":
				return viaPanel("rename");
			case "d":
				return viaPanel("describe");
			case "l":
				return viaPanel("labels");
			case "r":
				return viaPanel("resync");
			case "o":
				return viaPanel("ext");
		}
	});

	useEffect(() => {
		const listener = (event: KeyboardEvent) => onKeyDown(event);
		window.addEventListener("keydown", listener);
		return () => window.removeEventListener("keydown", listener);
	}, []);

	const button = (
		id: string,
		legend: string,
		hue: Hue,
		options: { hint?: string; lit?: boolean; disabled?: boolean; blink?: boolean } = {},
	) => (
		<PushButton
			legend={legend}
			hue={hue}
			pressed={pressed === id}
			onPress={() => actions[id]?.()}
			{...options}
		/>
	);

	const queue = queueLength(state);
	const roll = rollOf(vhold);
	const degauss = () => {
		soundBoard.play("degauss");
		setDegaussing(true);
		setTimeout(() => setDegaussing(false), DEGAUSS_MS);
	};
	const tubeStyle = {
		"--tube-brightness": 0.35 + 1.3 * prefs.brightness,
		"--tube-lift": Math.max(0, prefs.brightness - KNOB_CENTRE) * 0.3,
		"--roll-seconds": `${roll?.seconds ?? 0}s`,
	} as CSSProperties;

	return (
		<div className="room">
			<div
				className={cx("console", prefs.deepSpace && "console--deep")}
				data-phosphor={prefs.phosphor}
			>
				<header className="top">
					<div className="nameplate">
						<span className="nameplate__brand">SHORTCUT</span>
						<span className="nameplate__model">SC-69 MISSION CONSOLE</span>
						<span className="nameplate__sub">STORY GUIDANCE AND TRACKING SYSTEM</span>
					</div>
					<Panel title="CAUTION AND STATUS" className="annunciator">
						<Lamp legend="UPLINK" hue="green" on={ready && !state.sim} />
						<Lamp legend="SIM" hue="white" on={state.sim} />
						<Lamp legend="XMIT" hue="amber" on={state.pending > 0} blink />
						<Lamp legend="MINE" hue="blue" on={mine} />
						<Lamp legend="BLOCKED" hue="red" on={Boolean(story?.blocked)} />
						<Lamp legend="BLOCKER" hue="amber" on={Boolean(story?.blocker)} />
						<Lamp legend="OVERDUE" hue="amber" on={overdue} blink />
						<Lamp legend="FAULT" hue="red" on={state.alarm !== null} blink />
					</Panel>
					<Panel title="ACCESS KEY" className="access">
						<PushButton
							legend="SIM"
							hue="white"
							lit={state.sim}
							disabled={state.phase !== "boot"}
							onPress={() => void store.startSimulation()}
						/>
						<PushButton
							legend="EJECT"
							hue="red"
							disabled={state.phase !== "ready"}
							onPress={() => store.eject()}
						/>
					</Panel>
					<Panel title="TIMING" className="timing">
						<Clock />
					</Panel>
					<div className="alarm">
						<PushButton
							className="pb--alarm"
							legend={"MASTER\nALARM"}
							hue="red"
							lit={state.alarm !== null}
							blink={state.alarm !== null}
							pressed={pressed === "ack"}
							onPress={() => store.acknowledge()}
						/>
					</div>
				</header>

				<div className="bay">
					<div className="crt">
						<div
							className={cx("crt__glass", degaussing && "is-degaussing")}
							style={tubeStyle}
							onClick={() =>
								tube.current?.querySelector<HTMLElement>(".prompt input, .prompt textarea")?.focus()
							}
						>
							<pre className="crt__burn" aria-hidden="true">
								{BOOT_LINES.join("\n")}
							</pre>
							<div className="crt__tube">
								<div
									className={cx(
										"crt__roll",
										roll && "is-rolling",
										roll?.reverse && "is-rolling--up",
									)}
								>
									<Picture state={state} store={store} tube={tube} />
									{roll && <Picture state={state} store={store} ghost />}
								</div>
							</div>
						</div>
						<span className="crt__badge">CRT-1</span>
					</div>

					<div className="utility">
						<Panel title="TAPE UNIT 1" className="utility__tape">
							<TapeDrive running={state.pending > 0} />
						</Panel>
						<Panel title="SCOPE: WORK REMAINING" className="utility__scope">
							<Scope reading={scopeReading(state, now.getTime())} />
						</Panel>
						<Panel title="TUBE" className="utility__tube">
							<Rotary
								label="Phosphor"
								positions={PHOSPHOR_LEGENDS}
								index={PHOSPHORS.indexOf(prefs.phosphor)}
								sweep={150}
								onSelect={(i) => setPrefs({ ...prefs, phosphor: PHOSPHORS[i] ?? "green" })}
							/>
							<Knob
								label="BRIGHT"
								value={prefs.brightness}
								detent={KNOB_CENTRE}
								onChange={(brightness) => setPrefs({ ...prefs, brightness })}
							/>
							<Knob label="V-HOLD" value={vhold} detent={KNOB_CENTRE} onChange={setVhold} />
							<PushButton
								className="pb--degauss"
								legend="DEGAUSS"
								hue="amber"
								lit={degaussing}
								disabled={degaussing}
								onPress={degauss}
							/>
						</Panel>
						<Panel title="CONSOLE" className="utility__switches">
							<Toggle
								label="AUDIO"
								on={prefs.audio}
								onToggle={() => setPrefs({ ...prefs, audio: !prefs.audio })}
							/>
							<Toggle
								label="HOUSING"
								on={!prefs.deepSpace}
								onLabel="GROUND"
								offLabel="DEEP"
								onToggle={() => setPrefs({ ...prefs, deepSpace: !prefs.deepSpace })}
							/>
							<Toggle
								label="SYNC"
								on={prefs.autoSync}
								onLabel="AUTO"
								offLabel="MAN"
								onToggle={() => setPrefs({ ...prefs, autoSync: !prefs.autoSync })}
							/>
						</Panel>
					</div>
				</div>

				<div className="deck">
					<Panel title="CHANNEL SELECT" className="channels">
						{button("mywork", "MY\nWORK", "white", { hint: "M", lit: channel === "mywork" })}
						{button("iterations", "ITERATIONS", "white", {
							hint: "I",
							lit: channel === "iterations",
						})}
						{button("epics", "EPICS", "white", { hint: "E", lit: channel === "epics" })}
						{button("search", "SEARCH", "white", { hint: "/", lit: channel === "search" })}
						{button("new", "NEW\nSTORY", "green", { hint: "N", lit: top?.kind === "new" })}
					</Panel>

					<Panel title="READOUTS" className="readouts">
						<SegDisplay
							label="STORY NO."
							cells={7}
							value={state.keypad || (story ? String(story.id) : "")}
							blink={state.keypad !== ""}
						/>
						<SegDisplay
							label="POINTS"
							cells={2}
							hue="green"
							value={story?.estimate != null ? String(story.estimate) : story ? "--" : ""}
						/>
						<SegDisplay
							label="QUEUE"
							cells={3}
							hue="green"
							value={queue === null ? "" : String(queue)}
						/>
						<Gauge value={progressOf(state)} label="PROGRESS" />
					</Panel>

					<Panel
						title={`WORKFLOW STATE: ${(workflow?.name ?? "NONE").toUpperCase()}`}
						className="workflow"
					>
						<div
							className={cx("workflow__states", states.length <= 6 && "workflow__states--single")}
							style={{
								gridTemplateColumns: `repeat(${states.length > 6 ? Math.ceil(states.length / 2) : Math.max(states.length, 1)}, 1fr)`,
							}}
						>
							{states.map((s) => (
								<PushButton
									key={s.id}
									className="pb--state"
									legend={s.name.toUpperCase()}
									hue={STATE_HUE[s.type]}
									lit={s.id === story?.workflow_state_id}
									disabled={!story}
									onPress={() => void store.setWorkflowState(s.id)}
								/>
							))}
						</div>
					</Panel>

					<Panel title="STORY CONTROL" className="controls">
						{button("back", "BACK", "white", { hint: "ESC" })}
						{button("open", composing ? "XMIT" : "OPEN", "white", { hint: "RET", lit: composing })}
						{button("retreat", "◀ PREV\nSTATE", "amber", { hint: "[", disabled: !story })}
						{button("advance", "NEXT ▶\nSTATE", "amber", { hint: "]", disabled: !story })}
						{button("assign", "ASSIGN\nME", "blue", { hint: "T", lit: mine, disabled: !story })}
						{button("comment", "COMMENT", "white", {
							hint: "C",
							disabled: !story,
							lit: top?.kind === "comment",
						})}
						{button("resync", "RESYNC", "green", { hint: "R", disabled: !ready })}
						{button("ext", "EXT\nVIEW", "white", { hint: "O", disabled: !externalUrl(state) })}
					</Panel>

					<div className="deck__bottom">
						<Panel title="ESTIMATE" className="estimate">
							<Rotary
								label="Estimate"
								positions={["NIL", ...scale.map(String)]}
								index={estimateIndex}
								disabled={!story}
								onSelect={(i) => void store.setEstimate(i === 0 ? null : (scale[i - 1] ?? null))}
							/>
						</Panel>
						<Panel title="AMEND" className="amend">
							{button("rename", "TITLE", "white", {
								hint: "W",
								disabled: !story,
								lit: top?.kind === "edit" && top.field === "name",
							})}
							{button("describe", "DESCR", "white", {
								hint: "D",
								disabled: !story,
								lit: top?.kind === "edit" && top.field === "description",
							})}
							{button("labels", "LABELS", "white", {
								hint: "L",
								disabled: !story,
								lit: top?.kind === "labels",
							})}
						</Panel>
						<Panel title="STORY RECALL" className="keypad">
							<p className="keypad__note">KEY A NUMBER, THEN ENTR</p>
							<div className="keypad__keys">
								{KEYPAD.map((key) => (
									<Keycap
										key={key}
										legend={key}
										pressed={pressed === `key:${key}`}
										onPress={() => store.keypad(key)}
									/>
								))}
							</div>
						</Panel>
					</div>
				</div>
			</div>
		</div>
	);
}
