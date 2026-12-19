/*
 * Turns what the person said into an action for the module.
 *
 * Plain JavaScript without MagicMirror dependencies: the browser loads it as a
 * script, the tests load it with require().
 */
(function (root) {
	const MAX_QUESTION_LENGTH = 300;

	// Things speech models "hear" in silence or background noise.
	const NOISE = new Set(["you", "thank you", "thanks", "thanks for watching", "bye", "okay", "ok", "uh", "um", "hmm", "yeah", "so", "the"]);

	const DISMISS = /^(stop|cancel|never ?mind|dismiss|close|that'?s all|go away|be quiet)\b/;

	// Always means "take a new photo".
	const NEW_PHOTO = /\b(new|another|different|fresh)\s+(photo|picture|selfie|look)\b|^(re ?take|take)\b|\blook at me\b/;

	// Means "take a photo" only when no photo is being discussed yet.
	const OUTFIT_CHECK = /\bhow\s+(do|does|did|would)\s+(i|this|it|that)\s+look\b|\b(rate|check|judge)\s+(me|my)\b|\bwhat\s+do\s+you\s+think\s+(of|about)\s+(my|this|the)\b|\bhow'?s\s+my\b|\boutfit\s+check\b/;

	function escapeRegExp (text) {
		return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	}

	/**
	 * Clean up a transcript: remove markers such as [BLANK_AUDIO] and extra spaces.
	 * @param {string} text Transcript from the speech model.
	 * @returns {string} The cleaned text.
	 */
	function clean (text) {
		return String(text ?? "").replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, " ").replace(/\s+/g, " ").trim();
	}

	function plain (text) {
		return text.toLowerCase().replace(/[^\p{L}\p{N}'\s]/gu, " ").replace(/\s+/g, " ").trim();
	}

	/**
	 * @param {string} transcript What the speech model heard.
	 * @param {object} [options] Settings.
	 * @param {string} [options.wakeWord] Word that must start a command, "" for none.
	 * @param {boolean} [options.active] An answer is on screen, so the wake word is not needed.
	 * @returns {{type: string, question?: string}|null} The action, or null to ignore it.
	 */
	function parse (transcript, { wakeWord = "mirror", active = false } = {}) {
		let text = clean(transcript);
		if (!text) {
			return null;
		}

		let addressed = !wakeWord;
		if (wakeWord) {
			const wake = new RegExp(`^\\W*(?:(?:hey|hi|hello|ok|okay|oh)\\W+)*${escapeRegExp(wakeWord)}\\b[\\s,.:;!?-]*`, "i");
			const match = text.match(wake);
			if (match) {
				addressed = true;
				text = text.slice(match[0].length).trim();
			}
		}
		if (!addressed && !active) {
			return null;
		}

		const words = plain(text);
		if (!words) {
			// Only the wake word was said.
			return addressed && !active ? { type: "analyze" } : null;
		}
		if (NOISE.has(words)) {
			return null;
		}
		if (DISMISS.test(words)) {
			return { type: "dismiss" };
		}
		if (NEW_PHOTO.test(words) || (!active && OUTFIT_CHECK.test(words))) {
			return { type: "analyze" };
		}
		if (words.split(" ").length < 2) {
			return null;
		}
		return { type: "ask", question: text.slice(0, MAX_QUESTION_LENGTH) };
	}

	const api = { parse, clean };
	if (typeof module !== "undefined" && module.exports) {
		module.exports = api;
	} else {
		root.OutfitCoachIntent = api;
	}
}(typeof globalThis !== "undefined" ? globalThis : this));
