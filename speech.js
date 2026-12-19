/*
 * Local speech to text with Whisper, running inside the node_helper through
 * @huggingface/transformers. The audio never leaves the machine.
 *
 * Like coach.js this file does not depend on MagicMirror, so it can be tested
 * alone. The speech model can be replaced through `loadPipeline`.
 */

const DEFAULTS = {
	speechModel: "Xenova/whisper-tiny.en",
	speechLanguage: "", // only used by multilingual models, for example "arabic"
	maxSpeechSeconds: 15,
	minSpeechSeconds: 0.3
};

const SAMPLE_RATE = 16000;

class SpeechError extends Error {
	constructor (code, message) {
		super(message);
		this.name = "SpeechError";
		this.code = code;
	}
}

class SpeechToText {
	constructor (config = {}, loadPipeline = null) {
		this.options = { ...DEFAULTS, ...config };
		this.loadPipeline = loadPipeline ?? (() => this.loadWhisper());
		this.recognizer = null;
		this.loading = null;
		this.busy = false;
	}

	async loadWhisper () {
		let transformers;
		try {
			transformers = await import("@huggingface/transformers");
		} catch (error) {
			throw new SpeechError("STT_UNAVAILABLE", `Speech package not installed: ${error.message}`);
		}
		return transformers.pipeline("automatic-speech-recognition", this.options.speechModel);
	}

	/**
	 * Load the speech model. Safe to call many times, it loads once.
	 * @returns {Promise<void>} Resolves when the model is ready.
	 */
	load () {
		if (this.recognizer) {
			return Promise.resolve();
		}
		if (!this.loading) {
			this.loading = Promise.resolve()
				.then(() => this.loadPipeline())
				.then((recognizer) => {
					this.recognizer = recognizer;
				})
				.catch((error) => {
					this.loading = null; // allow another try later
					throw error instanceof SpeechError ? error : new SpeechError("STT_UNAVAILABLE", error.message);
				});
		}
		return this.loading;
	}

	/**
	 * Turn one spoken phrase into text.
	 * @param {string} audio Base64 of 16 bit mono samples at 16 kHz.
	 * @returns {Promise<string>} What was said, possibly empty.
	 */
	async transcribe (audio) {
		const samples = this.decode(audio);
		if (this.busy) {
			throw new SpeechError("STT_BUSY", "Still transcribing the last phrase");
		}
		this.busy = true;
		try {
			await this.load();
			const language = this.options.speechModel.endsWith(".en") ? {} : { language: this.options.speechLanguage || undefined, task: "transcribe" };
			const result = await this.recognizer(samples, language);
			return String(result?.text ?? "").trim();
		} catch (error) {
			throw error instanceof SpeechError ? error : new SpeechError("STT_FAILED", error.message);
		} finally {
			this.busy = false;
		}
	}

	decode (audio) {
		if (typeof audio !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) {
			throw new SpeechError("BAD_AUDIO", "Audio must be base64 text");
		}
		const bytes = Buffer.from(audio, "base64");
		const seconds = bytes.length / 2 / SAMPLE_RATE;
		if (seconds < this.options.minSpeechSeconds) {
			throw new SpeechError("BAD_AUDIO", "Audio is too short");
		}
		if (seconds > this.options.maxSpeechSeconds) {
			throw new SpeechError("BAD_AUDIO", "Audio is too long");
		}
		const samples = new Float32Array(Math.floor(bytes.length / 2));
		for (let i = 0; i < samples.length; i++) {
			samples[i] = bytes.readInt16LE(i * 2) / 32768;
		}
		return samples;
	}
}

module.exports = { SpeechToText, SpeechError, DEFAULTS, SAMPLE_RATE };
