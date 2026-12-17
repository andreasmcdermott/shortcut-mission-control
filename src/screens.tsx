import { Fragment, type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Epic, Iteration, PullRequest, Story, StorySlim, StoryType } from "./api/types.ts";
import { callsign, GROUP_HEADING, meter, percent, stamp } from "./format.ts";
import { cx } from "./hardware.tsx";
import { parseMarkdown, plainInline } from "./markdown.ts";
import {
	type ConsoleState,
	type ConsoleStore,
	labelSuggestions,
	linkedStories,
	type Loadable,
	peekStory,
	type Screen,
	type Source,
	sourceKey,
	workflowOf,
} from "./store.ts";

type ScreenProps = { state: ConsoleState; store: ConsoleStore };

const TYPE_GLYPH: Record<StoryType, string> = { feature: "F", bug: "B", chore: "C" };

function useScrollToSelection(cursor: number) {
	const ref = useRef<HTMLDivElement>(null);
	useEffect(() => {
		ref.current?.scrollIntoView({ block: "nearest" });
	}, [cursor]);
	return ref;
}

function Rule(props: { children?: ReactNode }) {
	return (
		<div className="rule">
			{props.children && <span>{props.children}</span>}
			<i />
		</div>
	);
}

function ListStatus<T>(props: { list: Loadable<T> | null | undefined; empty: string }) {
	const { list, empty } = props;
	if (!list || (list.status === "loading" && list.items.length === 0)) {
		return <p className="blink">RECEIVING TELEMETRY...</p>;
	}
	if (list.status === "error") return <p>NO DATA. PRESS RESYNC TO RETRY.</p>;
	if (list.items.length === 0) return <p>{empty}</p>;
	return null;
}

function ownersOf(state: ConsoleState, story: StorySlim): string {
	const [first, ...rest] = story.owner_ids;
	if (!first) return "UNCREWED";
	const name = callsign(state.members[first]?.profile.name ?? "");
	return rest.length > 0 ? `${name} +${rest.length}` : name;
}

function stateName(state: ConsoleState, story: StorySlim): string {
	return (
		workflowOf(state, story)?.states.find((s) => s.id === story.workflow_state_id)?.name ?? "?"
	);
}

function sourceTitle(source: Source): string {
	switch (source.type) {
		case "mywork":
			return "MY WORK";
		case "search":
			return `SEARCH: ${source.query}`;
		case "iteration":
			return `ITERATION: ${source.name}`;
		case "epic":
			return `EPIC: ${source.name}`;
	}
}

function StoriesScreen(props: ScreenProps & { screen: Extract<Screen, { kind: "stories" }> }) {
	const { state, store, screen } = props;
	const list = state.lists[sourceKey(screen.source)];
	const selected = useScrollToSelection(screen.cursor);
	const items = list?.items ?? [];
	const typeOf = (story: StorySlim) =>
		workflowOf(state, story)?.states.find((s) => s.id === story.workflow_state_id)?.type ??
		"unstarted";

	return (
		<>
			<h1 className="title">
				{sourceTitle(screen.source)}
				<span className="title__count">
					{list?.status === "ready" ? `${items.length}${list.more ? "+" : ""} STORIES` : ""}
				</span>
			</h1>
			<div className="row row--story row--head">
				<span />
				<span>STORY</span>
				<span>T</span>
				<span>STATE</span>
				<span>PT</span>
				<span>TITLE</span>
				<span>CREW</span>
			</div>
			<ListStatus list={list} empty="NOTHING ON THE BOARD." />
			<div role="listbox" aria-label={sourceTitle(screen.source)}>
				{items.map((story, i) => {
					const type = typeOf(story);
					const previous = items[i - 1];
					const isSelected = i === screen.cursor;
					return (
						<Fragment key={story.id}>
							{(!previous || typeOf(previous) !== type) && <Rule>{GROUP_HEADING[type]}</Rule>}
							<div
								ref={isSelected ? selected : undefined}
								role="option"
								aria-selected={isSelected}
								className={cx("row row--story", isSelected && "is-selected")}
								style={{ animationDelay: `${Math.min(i, 30) * 18}ms` }}
								onClick={() => store.select(i)}
								onDoubleClick={() => store.open()}
							>
								<span>{isSelected ? "▶" : ""}</span>
								<span>{story.id}</span>
								<span>{TYPE_GLYPH[story.story_type]}</span>
								<span>{stateName(state, story)}</span>
								<span>{story.estimate ?? "-"}</span>
								<span>
									{story.blocked && <b className="flag">BLOCKED</b>}
									{story.name}
								</span>
								<span>{ownersOf(state, story)}</span>
							</div>
						</Fragment>
					);
				})}
			</div>
			{list?.more && <p className="dim">MORE ON FILE THAN THE TUBE CAN HOLD. NARROW THE SEARCH.</p>}
		</>
	);
}

