import { type CSSProperties, type ReactNode, useRef } from "react";
import { soundBoard } from "./sound.ts";

export type Hue = "amber" | "white" | "green" | "red" | "blue";

export function cx(...parts: (string | false | null | undefined)[]): string {
	return parts.filter(Boolean).join(" ");
}

/** Mouse presses must not move focus onto a control, or the next Return would press it again. */
const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

export function PushButton(props: {
	legend: string;
	hue: Hue;
	lit?: boolean;
	blink?: boolean;
	pressed?: boolean;
	disabled?: boolean;
	hint?: string;
	className?: string;
	onPress: () => void;
}) {
	const { legend, hue, lit, blink, pressed, disabled, hint, className, onPress } = props;
	return (
		<button
			type="button"
			className={cx(
				"pb",
				`hue-${hue}`,
				lit && "is-lit",
				blink && "is-blink",
				pressed && "is-pressed",
				className,
			)}
			disabled={disabled}
			aria-pressed={lit ?? false}
			aria-label={legend.replaceAll("\n", " ")}
			onMouseDown={keepFocus}
			onPointerDown={() => soundBoard.play("press")}
			onClick={onPress}
		>
			<span className="pb__cap">
				<span className="pb__legend">
					{legend.split("\n").map((line) => (
						<span key={line}>{line}</span>
					))}
				</span>
			</span>
			{hint && (
				<kbd className="pb__hint" aria-hidden="true">
					{hint}
				</kbd>
			)}
		</button>
	);
}

export function Lamp(props: { legend: string; hue: Hue; on: boolean; blink?: boolean }) {
	const { legend, hue, on, blink } = props;
	return (
		<div
			className={cx("lamp", `hue-${hue}`, on && "is-on", on && blink && "is-blink")}
			role="status"
			aria-label={`${legend.replaceAll("\n", " ")}: ${on ? "on" : "off"}`}
		>
			{legend.split("\n").map((line) => (
				<span key={line}>{line}</span>
			))}
		</div>
	);
}

/**
 * A segment readout. In the DSEG fonts "!" is a blank cell as wide as a digit, and the dim
 * all-segments-on layer behind the value is what makes it read as glass rather than text.
 */
export function SegDisplay(props: {
	value: string;
	cells: number;
	label: string;
	hue?: "amber" | "green" | "red";
	blink?: boolean;
}) {
	const { value, cells, label, hue = "amber", blink } = props;
	const shown = value.padStart(cells, "!");
	return (
		<div className={cx("seg", `seg--${hue}`)} role="status" aria-label={`${label}: ${value}`}>
			<div className="seg__window">
				<span className="seg__ghost" aria-hidden="true">
					{shown.replace(/[^:.]/g, "8")}
				</span>
				<span className={cx("seg__value", blink && "is-blink")} aria-hidden="true">
					{shown}
				</span>
			</div>
			<span className="seg__label">{label}</span>
		</div>
	);
}

const GAUGE_PIVOT = { x: 100, y: 108 };
const GAUGE_SWEEP = 55;

function gaugePoint(fraction: number, radius: number) {
	const angle = ((-GAUGE_SWEEP + 2 * GAUGE_SWEEP * fraction) * Math.PI) / 180;
	return {
		x: GAUGE_PIVOT.x + radius * Math.sin(angle),
		y: GAUGE_PIVOT.y - radius * Math.cos(angle),
	};
}

/** A moving-coil panel meter. `value` runs 0 to 1; null parks the needle off scale. */
export function Gauge(props: { value: number | null; label: string }) {
	const { value, label } = props;
	const angle = value === null ? -GAUGE_SWEEP - 7 : -GAUGE_SWEEP + 2 * GAUGE_SWEEP * value;
	const ticks = Array.from({ length: 21 }, (_, i) => i / 20);
	const arcStart = gaugePoint(0, 78);
	const arcEnd = gaugePoint(1, 78);
	const redStart = gaugePoint(0.8, 78);
	return (
		<div
			className="gauge"
			role="meter"
			aria-label={label}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-valuenow={value === null ? undefined : Math.round(value * 100)}
		>
			<svg viewBox="0 0 200 124" aria-hidden="true">
				<path
					className="gauge__arc"
					d={`M ${arcStart.x} ${arcStart.y} A 78 78 0 0 1 ${arcEnd.x} ${arcEnd.y}`}
				/>
				<path
					className="gauge__arc gauge__arc--go"
					d={`M ${redStart.x} ${redStart.y} A 78 78 0 0 1 ${arcEnd.x} ${arcEnd.y}`}
				/>
				{ticks.map((t, i) => {
					const major = i % 5 === 0;
					const outer = gaugePoint(t, 78);
					const inner = gaugePoint(t, major ? 66 : 72);
					return (
						<line
							key={t}
							className={major ? "gauge__tick gauge__tick--major" : "gauge__tick"}
							x1={outer.x}
							y1={outer.y}
							x2={inner.x}
							y2={inner.y}
						/>
					);
				})}
				{[0, 25, 50, 75, 100].map((n) => {
					const p = gaugePoint(n / 100, 54);
					return (
						<text key={n} className="gauge__number" x={p.x} y={p.y + 4}>
							{n}
						</text>
					);
				})}
				<text className="gauge__caption" x="100" y="84">
					{label}
				</text>
				<g className="gauge__needle" style={{ transform: `rotate(${angle}deg)` }}>
					<line x1={GAUGE_PIVOT.x} y1={GAUGE_PIVOT.y + 8} x2={GAUGE_PIVOT.x} y2="30" />
				</g>
				<circle className="gauge__hub" cx={GAUGE_PIVOT.x} cy={GAUGE_PIVOT.y} r="9" />
			</svg>
		</div>
	);
}

