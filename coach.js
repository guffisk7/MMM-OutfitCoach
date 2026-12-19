"use strict";

/*
 * Talks to a local Ollama server and keeps one short conversation per module
 * instance. No MagicMirror APIs are used here so it can be tested on its own.
 */

const DEFAULTS = {
	ollamaUrl: "http://127.0.0.1:11434",
	model: "gemma3:4b",
	keepAlive: "30m", // how long Ollama keeps the model loaded in memory
	requestTimeout: 120000, // the first request can be slow while the model loads
	conversationTimeout: 5 * 60 * 1000, // forget the photo after this much silence
	maxHistoryMessages: 8,
	maxImageBytes: 3 * 1024 * 1024,
	temperature: 0.7,
	maxTokens: 220,
	userName: ""
};

const SYSTEM_PROMPT = [
	"You are the friendly voice of a smart mirror, acting as a warm and honest personal stylist.",
	"You are shown a photo of the person standing at the mirror.",
	"Only talk about what they are wearing: clothes, colours, fit, layering, accessories and how the pieces go together.",
	"Never comment on their body, weight, face, skin, age, attractiveness or identity, and never guess who they are.",
	"If you cannot see an outfit clearly, say so and ask them to step back.",
	"Be specific: name the real colours and items you can see, and never invent details you cannot see.",
	"Be kind but honest, and brief: at most 2 sentences for a compliment and at most 3 for an answer.",
	"Use plain text only, with no markdown, lists or emojis."
].join(" ");

// Starts of base64-encoded JPEG, PNG and WebP files.
const IMAGE_SIGNATURES = ["/9j/", "iVBOR", "UklGR"];

class CoachError extends Error {
	constructor (code, message) {
		super(message || code);
		this.name = "CoachError";
		this.code = code;
	}
}

class Coach {
	#config;

	#fetch;

	#sessions = new Map();

	#busy = new Set();

	/**
	 * @param {object} [config] Options from config.js, merged over DEFAULTS.
	 * @param {Function} [fetchImpl] fetch implementation (replaced in tests).
	 */
	constructor (config = {}, fetchImpl = globalThis.fetch) {
		this.#config = { ...DEFAULTS, ...config };
		this.#config.ollamaUrl = String(this.#config.ollamaUrl).replace(/\/+$/, "");
		this.#fetch = fetchImpl;
	}

	/**
	 * Start a new conversation from a photo and return a compliment.
	 * @param {string} id Module instance identifier.
	 * @param {{image: string}} options Base64 image or data URL.
	 * @returns {Promise<string>} The compliment.
	 */
	async analyze (id, { image } = {}) {
		const name = this.#config.userName ? `The person's name is ${this.#config.userName}; use it once. ` : "";
		return this.#start(id, image, `${name}Please give me a genuine compliment on my outfit.`);
	}

	/**
	 * Ask a question about the outfit. A new image starts a new conversation;
	 * without one the question continues the previous conversation.
	 * @param {string} id Module instance identifier.
	 * @param {{question: string, image?: string}} options The question and an optional new photo.
	 * @returns {Promise<string>} The answer.
	 */
	async ask (id, { question, image } = {}) {
		const text = typeof question === "string" ? question.trim().slice(0, 500) : "";
		if (!text) {
			throw new CoachError("NO_QUESTION");
		}
		if (image) {
			return this.#start(id, image, text);
		}

		this.#purge();
		const session = this.#sessions.get(id);
		if (!session) {
			throw new CoachError("NO_IMAGE");
		}
		session.messages.push({ role: "user", content: text });
		try {
			const reply = await this.#chat(id, session.messages);
			session.messages.push({ role: "assistant", content: reply });
			this.#trim(session);
			session.lastUsed = Date.now();
			return reply;
		} catch (error) {
			session.messages.pop();
			throw error;
		}
	}