function EpicsScreen(props: ScreenProps & { cursor: number }) {
	const { state, store, cursor } = props;
	const selected = useScrollToSelection(cursor);
	const epics = state.epics;
	return (
		<>
			<h1 className="title">
				EPICS IN PROGRESS
				<span className="title__count">
					{epics?.status === "ready" ? `${epics.items.length}${epics.more ? "+" : ""} EPICS` : ""}
				</span>
			</h1>
			<div className="row row--epic row--head">
				<span />
				<span>EPIC</span>
				<span>COMPLETION</span>
				<span>PCT</span>
				<span>DONE</span>
			</div>
			<ListStatus list={epics} empty="NO EPICS IN PROGRESS FOR YOUR TEAMS." />
			<div role="listbox" aria-label="Epics">
				{(epics?.items ?? []).map((epic: Epic, i) => {
					const { num_stories_done: done, num_stories_total: total } = epic.stats;
					const isSelected = i === cursor;
					return (
						<div
							key={epic.id}
							ref={isSelected ? selected : undefined}
							role="option"
							aria-selected={isSelected}
							className={cx("row row--epic", isSelected && "is-selected")}
							style={{ animationDelay: `${Math.min(i, 30) * 18}ms` }}
							onClick={() => store.select(i)}
							onDoubleClick={() => store.open()}
						>
							<span>{isSelected ? "▶" : ""}</span>
							<span>{epic.name}</span>
							<span className="meter">{meter(done, total, 16)}</span>
							<span>{percent(done, total)}%</span>
							<span>
								{done}/{total}
							</span>
						</div>
					);
				})}
			</div>
		</>
	);
}

const ITERATION_STATUS: Record<Iteration["status"], string> = {
	started: "ACTIVE",
	unstarted: "NEXT",
	done: "FLOWN",
};

function IterationsScreen(props: ScreenProps & { cursor: number }) {
	const { state, store, cursor } = props;
	const selected = useScrollToSelection(cursor);
	const iterations = state.iterations;
	return (
		<>
			<h1 className="title">
				ITERATIONS
				<span className="title__count">
					{iterations?.status === "ready" && iterations.more ? "MOST RECENT SHOWN" : ""}
				</span>
			</h1>
			<div className="row row--iteration row--head">
				<span />
				<span>STATUS</span>
				<span>ITERATION</span>
				<span>WINDOW</span>
				<span>COMPLETION</span>
				<span>PCT</span>
			</div>
			<ListStatus list={iterations} empty="NO ITERATIONS ON FILE." />
			<div role="listbox" aria-label="Iterations">
				{(iterations?.items ?? []).map((iteration, i) => {
					const s = iteration.stats;
					const total =
						s.num_stories_done +
						s.num_stories_started +
						s.num_stories_unstarted +
						s.num_stories_backlog;
					const isSelected = i === cursor;
					return (
						<div
							key={iteration.id}
							ref={isSelected ? selected : undefined}
							role="option"
							aria-selected={isSelected}
							className={cx("row row--iteration", isSelected && "is-selected")}
							style={{ animationDelay: `${Math.min(i, 30) * 18}ms` }}
							onClick={() => store.select(i)}
							onDoubleClick={() => store.open()}
						>
							<span>{isSelected ? "▶" : ""}</span>
							<span>{ITERATION_STATUS[iteration.status]}</span>
							<span>{iteration.name}</span>
							<span>
								{iteration.start_date.slice(5)}/{iteration.end_date.slice(5)}
							</span>
							<span className="meter">{meter(s.num_stories_done, total, 12)}</span>
							<span>{percent(s.num_stories_done, total)}%</span>
						</div>
					);
				})}
			</div>
		</>
	);
}

