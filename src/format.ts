import type { StateType, StorySlim, WorkflowState } from "./api/types.ts";

/** "Margo Halloran" reads as "M.HALLORAN" on the tube. */
export function callsign(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	const last = parts.at(-1);
	const first = parts[0];
	if (!first || !last) return "UNKNOWN";
	return (parts.length === 1 ? first : `${first.charAt(0)}.${last}`).toUpperCase();
}

const two = (n: number) => String(n).padStart(2, "0");

/** A compact UTC timestamp: "12-16 14:02Z". */
export function stamp(iso: string): string {
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return "--";
	return `${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}Z`;
}

/** A block-character progress bar of `width` cells. */
export function meter(done: number, total: number, width: number): string {
	const filled = total > 0 ? Math.round((Math.min(done, total) / total) * width) : 0;
	return "█".repeat(filled) + "░".repeat(width - filled);
}

export function percent(done: number, total: number): number {
	return total > 0 ? Math.round((done / total) * 100) : 0;
}

const TYPE_RANK: Record<StateType, number> = { started: 0, unstarted: 1, backlog: 2, done: 3 };

/**
 * Orders stories the way a flight controller scans them: work in flight first, furthest along
 * at the top, then what is ready, then the backlog, with finished work at the bottom.
 */
export function arrange<T extends StorySlim>(
	stories: T[],
	states: ReadonlyMap<number, WorkflowState>,
): T[] {
	const rank = (story: T) => TYPE_RANK[states.get(story.workflow_state_id)?.type ?? "unstarted"];
	const position = (story: T) => states.get(story.workflow_state_id)?.position ?? 0;
	return stories.toSorted((a, b) => rank(a) - rank(b) || position(b) - position(a) || b.id - a.id);
}

export const GROUP_HEADING: Record<StateType, string> = {
	started: "IN FLIGHT",
	unstarted: "ON THE PAD",
	backlog: "BACKLOG",
	done: "SPLASHDOWN",
};