/** A rotary selector. Click a legend to turn straight to it, or the knob to step round. */
export function Rotary(props: {
	label: string;
	positions: string[];
	index: number;
	disabled?: boolean;
	sweep?: number;
	onSelect: (index: number) => void;
}) {
	const { label, positions, index, disabled, sweep = 240, onSelect } = props;
	const angleOf = (i: number) =>
		positions.length > 1 ? -sweep / 2 + (sweep * i) / (positions.length - 1) : 0;
	const turn = (i: number) => {
		soundBoard.play("switch");
		onSelect(i);
	};
	return (
		<div className={cx("rotary", disabled && "is-disabled")} role="radiogroup" aria-label={label}>
			{positions.map((position, i) => (
				<button
					key={position}
					type="button"
					role="radio"
					aria-checked={i === index}
					className={cx("rotary__mark", i === index && "is-set")}
					style={{ "--angle": `${angleOf(i)}deg` } as CSSProperties}
					disabled={disabled}
					onMouseDown={keepFocus}
					onClick={() => turn(i)}
				>
					{position}
				</button>
			))}
			<button
				type="button"
				className="rotary__knob"
				style={
					{ "--angle": `${index >= 0 ? angleOf(index) : -sweep / 2 - 20}deg` } as CSSProperties
				}
				disabled={disabled}
				aria-label={`${label}: next position`}
				onMouseDown={keepFocus}
				onClick={() => turn((index + 1) % positions.length)}
			>
				<span className="rotary__pointer" />
			</button>
		</div>
	);
}

const KNOB_SWEEP = 270;
const KNOB_TRAVEL_PX = 160;
const KNOB_STEP = 0.05;
const KNOB_DETENT = 0.04;

/**
 * A continuous knob running 0 to 1. Drag it up or down, roll the wheel over it, or use the arrow
 * keys. It clicks into `detent` when turned close to it, and a double click returns it there.
 */
export function Knob(props: {
	label: string;
	value: number;
	detent?: number;
	onChange: (value: number) => void;
}) {
	const { label, value, detent, onChange } = props;
	const drag = useRef<{ y: number; value: number } | null>(null);
	const turnTo = (next: number, snap = true) => {
		const clamped = Math.min(1, Math.max(0, next));
		const settled =
			snap && detent !== undefined && Math.abs(clamped - detent) < KNOB_DETENT ? detent : clamped;
		if (settled === value) return;
		if (settled === detent) soundBoard.play("tick");
		onChange(settled);
	};
	return (
		<div className="knob">
			<span className="knob__label">{label}</span>
			<div
				className="knob__cap"
				role="slider"
				tabIndex={0}
				aria-label={label}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={Math.round(value * 100)}
				style={{ "--angle": `${(value - 0.5) * KNOB_SWEEP}deg` } as CSSProperties}
				onMouseDown={keepFocus}
				onPointerDown={(event) => {
					event.currentTarget.setPointerCapture(event.pointerId);
					drag.current = { y: event.clientY, value };
				}}
				onPointerMove={(event) => {
					const from = drag.current;
					if (from) turnTo(from.value + (from.y - event.clientY) / KNOB_TRAVEL_PX);
				}}
				onPointerUp={() => (drag.current = null)}
				onPointerCancel={() => (drag.current = null)}
				onWheel={(event) => turnTo(value - event.deltaY / 600, false)}
				onDoubleClick={() => detent !== undefined && turnTo(detent)}
				onKeyDown={(event) => {
					const up = event.key === "ArrowUp" || event.key === "ArrowRight";
					const down = event.key === "ArrowDown" || event.key === "ArrowLeft";
					if (!up && !down) return;
					event.preventDefault();
					event.stopPropagation();
					turnTo(value + (up ? KNOB_STEP : -KNOB_STEP), false);
				}}
			>
				<span className="knob__pointer" />
			</div>
		</div>
	);
}

export function Toggle(props: {
	label: string;
	on: boolean;
	onLabel?: string;
	offLabel?: string;
	onToggle: () => void;
}) {
	const { label, on, onLabel = "ON", offLabel = "OFF", onToggle } = props;
	return (
		<button
			type="button"
			role="switch"
			aria-checked={on}
			aria-label={label}
			className={cx("toggle", on && "is-on")}
			onMouseDown={keepFocus}
			onClick={() => {
				soundBoard.play("switch");
				onToggle();
			}}
		>
			<span className="toggle__label">{label}</span>
			<span className="toggle__position">{onLabel}</span>
			<span className="toggle__body">
				<span className="toggle__lever" />
			</span>
			<span className="toggle__position">{offLabel}</span>
		</button>
	);
}

export function Keycap(props: { legend: string; pressed?: boolean; onPress: () => void }) {
	const { legend, pressed, onPress } = props;
	return (
		<button
			type="button"
			className={cx("keycap", pressed && "is-pressed", legend.length > 1 && "keycap--word")}
			onMouseDown={keepFocus}
			onPointerDown={() => soundBoard.play("key")}
			onClick={onPress}
		>
			{legend}
		</button>
	);
}

export function TapeDrive(props: { running: boolean }) {
	return (
		<div className={cx("tape", props.running && "is-running")} aria-hidden="true">
			<div className="tape__reel">
				<div className="tape__hub" />
			</div>
			<div className="tape__head" />
			<div className="tape__reel">
				<div className="tape__hub" />
			</div>
		</div>
	);
}

/** A black anodised panel section with an engraved title and corner screws. */
export function Panel(props: { title: string; className?: string; children: ReactNode }) {
	return (
		<section className={cx("panel", props.className)} aria-label={props.title}>
			<h2 className="panel__title">{props.title}</h2>
			{props.children}
		</section>
	);
}