function Field(props: { label: string; children: ReactNode }) {
	return (
		<>
			<dt>{props.label}</dt>
			<dd>{props.children}</dd>
		</>
	);
}

function Description(props: { source: string }) {
	const blocks = parseMarkdown(props.source);
	if (blocks.length === 0) return <p className="dim">NO DESCRIPTION ON FILE.</p>;
	return (
		<div className="prose">
			{blocks.map((block, i) => {
				switch (block.kind) {
					case "heading":
						return <h3 key={i}>{block.text}</h3>;
					case "paragraph":
						return <p key={i}>{block.text}</p>;
					case "quote":
						return <blockquote key={i}>{block.text}</blockquote>;
					case "bullet":
						return (
							<p key={i} className="bullet" style={{ marginLeft: `${block.depth * 2}ch` }}>
								{block.text}
							</p>
						);
					case "code":
						return <pre key={i}>{block.text}</pre>;
					case "rule":
						return <Rule key={i} />;
				}
			})}
		</div>
	);
}

function pullRequestStatus(pr: PullRequest): string {
	if (pr.merged) return "MERGED";
	if (pr.closed) return "CLOSED";
	return pr.draft ? "DRAFT" : "OPEN";
}

function StoryScreen(props: ScreenProps & { id: number }) {
	const { state, store, id } = props;
	const story = peekStory(state, id);
	if (!story) return <p className="blink">RETRIEVING STORY {id} FROM DRUM STORAGE...</p>;

	const full: Story | undefined = state.stories[id];
	const epic = story.epic_id === null ? null : state.epicNames[story.epic_id];
	const iteration = story.iteration_id === null ? null : state.iterationNames[story.iteration_id];
	const team = state.groups.find((g) => g.id === story.group_id);
	const owners = story.owner_ids.map((owner) => callsign(state.members[owner]?.profile.name ?? ""));
	const links = linkedStories(state, story);
	const comments = full?.comments.filter((c) => !c.deleted && c.text) ?? [];
	const tasks = full?.tasks.toSorted((a, b) => a.position - b.position) ?? [];

	return (
		<>
			<p className="story__ident">
				<b className="inverse">SC-{story.id}</b>
				<span>{story.story_type.toUpperCase()}</span>
				<span>{stateName(state, story)}</span>
				{story.blocked && <b className="flag blink">BLOCKED</b>}
				{story.blocker && <b className="flag">BLOCKER</b>}
			</p>
			<h1 className="story__name">{story.name}</h1>
			<dl className="fields">
				<Field label="CREW">{owners.length > 0 ? owners.join(", ") : "UNCREWED"}</Field>
				<Field label="POINTS">{story.estimate ?? "NOT ESTIMATED"}</Field>
				<Field label="TEAM">{team?.name ?? "-"}</Field>
				<Field label="EPIC">{epic ?? (story.epic_id ? `NO. ${story.epic_id}` : "-")}</Field>
				<Field label="ITERATION">
					{iteration ?? (story.iteration_id ? `NO. ${story.iteration_id}` : "-")}
				</Field>
				<Field label="DEADLINE">{story.deadline ? stamp(story.deadline) : "-"}</Field>
				<Field label="LABELS">
					{story.labels.length > 0 ? story.labels.map((l) => l.name).join(", ") : "-"}
				</Field>
				<Field label="UPDATED">{stamp(story.updated_at)}</Field>
			</dl>

			{links.length > 0 && (
				<>
					<Rule>LINKS</Rule>
					{links.map((link) => (
						<button
							key={`${link.relation}:${link.id}`}
							type="button"
							className="link-row link-row--story"
							onClick={() => void store.openStory(link.id)}
						>
							<span>{link.relation}</span>
							<span>{link.id}</span>
							<span>{link.story ? stateName(state, link.story) : ""}</span>
							<span>{link.story?.name ?? "RETRIEVING..."}</span>
						</button>
					))}
				</>
			)}

			<Rule>DESCRIPTION</Rule>
			{full ? (
				<Description source={full.description} />
			) : (
				<p className="blink">RECEIVING TELEMETRY...</p>
			)}

			{tasks.length > 0 && (
				<>
					<Rule>
						CHECKLIST {tasks.filter((t) => t.complete).length}/{tasks.length}
					</Rule>
					{tasks.map((task, i) => (
						<button
							key={task.id}
							type="button"
							className="task"
							aria-pressed={task.complete}
							onClick={() => void store.toggleTask(task.id)}
						>
							<span>{task.complete ? "[X]" : "[ ]"}</span>
							<span>{String(i + 1).padStart(2, "0")}</span>
							<span>{plainInline(task.description)}</span>
						</button>
					))}
				</>
			)}

			{full && (full.pull_requests.length > 0 || full.branches.length > 0) && (
				<>
					<Rule>CODE</Rule>
					{full.pull_requests.map((pr) => (
						<a
							key={pr.id}
							className="link-row link-row--code"
							href={pr.url}
							target="_blank"
							rel="noreferrer"
						>
							<span>PR {pr.number}</span>
							<span>{pullRequestStatus(pr)}</span>
							<span>{pr.title}</span>
						</a>
					))}
					{full.branches.map((branch) => (
						<a
							key={branch.id}
							className="link-row link-row--code"
							href={branch.url}
							target="_blank"
							rel="noreferrer"
						>
							<span>BRANCH</span>
							<span />
							<span className="verbatim">{branch.name}</span>
						</a>
					))}
				</>
			)}

			{full && (
				<>
					<Rule>COMMS LOG ({comments.length})</Rule>
					{comments.length === 0 && <p className="dim">NO TRAFFIC.</p>}
					{comments.map((comment) => (
						<div key={comment.id} className="comment">
							<p className="comment__head">
								<span>{stamp(comment.created_at)}</span>
								<b>
									{callsign(
										(comment.author_id && state.members[comment.author_id]?.profile.name) || "",
									)}
								</b>
							</p>
							<Description source={comment.text ?? ""} />
						</div>
					))}
				</>
			)}
		</>
	);
}

