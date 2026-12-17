import { expect, test } from "bun:test";
import type { StorySlim, WorkflowState } from "./api/types.ts";
import { arrange, callsign, meter, percent, stamp } from "./format.ts";

test("callsign abbreviates a name to initial and surname", () => {
	expect(callsign("Margo Halloran")).toBe("M.HALLORAN");
	expect(callsign("  Ines  de la Varga ")).toBe("I.VARGA");
	expect(callsign("Cher")).toBe("CHER");
	expect(callsign("")).toBe("UNKNOWN");
});

test("stamp prints compact UTC", () => {
	expect(stamp("2026-12-16T14:02:55Z")).toBe("12-16 14:02Z");
	expect(stamp("2026-01-05T03:09:00+02:00")).toBe("01-05 01:09Z");
	expect(stamp("not a date")).toBe("--");
});

test("meter fills in proportion and never overflows", () => {
	expect(meter(1, 4, 8)).toBe("██░░░░░░");
	expect(meter(4, 4, 8)).toBe("████████");
	expect(meter(9, 4, 8)).toBe("████████");
	expect(meter(0, 0, 4)).toBe("░░░░");
});

test("percent of nothing is zero", () => {
	expect(percent(1, 3)).toBe(33);
	expect(percent(0, 0)).toBe(0);
});

test("arrange puts work in flight first, furthest along at the top", () => {
	const states = new Map<number, WorkflowState>([
		[1, { id: 1, name: "Backlog", type: "backlog", position: 0 }],
		[2, { id: 2, name: "Ready", type: "unstarted", position: 1 }],
		[3, { id: 3, name: "In Development", type: "started", position: 2 }],
		[4, { id: 4, name: "In Review", type: "started", position: 3 }],
		[5, { id: 5, name: "Done", type: "done", position: 4 }],
	]);
	const story = (id: number, workflow_state_id: number) => ({ id, workflow_state_id }) as StorySlim;

	const arranged = arrange(
		[story(10, 5), story(11, 1), story(12, 3), story(13, 2), story(14, 4), story(15, 3)],
		states,
	);

	expect(arranged.map((s) => s.id)).toEqual([14, 15, 12, 13, 11, 10]);
});
