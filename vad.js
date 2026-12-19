/*
 * Finds spoken phrases in a stream of microphone samples, so only the phrase
 * (and not minutes of silence) is ever sent for transcription.
 *
 * Plain JavaScript without MagicMirror dependencies: the browser loads it as a
 * script, the tests load it with require().
 */
(function (root) {
	const DEFAULTS = {
		sampleRate: 16000,
		minRms: 0.012, // quietest sound that can count as speech
		noiseFactor: 3, // speech must be this many times louder than the room
		startFrames: 3, // loud frames in a row that begin a phrase
		silenceMs: 900, // quiet time that ends a phrase
		minSpeechMs: 400, // shorter sounds (a cough, a door) are dropped
		maxSpeechMs: 12000, // longest phrase
		prerollFrames: 5 // frames kept from just before the phrase started
	};

	function rms (frame) {
		let sum = 0;
		for (let i = 0; i < frame.length; i++) {
			sum += frame[i] * frame[i];
		}
		return Math.sqrt(sum / (frame.length || 1));
	}

	class UtteranceDetector {
		constructor (options = {}) {
			this.options = { ...DEFAULTS, ...options };
			this.reset();
		}

		reset () {
			this.noiseFloor = 0.003;
			this.speaking = false;
			this.loudRun = 0;
			this.preroll = [];
			this.frames = [];
			this.quietMs = 0;
			this.speechMs = 0;
			this.totalMs = 0;
		}

		/**
		 * Feed the next block of samples (floats from -1 to 1).
		 * @param {Float32Array} frame The next samples.
		 * @returns {{samples: Float32Array, reason: string}|null} A finished phrase, or null.
		 */
		push (frame) {
			const o = this.options;
			const frameMs = (frame.length / o.sampleRate) * 1000;
			const level = rms(frame);
			const loud = level > Math.max(o.minRms, this.noiseFloor * o.noiseFactor);

			if (!this.speaking) {
				if (loud) {
					this.loudRun++;
					this.preroll.push(frame);
					if (this.loudRun >= o.startFrames) {
						this.speaking = true;
						this.frames = this.preroll.slice();
						this.preroll = [];
						this.speechMs = this.frames.length * frameMs;
						this.totalMs = this.speechMs;
						this.quietMs = 0;
					}
				} else {
					// Learn how loud the room is while nobody talks.
					this.noiseFloor = (this.noiseFloor * 0.95) + (level * 0.05);
					this.loudRun = 0;
					this.preroll.push(frame);
					if (this.preroll.length > o.prerollFrames) {
						this.preroll.shift();
					}
				}
				return null;
			}

			this.frames.push(frame);
			this.totalMs += frameMs;
			if (loud) {
				this.quietMs = 0;
				this.speechMs = this.totalMs;
			} else {
				this.quietMs += frameMs;
			}

			if (this.quietMs >= o.silenceMs) {
				return this.finish("silence");
			}
			if (this.totalMs >= o.maxSpeechMs) {
				return this.finish("max");
			}
			return null;
		}

		finish (reason) {
			const frames = this.frames;
			const spoken = this.speechMs;
			const keepNoise = this.noiseFloor;
			this.reset();
			this.noiseFloor = keepNoise;
			if (spoken < this.options.minSpeechMs) {
				return null;
			}
			let length = 0;
			for (const frame of frames) {
				length += frame.length;
			}
			const samples = new Float32Array(length);
			let offset = 0;
			for (const frame of frames) {
				samples.set(frame, offset);
				offset += frame.length;
			}
			return { samples, reason };
		}
	}

	/**
	 * Convert floats to 16 bit samples, the format that is sent to the helper.
	 * @param {Float32Array} samples Samples from -1 to 1.
	 * @returns {Int16Array} The same audio as 16 bit integers.
	 */
	function floatToInt16 (samples) {
		const out = new Int16Array(samples.length);
		for (let i = 0; i < samples.length; i++) {
			const value = Math.max(-1, Math.min(1, samples[i]));
			out[i] = value < 0 ? value * 0x8000 : value * 0x7FFF;
		}
		return out;
	}

	const api = { UtteranceDetector, floatToInt16, DEFAULTS };
	if (typeof module !== "undefined" && module.exports) {
		module.exports = api;
	} else {
		root.OutfitCoachVad = api;
	}
}(typeof globalThis !== "undefined" ? globalThis : this));
