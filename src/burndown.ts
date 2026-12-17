import type { StorySlim } from "./api/types.ts";

export type TracePoint = { x: number; y: number };

/**
 * Work remaining over time, ready to draw: `x` is the fraction of the time window elapsed and
 * `y` the fraction of the peak workload still open. The points form a staircase.
 */
export type Trace = {
	points: TracePoint[];
	/** How far through the window the present moment is, 0 to 1. */
	nowX: number;
	remaining: number;
	peak: number;
	/** Whether a straight line from full to empty is a fair yardstick for this trace. */
	ideal: boolean;
};

type Event = { at: number; delta: 1 | -1 };

const DAY = 86_400_000;

/** Builds the staircase. `scale` fixes the workload that counts as full height; else the peak does. */
function staircase(
	events: Event[],
	opening: number,
	window: { start: number; end: number; until: number },
	scale?: number,
) {
	const { start, end, until } = window;
	const span = Math.max(end - start, 1);
	const x = (at: number) => Math.min(1, Math.max(0, (at - start) / span));
	const steps = [{ x: 0, count: opening }];
	let count = opening;
	for (const event of events.toSorted((a, b) => a.at - b.at)) {
		if (event.at > until) break;
		steps.push({ x: x(event.at), count }, { x: x(event.at), count: count + event.delta });
		count += event.delta;
	}
	steps.push({ x: x(until), count });
	const peak = Math.max(1, scale ?? Math.max(...steps.map((step) => step.count)));
	return {
		points: steps.map((step) => ({ x: step.x, y: step.count / peak })),
		nowX: x(until),
		remaining: count,
		peak,
	};
}

/**
 * An iteration burns down from its full story count. The API does not say when a story joined
 * the iteration, so every story is treated as present from the first day.
 */
export function iterationTrace(
	stories: StorySlim[],
	window: { start_date: string; end_date: string },
	now: number,
): Trace {
	const start = Date.parse(`${window.start_date}T00:00:00Z`);
	const end = Date.parse(`${window.end_date}T00:00:00Z`) + DAY;
	const completions = stories.flatMap((story) =>
		story.completed_at ? [Date.parse(story.completed_at)] : [],
	);
	const doneBeforeStart = completions.filter((at) => at <= start).length;
	const events = completions.filter((at) => at > start).map((at): Event => ({ at, delta: -1 }));
	const until = Math.min(Math.max(now, start), end);
	const opening = stories.length - doneBeforeStart;
	return { ...staircase(events, opening, { start, end, until }, stories.length), ideal: true };
}

/**
 * An epic has no fixed window, so its trace runs from its first story to now: up a step when a
 * story is added, down a step when one is completed.
 */
export function epicTrace(stories: StorySlim[], now: number): Trace | null {
	if (stories.length === 0) return null;
	const events = stories.flatMap((story): Event[] => [
		{ at: Date.parse(story.created_at), delta: 1 },
		...(story.completed_at ? [{ at: Date.parse(story.completed_at), delta: -1 as const }] : []),
	]);
	const start = Math.min(...events.map((event) => event.at));
	return { ...staircase(events, 0, { start, end: now, until: now }), ideal: false };
}