/** Refocuses the prompt whenever the screen is clicked, as a terminal would. */
function usePromptFocus<T extends HTMLElement>() {
	const ref = useRef<T>(null);
	useEffect(() => {
		const el = ref.current;
		el?.focus();
		if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
			el.setSelectionRange(el.value.length, el.value.length);
		}
	}, []);
	return ref;
}

/** While the alarm is up, Return and Esc in a prompt reset it instead of acting on the prompt. */
function acknowledgeFromPrompt(store: ConsoleStore, event: KeyboardEvent): boolean {
	if (!store.getState().alarm || (event.key !== "Enter" && event.key !== "Escape")) return false;
	event.preventDefault();
	store.acknowledge();
	return true;
}

/**
 * Key handling shared by every prompt. `newline` says how a multi-line prompt breaks a line:
 * "shift" keeps plain Return for transmitting, "plain" needs Ctrl or Cmd held to transmit.
 */
function promptKeys(store: ConsoleStore, options: { newline?: "shift" | "plain" } = {}) {
	return (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
		if (acknowledgeFromPrompt(store, event)) return;
		if (event.key === "Escape") {
			event.preventDefault();
			store.back();
		} else if (event.key === "Enter") {
			const transmits =
				options.newline === "plain"
					? event.metaKey || event.ctrlKey
					: !(options.newline === "shift" && event.shiftKey);
			if (!transmits) return;
			event.preventDefault();
			void store.transmit();
		}
	};
}

