import type { Fx } from "./store.ts";

export type Sound = Fx | "press" | "key" | "tick" | "switch" | "degauss";

/** Every console noise is synthesised, so there are no audio files to ship. */
export class SoundBoard {
	enabled = true;
	private context: AudioContext | null = null;
	private noise: AudioBuffer | null = null;

	/** Browsers only allow audio after a gesture, so the context is created on first use. */
	private audio(): AudioContext | null {
		if (!this.enabled || typeof AudioContext === "undefined") return null;
		this.context ??= new AudioContext();
		if (this.context.state === "suspended") void this.context.resume();
		return this.context;
	}

	private tone(
		ctx: AudioContext,
		options: {
			frequency: number;
			at?: number;
			duration: number;
			gain?: number;
			type?: OscillatorType;
		},
	): void {
		const { frequency, at = 0, duration, gain = 0.05, type = "sine" } = options;
		const start = ctx.currentTime + at;
		const oscillator = ctx.createOscillator();
		const envelope = ctx.createGain();
		oscillator.type = type;
		oscillator.frequency.value = frequency;
		envelope.gain.setValueAtTime(0, start);
		envelope.gain.linearRampToValueAtTime(gain, start + 0.008);
		envelope.gain.setValueAtTime(gain, start + duration - 0.015);
		envelope.gain.linearRampToValueAtTime(0, start + duration);
		oscillator.connect(envelope).connect(ctx.destination);
		oscillator.start(start);
		oscillator.stop(start + duration + 0.02);
	}

	private clack(ctx: AudioContext, options: { gain: number; cutoff: number; thump: number }): void {
		if (!this.noise) {
			this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate);
			const samples = this.noise.getChannelData(0);
			for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
		}
		const now = ctx.currentTime;
		const source = ctx.createBufferSource();
		const filter = ctx.createBiquadFilter();
		const envelope = ctx.createGain();
		source.buffer = this.noise;
		filter.type = "bandpass";
		filter.frequency.value = options.cutoff;
		envelope.gain.setValueAtTime(options.gain, now);
		envelope.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
		source.connect(filter).connect(envelope).connect(ctx.destination);
		source.start(now);
		this.tone(ctx, { frequency: options.thump, duration: 0.05, gain: options.gain * 0.6 });
	}

	/** The mains hum of a degaussing coil dumping its charge, after the relay thunks in. */
	private degauss(ctx: AudioContext): void {
		const now = ctx.currentTime;
		const oscillator = ctx.createOscillator();
		const filter = ctx.createBiquadFilter();
		const envelope = ctx.createGain();
		oscillator.type = "sawtooth";
		oscillator.frequency.value = 100;
		filter.type = "lowpass";
		filter.frequency.value = 420;
		envelope.gain.setValueAtTime(0.0001, now);
		envelope.gain.exponentialRampToValueAtTime(0.16, now + 0.03);
		envelope.gain.exponentialRampToValueAtTime(0.0001, now + 1.3);
		oscillator.connect(filter).connect(envelope).connect(ctx.destination);
		oscillator.start(now);
		oscillator.stop(now + 1.35);
		this.clack(ctx, { gain: 0.2, cutoff: 900, thump: 70 });
	}

	play(sound: Sound): void {
		const ctx = this.audio();
		if (!ctx) return;
		switch (sound) {
			case "press":
				return this.clack(ctx, { gain: 0.18, cutoff: 1800, thump: 110 });
			case "switch":
				return this.clack(ctx, { gain: 0.22, cutoff: 3200, thump: 180 });
			case "key":
				return this.clack(ctx, { gain: 0.1, cutoff: 2600, thump: 150 });
			case "tick":
				return this.tone(ctx, { frequency: 1400, duration: 0.025, gain: 0.015, type: "square" });
			// The two Quindar tones that bracketed every Apollo ground transmission.
			case "xmit":
				return this.tone(ctx, { frequency: 2525, duration: 0.25, gain: 0.035 });
			case "ack":
				return this.tone(ctx, { frequency: 2475, duration: 0.25, gain: 0.035 });
			case "recv":
				this.tone(ctx, { frequency: 880, duration: 0.06, gain: 0.03, type: "square" });
				return this.tone(ctx, {
					frequency: 1320,
					at: 0.07,
					duration: 0.08,
					gain: 0.03,
					type: "square",
				});
			case "degauss":
				return this.degauss(ctx);
			case "deny":
				return this.tone(ctx, { frequency: 140, duration: 0.16, gain: 0.07, type: "sawtooth" });
			case "alarm":
				for (let i = 0; i < 6; i++) {
					this.tone(ctx, {
						frequency: i % 2 === 0 ? 750 : 1000,
						at: i * 0.18,
						duration: 0.17,
						gain: 0.05,
						type: "square",
					});
				}
				return;
		}
	}
}

export const soundBoard = new SoundBoard();
