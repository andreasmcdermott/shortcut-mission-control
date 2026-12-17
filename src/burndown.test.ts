import { expect, test } from "bun:test";
import type { StorySlim } from "./api/types.ts";
import { epicTrace, iterationTrace } from "./burndown.ts";

const story = (created_at: string, completed_at: string | null = null) =>
	({ created_at, completed_at }) as StorySlim;

const at = (iso: string) => Date.parse(iso);

test("an iteration steps down as stories are completed, up to the present", () => {
	const trace = iterationTrace(
		[
			story("2026-11-20T00:00:00Z", "2026-12-03T00:00:00Z"),
			story("2026-11-20T00:00:00Z", "2026-12-06T00:00:00Z"),
			story("2026-11-20T00:00:00Z"),
			story("2026-11-20T00:00:00Z"),
		],
		{ start_date: "2026-12-01", end_date: "2026-12-10" },
		at("2026-12-06T00:00:00Z"),
	);

	expect(trace.points).toEqual([
		{ x: 0, y: 1 },
		{ x: 0.2, y: 1 },
		{ x: 0.2, y: 0.75 },
		{ x: 0.5, y: 0.75 },
		{ x: 0.5, y: 0.5 },
		{ x: 0.5, y: 0.5 },
	]);
	expect(trace).toMatchObject({ nowX: 0.5, remaining: 2, peak: 4, ideal: true });
});

test("work finished before the iteration began is already burned at the start", () => {
	const trace = iterationTrace(
		[story("2026-11-01T00:00:00Z", "2026-11-25T00:00:00Z"), story("2026-11-01T00:00:00Z")],
		{ start_date: "2026-12-01", end_date: "2026-12-10" },
		at("2026-12-02T00:00:00Z"),
	);

	expect(trace.points[0]).toEqual({ x: 0, y: 0.5 });
	expect(trace).toMatchObject({ remaining: 1, peak: 2 });
});

test("an iteration that has not started is a flat line at the start", () => {
	const trace = iterationTrace(
		[story("2026-11-01T00:00:00Z"), story("2026-11-01T00:00:00Z")],
		{ start_date: "2026-12-01", end_date: "2026-12-10" },
		at("2026-11-15T00:00:00Z"),
	);

	expect(trace.points).toEqual([
		{ x: 0, y: 1 },
		{ x: 0, y: 1 },
	]);
	expect(trace.nowX).toBe(0);
});

test("a finished iteration ignores completions after its last day", () => {
	const trace = iterationTrace(
		[story("2026-11-01T00:00:00Z", "2026-12-20T00:00:00Z"), story("2026-11-01T00:00:00Z")],
		{ start_date: "2026-12-01", end_date: "2026-12-10" },
		at("2026-12-30T00:00:00Z"),
	);

	expect(trace).toMatchObject({ nowX: 1, remaining: 2 });
});

test("an epic rises when stories are added and falls when they are completed", () => {
	const trace = epicTrace(
		[
			story("2026-12-01T00:00:00Z", "2026-12-06T00:00:00Z"),
			story("2026-12-01T00:00:00Z"),
			story("2026-12-03T12:00:00Z"),
		],
		at("2026-12-11T00:00:00Z"),
	);

	expect(trace?.points.map((p) => [p.x, Number(p.y.toFixed(3))])).toEqual([
		[0, 0],
		[0, 0],
		[0, 0.333],
		[0, 0.333],
		[0, 0.667],
		[0.25, 0.667],
		[0.25, 1],
		[0.5, 1],
		[0.5, 0.667],
		[1, 0.667],
	]);
	expect(trace).toMatchObject({ nowX: 1, remaining: 2, peak: 3, ideal: false });
});

test("an epic with no stories has no trace", () => {
	expect(epicTrace([], at("2026-12-11T00:00:00Z"))).toBeNull();
});