function SearchScreen(props: ScreenProps & { query: string }) {
	const { store, query } = props;
	const ref = usePromptFocus<HTMLInputElement>();
	return (
		<>
			<h1 className="title">STORY SEARCH</h1>
			<p>ENTER A QUERY AND PRESS RETURN. SHORTCUT SEARCH OPERATORS APPLY:</p>
			<pre className="dim">
				{"  owner:name     type:bug       is:started    team:name\n"}
				{"  label:name     epic:name      state:name    !is:done"}
			</pre>
			<label className="prompt">
				<span>QUERY &gt;</span>
				<input
					ref={ref}
					value={query}
					spellCheck={false}
					autoComplete="off"
					onChange={(e) => store.edit({ query: e.target.value })}
					onKeyDown={promptKeys(store)}
				/>
			</label>
		</>
	);
}

function CommentScreen(props: ScreenProps & { storyId: number; text: string }) {
	const { state, store, storyId, text } = props;
	const ref = usePromptFocus<HTMLTextAreaElement>();
	const story = peekStory(state, storyId);
	return (
		<>
			<h1 className="title">TRANSMIT COMMENT</h1>
			<p className="story__ident">
				<b className="inverse">SC-{storyId}</b>
				<span>{story?.name}</span>
			</p>
			<Rule>MESSAGE</Rule>
			<label className="prompt prompt--block">
				<span>&gt;</span>
				<textarea
					ref={ref}
					value={text}
					rows={8}
					onChange={(e) => store.edit({ text: e.target.value })}
					onKeyDown={promptKeys(store, { newline: "shift" })}
				/>
			</label>
			<p className="dim">RETURN TRANSMITS. SHIFT+RETURN STARTS A NEW LINE. ESC ABORTS.</p>
		</>
	);
}

function EditScreen(props: ScreenProps & { screen: Extract<Screen, { kind: "edit" }> }) {
	const { store, screen } = props;
	const titleRef = usePromptFocus<HTMLInputElement>();
	const bodyRef = usePromptFocus<HTMLTextAreaElement>();
	return (
		<>
			<h1 className="title">
				{screen.field === "name" ? "AMEND STORY TITLE" : "AMEND STORY DESCRIPTION"}
			</h1>
			<p className="story__ident">
				<b className="inverse">SC-{screen.storyId}</b>
			</p>
			{screen.field === "name" ? (
				<label className="prompt">
					<span>TITLE &gt;</span>
					<input
						ref={titleRef}
						value={screen.text}
						autoComplete="off"
						onChange={(e) => store.edit({ text: e.target.value })}
						onKeyDown={promptKeys(store)}
					/>
				</label>
			) : (
				<>
					<Rule>MARKDOWN SOURCE</Rule>
					<label className="prompt prompt--block">
						<span>&gt;</span>
						<textarea
							ref={bodyRef}
							value={screen.text}
							rows={Math.max(12, screen.text.split("\n").length + 2)}
							spellCheck={false}
							onChange={(e) => store.edit({ text: e.target.value })}
							onKeyDown={promptKeys(store, { newline: "plain" })}
						/>
					</label>
					<p className="dim">CTRL+RETURN TRANSMITS. ESC ABORTS AND DISCARDS YOUR CHANGES.</p>
				</>
			)}
		</>
	);
}

