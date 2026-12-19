const NodeHelper = require("node_helper");
const Log = require("logger");
const { Coach, CoachError } = require("./coach");
const { SpeechToText, SpeechError } = require("./speech");

module.exports = NodeHelper.create({
	start () {
		Log.log(`Starting node helper for: ${this.name}`);
		const config = this.readServerConfig();
		this.coach = new Coach(config);
		// Load the model in the background so the first photo does not wait for it.
		this.coach.warmUp().then((loaded) => Log.log(`[MMM-OutfitCoach] Model ${loaded ? "loaded" : "could not be preloaded (is Ollama running?)"}`));

		this.speech = null;
		if (config.voice !== false) {
			this.speech = new SpeechToText(config);
			this.speech.load().then(
				() => Log.log("[MMM-OutfitCoach] Speech model loaded"),
				(error) => Log.warn(`[MMM-OutfitCoach] Voice is not available: ${error.message}`)
			);
		}
	},

	/*
	 * The Ollama address and model are read from config.js here on the server
	 * and never taken from the browser, so a client cannot point the helper at
	 * another address.
	 */
	readServerConfig () {
		const modules = global.config?.modules ?? [];
		const entry = modules.find((configured) => configured.module === this.name && !configured.disabled);
		return entry?.config ?? {};
	},

	async socketNotificationReceived (notification, payload) {
		if (!payload || typeof payload.id !== "string") {
			return;
		}
		const { id } = payload;

		if (notification === "OUTFITCOACH_VOICE_CHECK" || notification === "OUTFITCOACH_AUDIO") {
			await this.handleVoice(notification, id, payload);
			return;
		}

		try {
			if (notification === "OUTFITCOACH_ANALYZE") {
				const text = await this.coach.analyze(id, { image: payload.image });
				this.sendSocketNotification("OUTFITCOACH_ANSWER", { id, text });
			} else if (notification === "OUTFITCOACH_ASK") {
				const text = await this.coach.ask(id, { question: payload.question, image: payload.image });
				this.sendSocketNotification("OUTFITCOACH_ANSWER", { id, text });
			} else if (notification === "OUTFITCOACH_RESET") {
				this.coach.reset(id);
			}
		} catch (error) {
			const code = error instanceof CoachError ? error.code : "UNKNOWN";
			// Never log the photo or the reply, only what went wrong.
			Log.error(`[MMM-OutfitCoach] ${code}: ${error.message}`);
			this.sendSocketNotification("OUTFITCOACH_ERROR", { id, code });
		}
	},

	async handleVoice (notification, id, payload) {
		try {
			if (!this.speech) {
				throw new SpeechError("STT_UNAVAILABLE", "Voice is switched off in the config");
			}
			if (notification === "OUTFITCOACH_VOICE_CHECK") {
				await this.speech.load();
				this.sendSocketNotification("OUTFITCOACH_VOICE_READY", { id });
			} else {
				const text = await this.speech.transcribe(payload.audio);
				this.sendSocketNotification("OUTFITCOACH_TRANSCRIPT", { id, text });
			}
		} catch (error) {
			const code = error instanceof SpeechError ? error.code : "STT_FAILED";
			// Never log what was said, only what went wrong.
			Log.error(`[MMM-OutfitCoach] ${code}: ${error.message}`);
			this.sendSocketNotification("OUTFITCOACH_VOICE_ERROR", { id, code });
		}
	}
});
