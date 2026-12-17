import type { Trace } from "./burndown.ts";

const WIDTH = 210;
const HEIGHT = 130;
const PLOT = { left: 10, right: 200, top: 26, bottom: 120 };
const DIVISION = 21;
const IDLE_PERIOD = 70;

const px = (x: number) => PLOT.left + x * (PLOT.right - PLOT.left);
const py = (y: number) => PLOT.bottom - y * (PLOT.bottom - PLOT.top);

function range(count: number): number[] {
	return Array.from({ length: count }, (_, i) => i);
}

const IDLE_WAVE = range((WIDTH + IDLE_PERIOD) / 2 + 1)
	.map((i) => {
		const x = i * 2;
		return `${x},${(HEIGHT / 2 + 8 + 20 * Math.sin((2 * Math.PI * x) / IDLE_PERIOD)).toFixed(1)}`;
	})
	.join(" ");

export type ScopeReading = {
	/** Changes when the scope turns to a different subject, which redraws the trace from the left. */
	key: string;
	caption: string;
	readout: string;
	/** Null with a caption means the data is still on its way; null without one means no subject. */
	trace: Trace | null;
};

/** A small oscilloscope that plots work remaining over time. */
export function Scope(props: { reading: ScopeReading | null }) {
	const { reading } = props;
	const trace = reading?.trace ?? null;
	const last = trace?.points.at(-1);
	return (
		<div
			className="scope"
			role="img"
			aria-label={
				reading ? `Burndown, ${reading.caption}: ${reading.readout}` : "Burndown: no signal"
			}
		>
			<svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
				<g className="scope__graticule">
					{range(WIDTH / DIVISION + 1).map((i) => (
						<line key={`v${i}`} x1={i * DIVISION} y1="0" x2={i * DIVISION} y2={HEIGHT} />
					))}
					{range(Math.floor(HEIGHT / DIVISION) + 1).map((i) => (
						<line key={`h${i}`} x1="0" y1={i * DIVISION + 2} x2={WIDTH} y2={i * DIVISION + 2} />
					))}
				</g>
				{trace?.ideal && (
					<line
						className="scope__ideal"
						x1={px(0)}
						y1={py(trace.points[0]?.y ?? 1)}
						x2={px(1)}
						y2={py(0)}
					/>
				)}
				{trace && (
					<polyline
						key={reading?.key}
						className="scope__trace"
						pathLength="1"
						points={trace.points
							.map((p) => `${px(p.x).toFixed(1)},${py(p.y).toFixed(1)}`)
							.join(" ")}
					/>
				)}
				{trace && last && (
					<circle className="scope__blip" cx={px(trace.nowX)} cy={py(last.y)} r="2.6" />
				)}
				{!trace && reading && (
					<line
						className="scope__trace scope__trace--seeking"
						x1={px(0)}
						y1={py(0)}
						x2={px(1)}
						y2={py(0)}
					/>
				)}
				{!reading && <polyline className="scope__trace scope__trace--idle" points={IDLE_WAVE} />}
				<text className="scope__text" x="7" y="15">
					{reading ? reading.caption : "NO SIGNAL"}
				</text>
				<text className="scope__text scope__text--end" x={WIDTH - 7} y="15">
					{reading ? reading.readout : ""}
				</text>
			</svg>
		</div>
	);
}