function LabelsScreen(props: ScreenProps & { screen: Extract<Screen, { kind: "labels" }> }) {
	const { state, store, screen } = props;
	const ref = usePromptFocus<HTMLInputElement>();
	const story = peekStory(state, screen.storyId);
	const suggestions = labelSuggestions(state, screen.text);
	const submit = promptKeys(store);
	const toggle = (name: string) => {
		store.edit({ text: name });
		void store.transmit();
	};
	return (
		<>
			<h1 className="title">STORY LABELS</h1>
			<p className="story__ident">
				<b className="inverse">SC-{screen.storyId}</b>
				<span>{story?.name}</span>
			</p>
			<Rule>ON THIS STORY</Rule>
			<p className="chips">
				{story && story.labels.length > 0 ? (
					story.labels.map((label) => (
						<button
							key={label.id}
							type="button"
							className="choice"
							onClick={() => toggle(label.name)}
						>
							{label.name}
						</button>
					))
				) : (
					<span className="dim">NONE</span>
				)}
			</p>
			<label className="prompt">
				<span>LABEL &gt;</span>
				<input
					ref={ref}
					value={screen.text}
					autoComplete="off"
					spellCheck={false}
					onChange={(e) => store.edit({ text: e.target.value })}
					onKeyDown={(event) => {
						if (event.key === "Tab") {
							event.preventDefault();
							store.completeLabel();
						} else submit(event);
					}}
				/>
			</label>
			{suggestions.length > 0 && (
				<p className="chips">
					<span className="dim">ON FILE:</span>
					{suggestions.map((name) => (
						<button key={name} type="button" className="choice" onClick={() => toggle(name)}>
							{name}
						</button>
					))}
				</p>
			)}
			<p className="dim">
				RETURN ADDS THE LABEL, OR REMOVES IT IF THE STORY ALREADY HAS IT. TAB COMPLETES FROM THE
				LABELS ON FILE. ESC WHEN DONE.
			</p>
		</>
	);
}

const STORY_TYPES: StoryType[] = ["feature", "bug", "chore"];

function NewStoryScreen(props: ScreenProps & { screen: Extract<Screen, { kind: "new" }> }) {
	const { state, store, screen } = props;
	const ref = usePromptFocus<HTMLInputElement>();
	const team = state.groups.find((g) => g.id === screen.groupId);
	const submit = promptKeys(store);
	const cycleType = () => {
		const next = STORY_TYPES[(STORY_TYPES.indexOf(screen.storyType) + 1) % STORY_TYPES.length];
		if (next) store.edit({ storyType: next });
	};
	return (
		<>
			<h1 className="title">FILE NEW STORY</h1>
			<label className="prompt">
				<span>TITLE &gt;</span>
				<input
					ref={ref}
					value={screen.name}
					autoComplete="off"
					onChange={(e) => store.edit({ name: e.target.value })}
					onKeyDown={(event) => {
						if (event.key === "Tab") {
							event.preventDefault();
							if (event.shiftKey) store.cycleTeam();
							else cycleType();
						} else submit(event);
					}}
				/>
			</label>
			<dl className="fields fields--single">
				<Field label="TYPE">
					{STORY_TYPES.map((type) => (
						<button
							key={type}
							type="button"
							className={cx("choice", type === screen.storyType && "inverse")}
							onClick={() => store.edit({ storyType: type })}
						>
							{type.toUpperCase()}
						</button>
					))}
				</Field>
				<Field label="TEAM">
					<button type="button" className="choice" onClick={() => store.cycleTeam()}>
						{team?.name ?? "NO TEAM"}
					</button>
				</Field>
				<Field label="CREW">{callsign(state.me?.name ?? "")}</Field>
			</dl>
			<p className="dim">
				RETURN FILES THE STORY IN THE TEAM'S DEFAULT STATE. TAB CHANGES TYPE. SHIFT+TAB CHANGES
				TEAM. ESC ABORTS.
			</p>
		</>
	);
}

export const BOOT_LINES = [
	"SHORTCUT SC-69 MISSION CONSOLE",
	"STORY GUIDANCE AND TRACKING SYSTEM   REV 3",
	"",
	"CORE MEMORY ........................ 64K OK",
	"DRUM STORAGE ....................... OK",
	"DEFLECTION YOKE .................... OK",
	"UPLINK ............................. STANDBY",
	"",
];

