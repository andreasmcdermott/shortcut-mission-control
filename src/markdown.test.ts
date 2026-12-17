import { expect, test } from "bun:test";
import { parseMarkdown, plainInline } from "./markdown.ts";

test("flattens inline markup to plain text", () => {
	expect(plainInline("the **latest** `GET 075:30` and *soon*")).toBe(
		"the latest GET 075:30 and soon",
	);
	expect(plainInline("see the [trajectory memo](https://example.com/memo)")).toBe(
		"see the trajectory memo",
	);
	expect(plainInline("[@margo](shortcutapp://members/abc) go")).toBe("@margo go");
	expect(plainInline("![burn chart](https://example.com/a.png)")).toBe("[IMAGE: burn chart]");
});

test("leaves snake_case and arithmetic alone", () => {
	expect(plainInline("set workflow_state_id to 2 * 3 * 4")).toBe(
		"set workflow_state_id to 2 * 3 * 4",
	);
});

test("splits a description into blocks", () => {
	const blocks = parseMarkdown(
		[
			"The window is stale,",
			"so recompute it.",
			"",
			"## Acceptance",
			"- Residuals under **0.3 m/s**",
			"  - Checked twice",
			"1. Read the pad",
			"- [x] Vector pulled",
			"",
			"> Flight is go.",
			"",
			"---",
			"```",
			"V37 N62",
			"  ENTR",
			"```",
		].join("\n"),
	);

	expect(blocks).toEqual([
		{ kind: "paragraph", text: "The window is stale, so recompute it." },
		{ kind: "heading", text: "Acceptance" },
		{ kind: "bullet", text: "Residuals under 0.3 m/s", depth: 0 },
		{ kind: "bullet", text: "Checked twice", depth: 1 },
		{ kind: "bullet", text: "Read the pad", depth: 0 },
		{ kind: "bullet", text: "[X] Vector pulled", depth: 0 },
		{ kind: "quote", text: "Flight is go." },
		{ kind: "rule" },
		{ kind: "code", text: "V37 N62\n  ENTR" },
	]);
});

test("an empty description has no blocks", () => {
	expect(parseMarkdown("")).toEqual([]);
	expect(parseMarkdown("\n\n")).toEqual([]);
});
