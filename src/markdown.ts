export type Block =
	| { kind: "heading" | "paragraph" | "quote"; text: string }
	| { kind: "bullet"; text: string; depth: number }
	| { kind: "code"; text: string }
	| { kind: "rule" };

/** Flattens inline Markdown to what a character display can show. */
export function plainInline(text: string): string {
	return text
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt: string) => `[IMAGE${alt ? `: ${alt}` : ""}]`)
		.replace(/\[([^\]]+)\]\(([^)]*)\)/g, "$1")
		.replace(/(\*\*|__)(.+?)\1/g, "$2")
		.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1$2")
		.replace(/`([^`]+)`/g, "$1");
}

/**
 * A deliberately small Markdown reader: enough structure for a story description to scan well
 * on the tube, without trying to be a full renderer.
 */
export function parseMarkdown(source: string): Block[] {
	const blocks: Block[] = [];
	const lines = source.replace(/\r\n/g, "\n").split("\n");
	let paragraph: string[] = [];
	const flush = () => {
		if (paragraph.length > 0) {
			blocks.push({ kind: "paragraph", text: plainInline(paragraph.join(" ")) });
			paragraph = [];
		}
	};

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i] ?? "";
		const trimmed = line.trim();

		if (trimmed.startsWith("```")) {
			flush();
			const code: string[] = [];
			for (i++; i < lines.length && !(lines[i] ?? "").trim().startsWith("```"); i++) {
				code.push(lines[i] ?? "");
			}
			blocks.push({ kind: "code", text: code.join("\n") });
			continue;
		}
		if (trimmed === "") {
			flush();
			continue;
		}
		if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
			flush();
			blocks.push({ kind: "rule" });
			continue;
		}

		const heading = trimmed.match(/^#{1,6}\s+(.*)$/);
		if (heading) {
			flush();
			blocks.push({ kind: "heading", text: plainInline(heading[1] ?? "") });
			continue;
		}
		const bullet = line.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
		if (bullet) {
			flush();
			const item = (bullet[2] ?? "").replace(/^\[( |x|X)\]\s+/, (_, mark: string) =>
				mark === " " ? "[ ] " : "[X] ",
			);
			blocks.push({
				kind: "bullet",
				text: plainInline(item),
				depth: Math.floor((bullet[1] ?? "").replace(/\t/g, "  ").length / 2),
			});
			continue;
		}
		if (trimmed.startsWith(">")) {
			flush();
			blocks.push({ kind: "quote", text: plainInline(trimmed.replace(/^>\s?/, "")) });
			continue;
		}
		paragraph.push(trimmed);
	}
	flush();
	return blocks;
}