function BootScreen(props: ScreenProps) {
	const { store } = props;
	const [key, setKey] = useState("");
	const ref = usePromptFocus<HTMLInputElement>();
	return (
		<div className="boot">
			{BOOT_LINES.map((line, i) => (
				<p key={i} className="boot__line" style={{ animationDelay: `${i * 140}ms` }}>
					{line || " "}
				</p>
			))}
			<div className="boot__line" style={{ animationDelay: `${BOOT_LINES.length * 140}ms` }}>
				<p>INSERT ACCESS KEY (A SHORTCUT API TOKEN) AND PRESS RETURN.</p>
				<label className="prompt">
					<span>KEY &gt;</span>
					<input
						ref={ref}
						type="password"
						value={key}
						autoComplete="off"
						spellCheck={false}
						onChange={(e) => setKey(e.target.value)}
						onKeyDown={(e) => {
							if (acknowledgeFromPrompt(store, e)) return;
							if (e.key === "Enter") void store.insertKey(key);
						}}
					/>
				</label>
				<p className="dim">
					THE KEY IS KEPT IN THIS BROWSER AND SENT ONLY TO THE SHORTCUT API THROUGH THE LOCAL RELAY.
				</p>
				<p>
					NO KEY?{" "}
					<button type="button" className="choice" onClick={() => void store.startSimulation()}>
						RUN THE SIMULATION
					</button>
				</p>
			</div>
		</div>
	);
}

function ConnectingScreen(props: ScreenProps) {
	const { state } = props;
	return (
		<div className="boot">
			<p>{state.sim ? "LOADING SIMULATION TAPE" : "ACQUIRING UPLINK"}</p>
			<p> </p>
			{state.bootSteps.map((step) => (
				<p key={step.label}>
					{step.label} {".".repeat(36 - step.label.length)}{" "}
					{step.done ? "OK" : <span className="blink">STAND BY</span>}
				</p>
			))}
		</div>
	);
}

/** Identifies the current screen so the tube can replay its draw-in animation on change. */
export function screenKey(state: ConsoleState): string {
	const top = state.stack.at(-1);
	if (state.phase !== "ready" || !top) return state.phase;
	if (top.kind === "stories") return `stories:${sourceKey(top.source)}`;
	if (top.kind === "story") return `story:${top.id}`;
	return top.kind;
}

export function ScreenContent(props: ScreenProps) {
	const { state, store } = props;
	if (state.phase === "boot") return <BootScreen {...props} />;
	if (state.phase === "connecting") return <ConnectingScreen {...props} />;
	const top = state.stack.at(-1);
	if (!top) return null;
	switch (top.kind) {
		case "stories":
			return <StoriesScreen state={state} store={store} screen={top} />;
		case "epics":
			return <EpicsScreen state={state} store={store} cursor={top.cursor} />;
		case "iterations":
			return <IterationsScreen state={state} store={store} cursor={top.cursor} />;
		case "story":
			return <StoryScreen state={state} store={store} id={top.id} />;
		case "search":
			return <SearchScreen state={state} store={store} query={top.query} />;
		case "comment":
			return <CommentScreen state={state} store={store} storyId={top.storyId} text={top.text} />;
		case "new":
			return <NewStoryScreen state={state} store={store} screen={top} />;
		case "edit":
			return <EditScreen state={state} store={store} screen={top} />;
		case "labels":
			return <LabelsScreen state={state} store={store} screen={top} />;
	}
}

export function hintLine(state: ConsoleState): string {
	if (state.alarm) return "PRESS MASTER ALARM TO RESET";
	if (state.phase !== "ready") return "";
	const top = state.stack.at(-1);
	switch (top?.kind) {
		case "stories":
			return "↑↓ SELECT  RETURN OPEN  [ ] STATE  T ASSIGN  C COMMENT  W TITLE  L LABELS  ESC BACK";
		case "epics":
		case "iterations":
			return "↑↓ SELECT   RETURN OPEN   R RESYNC   O VIEW IN SHORTCUT";
		case "story":
			return "↑↓ SCROLL  [ ] STATE  T ASSIGN  C COMMENT  W TITLE  D DESCRIPTION  L LABELS  ESC BACK";
		case "search":
		case "comment":
		case "new":
			return "RETURN TRANSMIT   ESC ABORT";
		case "edit":
			return top.field === "name"
				? "RETURN TRANSMIT   ESC ABORT"
				: "CTRL+RETURN TRANSMIT   RETURN NEW LINE   ESC ABORT";
		case "labels":
			return "RETURN ADD OR REMOVE   TAB COMPLETE   ESC DONE";
		case undefined:
			return "";
	}
}