	/**
	 * Ask Ollama to load the model now, so the first real request is fast.
	 * Failures are ignored: Ollama may simply not be running yet.
	 * @returns {Promise<boolean>} True when the model was loaded.
	 */
	async warmUp () {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.#config.requestTimeout);
		try {
			const response = await this.#fetch(`${this.#config.ollamaUrl}/api/generate`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				signal: controller.signal,
				body: JSON.stringify({ model: this.#config.model, keep_alive: this.#config.keepAlive })
			});
			return response.ok;
		} catch {
			return false;
		} finally {
			clearTimeout(timer);
		}
	}

	/**
	 * Forget the conversation and photo of a module instance.
	 * @param {string} id Module instance identifier.
	 */
	reset (id) {
		this.#sessions.delete(id);
	}

	async #start (id, image, text) {
		const encoded = this.#validateImage(image);
		const messages = [
			{ role: "system", content: SYSTEM_PROMPT },
			{ role: "user", content: text, images: [encoded] }
		];
		const reply = await this.#chat(id, messages);
		messages.push({ role: "assistant", content: reply });
		this.#sessions.set(id, { messages, lastUsed: Date.now() });
		return reply;
	}

	#validateImage (image) {
		if (typeof image !== "string" || image.length === 0) {
			throw new CoachError("NO_IMAGE");
		}
		const encoded = image.replace(/^data:image\/[a-z+.-]+;base64,/i, "");
		const looksValid = IMAGE_SIGNATURES.some((signature) => encoded.startsWith(signature)) && (/^[A-Za-z0-9+/]+=*$/).test(encoded);
		if (!looksValid) {
			throw new CoachError("BAD_IMAGE");
		}
		if (encoded.length * 0.75 > this.#config.maxImageBytes) {
			throw new CoachError("BAD_IMAGE", "Image is too large");
		}
		return encoded;
	}

	// Keep the system prompt, the photo and the most recent turns.
	#trim (session) {
		const [system, first, ...rest] = session.messages;
		while (rest.length > this.#config.maxHistoryMessages) {
			rest.splice(0, 2);
		}
		session.messages = [system, first, ...rest];
	}

	#purge () {
		const limit = Date.now() - this.#config.conversationTimeout;
		for (const [id, session] of this.#sessions) {
			if (session.lastUsed < limit) {
				this.#sessions.delete(id);
			}
		}
	}

	async #chat (id, messages) {
		if (this.#busy.has(id)) {
			throw new CoachError("BUSY");
		}
		this.#busy.add(id);

		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), this.#config.requestTimeout);

		try {
			let response;
			try {
				response = await this.#fetch(`${this.#config.ollamaUrl}/api/chat`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					signal: controller.signal,
					body: JSON.stringify({
						model: this.#config.model,
						messages,
						stream: false,
						keep_alive: this.#config.keepAlive,
						options: { temperature: this.#config.temperature, num_predict: this.#config.maxTokens }
					})
				});
			} catch (error) {
				if (error.name === "AbortError") {
					throw new CoachError("TIMEOUT");
				}
				throw new CoachError("OLLAMA_UNREACHABLE", error.cause?.code || error.message);
			}

			if (!response.ok) {
				const detail = (await response.text().catch(() => "")).slice(0, 300);
				if (response.status === 404) {
					throw new CoachError("MODEL_MISSING", detail);
				}
				if (response.status === 400 && (/image/i).test(detail)) {
					throw new CoachError("MODEL_NO_VISION", detail);
				}
				throw new CoachError("OLLAMA_ERROR", `HTTP ${response.status} ${detail}`);
			}

			let data;
			try {
				data = await response.json();
			} catch (error) {
				if (error.name === "AbortError") {
					throw new CoachError("TIMEOUT");
				}
				throw new CoachError("OLLAMA_ERROR", "Unreadable response");
			}

			const reply = (data?.message?.content ?? "").replace(/\*+/g, "").trim();
			if (!reply) {
				throw new CoachError("OLLAMA_ERROR", "Empty reply");
			}
			return reply;
		} finally {
			clearTimeout(timer);
			this.#busy.delete(id);
		}
	}
}

module.exports = { Coach, CoachError, DEFAULTS, SYSTEM_PROMPT };
