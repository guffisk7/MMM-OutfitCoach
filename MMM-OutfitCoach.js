Module.register("MMM-OutfitCoach", {
	// Only options used in the browser are listed here. The Ollama options
	// (ollamaUrl, model, ...) are read by the node_helper, see the README.
	defaults: {
		countdown: 3, // seconds to get ready before the photo is taken
		maxImageSize: 768, // longest side of the photo in pixels
		jpegQuality: 0.8,
		cameraDeviceId: "", // leave empty for the default camera
		displayTime: 30000, // how long an answer stays on screen
		quickQuestions: ["Does this go together?", "What would improve it?", "Is it good for today?"],
		speak: false, // read answers aloud with the browser's speech synthesis
		voice: true, // show the microphone button (needs the speech package, see the README)
		startListening: false, // start with the microphone on
		wakeWord: "mirror", // say "mirror, how do I look?"; "" listens to everything
		debug: false, // show the microphone level and everything the speech model heard
		animationSpeed: 400
	},

	// Largest photo (as text) that fits the socket's 1 MB message limit.
	maxPayloadLength: 900000,

	getScripts () {
		return ["vad.js", "intent.js"];
	},

	getStyles () {
		return ["MMM-OutfitCoach.css", "font-awesome.css"];
	},

	getTranslations () {
		return { en: "translations/en.json" };
	},

	start () {
		Log.info(`Starting module: ${this.name}`);
		this.state = "idle"; // idle | countdown | thinking | answer | error
		this.countdownValue = 0;
		this.answer = "";
		this.errorCode = "";
		this.idleTimer = null;

		// Voice
		this.voiceState = "off"; // off | loading | listening
		this.voiceMessage = "";
		this.heard = "";
		this.heardTimer = null;
		this.speaking = false;
		this.transcribing = false;
		this.pendingQuestion = "";
		this.photo = "";
		this.photoOpen = false;
		this.mic = null;
		if (this.config.voice && this.config.startListening) {
			setTimeout(() => this.startVoice(), 0);
		}
	},

	getDom () {
		const wrapper = document.createElement("div");
		wrapper.className = "outfitcoach";

		if (this.state === "idle") {
			wrapper.appendChild(this.button("fa-camera", this.translate("BUTTON_START"), () => this.takePhoto()));
		} else if (this.state === "countdown") {
			wrapper.appendChild(this.text("oc-hint small dimmed", this.translate("HINT_STEP_BACK")));
			wrapper.appendChild(this.text("oc-countdown xlarge bright thin", this.countdownValue > 0 ? String(this.countdownValue) : ""));
		} else if (this.state === "thinking") {
			wrapper.appendChild(this.text("oc-thinking medium dimmed", this.translate("THINKING")));
		} else if (this.state === "answer") {
			if (this.photo) {
				wrapper.appendChild(this.photoView());
			}
			wrapper.appendChild(this.text("oc-answer medium bright light", this.answer));
			wrapper.appendChild(this.actions());
		} else if (this.state === "error") {
			wrapper.appendChild(this.text("oc-error small dimmed", this.translate(`ERROR_${this.errorCode}`, this.translate("ERROR_UNKNOWN"))));
			wrapper.appendChild(this.button("fa-rotate-right", this.translate("BUTTON_TRY_AGAIN"), () => this.takePhoto()));
		}

		if (this.config.voice && this.state !== "countdown") {
			wrapper.appendChild(this.voiceRow());
		}

		return wrapper;
	},

	// The photo the AI is looking at, so you can check what it saw. It only lives in
	// this browser page and is dropped together with the answer.
	photoView () {
		const image = document.createElement("img");
		image.className = this.photoOpen ? "oc-photo oc-photo-large" : "oc-photo";
		image.src = this.photo;
		image.alt = this.translate("PHOTO_ALT");
		image.title = this.translate(this.photoOpen ? "PHOTO_CLOSE" : "PHOTO_OPEN");
		image.addEventListener("click", () => {
			this.photoOpen = !this.photoOpen;
			this.updateDom(0);
		});
		return image;
	},

	voiceRow () {
		const row = document.createElement("div");
		row.className = "oc-voice";
		const on = this.voiceState !== "off";
		const toggle = this.button(on ? "fa-microphone" : "fa-microphone-slash", this.translate(on ? "BUTTON_VOICE_OFF" : "BUTTON_VOICE_ON"), () => this.toggleVoice());
		if (this.voiceState === "listening") {
			toggle.classList.add("oc-listening");
		}
		row.appendChild(toggle);

		let hint = "";
		if (this.voiceMessage) {
			hint = this.translate(this.voiceMessage, this.translate("ERROR_UNKNOWN"));
		} else if (this.voiceState === "loading") {
			hint = this.translate("VOICE_LOADING");
		} else if (this.heard) {
			hint = this.translate("VOICE_HEARD", { text: this.heard });
		} else if (this.voiceState === "listening" && this.state === "idle") {
			hint = this.translate(this.config.wakeWord ? "VOICE_HINT_WAKE" : "VOICE_HINT", { wake: this.config.wakeWord });
		}
		if (hint) {
			row.appendChild(this.text("oc-voice-hint xsmall dimmed", hint));
		}
		if (this.config.debug && this.voiceState === "listening") {
			row.appendChild(this.text("oc-level xsmall dimmed", this.levelText()));
		}
		return row;
	},

	text (className, content) {
		const element = document.createElement("div");
		element.className = className;
		// textContent, never innerHTML: the answer comes from a language model.
		element.textContent = content;
		return element;
	},

	button (icon, label, onClick) {
		const button = document.createElement("button");
		button.type = "button";
		button.className = "oc-button small";
		const symbol = document.createElement("i");
		symbol.className = `fa-solid ${icon}`;
		button.append(symbol, document.createTextNode(` ${label}`));
		button.addEventListener("click", onClick);
		return button;
	},

	actions () {
		const actions = document.createElement("div");
		actions.className = "oc-actions";
		for (const question of this.config.quickQuestions) {
			actions.appendChild(this.button("fa-comment", question, () => this.ask(question)));
		}
		actions.appendChild(this.button("fa-camera", this.translate("BUTTON_NEW_PHOTO"), () => this.takePhoto()));
		return actions;
	},

	setState (state) {
		this.state = state;
		clearTimeout(this.idleTimer);
		if (state === "answer" || state === "error") {
			this.idleTimer = setTimeout(() => this.backToIdle(), this.config.displayTime);
		}
		this.updateDom(this.config.animationSpeed);
	},

	backToIdle () {
		this.sendSocketNotification("OUTFITCOACH_RESET", { id: this.identifier });
		this.photo = "";
		this.photoOpen = false;
		this.state = "idle";
		this.updateDom(this.config.animationSpeed);
	},

	// Other modules (for example a voice assistant) can drive this module.
	notificationReceived (notification, payload) {
		if (notification === "OUTFITCOACH_ANALYZE") {
			this.takePhoto();
		} else if (notification === "OUTFITCOACH_ASK") {
			const question = typeof payload === "string" ? payload : payload?.question;
			if (question) {
				this.ask(question);
			}
		} else if (notification === "OUTFITCOACH_VOICE") {
			// true switches the microphone on, false off, anything else toggles.
			if (payload === true || (payload !== false && this.voiceState === "off")) {
				this.startVoice();
			} else {
				this.stopVoice();
			}
		}
	},

	socketNotificationReceived (notification, payload) {
		if (payload?.id !== this.identifier) {
			return;
		}
		if (notification === "OUTFITCOACH_ANSWER") {
			this.answer = payload.text;
			this.setState("answer");
			this.sendNotification("OUTFITCOACH_RESULT", { text: payload.text });
			this.speakAnswer(payload.text);
			if (this.pendingQuestion) {
				// "Mirror, does this go together?" was asked before there was a photo.
				const question = this.pendingQuestion;
				this.pendingQuestion = "";
				this.ask(question);
			}
		} else if (notification === "OUTFITCOACH_ERROR") {
			this.pendingQuestion = "";
			this.errorCode = payload.code;
			this.setState("error");
		} else if (notification === "OUTFITCOACH_VOICE_READY") {
			this.openMicrophone();
		} else if (notification === "OUTFITCOACH_TRANSCRIPT") {
			this.transcribing = false;
			this.handleTranscript(payload.text);
		} else if (notification === "OUTFITCOACH_VOICE_ERROR") {
			this.transcribing = false;
			if (payload.code === "STT_BUSY" || payload.code === "BAD_AUDIO") {
				return; // one phrase was lost, keep listening
			}
			this.stopVoice(`VOICE_ERROR_${payload.code}`);
		}
	},

	speakAnswer (text) {
		if (!this.config.speak || !("speechSynthesis" in window)) {
			return;
		}
		speechSynthesis.cancel();
		const utterance = new SpeechSynthesisUtterance(text);
		utterance.lang = globalThis.config.language;
		// The microphone ignores sound while the mirror talks, so it does not hear itself.
		this.speaking = true;
		utterance.onend = () => {
			this.speaking = false;
		};
		utterance.onerror = utterance.onend;
		speechSynthesis.speak(utterance);
	},

	toggleVoice () {
		if (this.voiceState === "off") {
			this.startVoice();
		} else {
			this.stopVoice();
		}
	},

	startVoice () {
		if (this.voiceState !== "off" || !this.config.voice) {
			return;
		}
		this.voiceMessage = "";
		this.voiceState = "loading";
		this.updateDom(0);
		// The helper answers once the speech model is loaded (the first time it may download it).
		this.sendSocketNotification("OUTFITCOACH_VOICE_CHECK", { id: this.identifier });
	},

	async openMicrophone () {
		if (this.voiceState !== "loading") {
			return;
		}
		try {
			if (!navigator.mediaDevices?.getUserMedia) {
				throw new Error("Microphone access needs https or localhost");
			}
			const stream = await navigator.mediaDevices.getUserMedia({
				audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
				video: false
			});
			const context = new AudioContext({ sampleRate: 16000 });
			await context.audioWorklet.addModule(this.file("recorder-worklet.js"));
			const source = context.createMediaStreamSource(stream);
			const recorder = new AudioWorkletNode(context, "outfitcoach-recorder");
			const detector = new OutfitCoachVad.UtteranceDetector({ sampleRate: context.sampleRate });
			recorder.port.onmessage = (event) => this.onAudio(detector, event.data);
			source.connect(recorder);
			this.mic = { stream, context, source, recorder, detector };

			if (this.voiceState !== "loading") {
				// Switched off while the microphone was opening.
				this.closeMicrophone();
				return;
			}
			this.voiceState = "listening";
			this.updateDom(0);
		} catch (error) {
			Log.error(`[MMM-OutfitCoach] Microphone failed: ${error.name} ${error.message}`);
			this.stopVoice("ERROR_MIC");
		}
	},

	closeMicrophone () {
		if (!this.mic) {
			return;
		}
		const { stream, context, source, recorder } = this.mic;
		this.mic = null;
		recorder.port.onmessage = null;
		source.disconnect();
		stream.getTracks().forEach((track) => track.stop());
		context.close().catch(() => {});
	},

	stopVoice (message = "") {
		this.closeMicrophone();
		this.voiceState = "off";
		this.voiceMessage = message;
		this.transcribing = false;
		this.updateDom(0);
	},

	levelText () {
		const need = Math.max(OutfitCoachVad.DEFAULTS.minRms, (this.mic?.detector.noiseFloor ?? 0) * OutfitCoachVad.DEFAULTS.noiseFactor);
		const state = this.mic?.detector.speaking ? "hearing speech" : "waiting";
		return `mic level ${(this.level ?? 0).toFixed(4)} (speech counts above ${need.toFixed(4)}) · ${state} · phrases sent: ${this.phrasesSent ?? 0}`;
	},

	onAudio (detector, frame) {
		if (this.config.debug) {
			let peak = 0;
			for (let i = 0; i < frame.length; i++) {
				peak = Math.max(peak, Math.abs(frame[i]));
			}
			this.level = peak;
			const now = Date.now();
			if (!this.levelShownAt || now - this.levelShownAt > 150) {
				this.levelShownAt = now;
				const element = document.querySelector(`#${this.identifier} .oc-level`);
				if (element) {
					element.textContent = this.levelText();
				}
			}
		}
		// Do not listen while taking a photo, thinking, talking or transcribing.
		if (this.voiceState !== "listening" || this.speaking || this.transcribing || this.state === "countdown" || this.state === "thinking") {
			detector.reset();
			return;
		}
		const phrase = detector.push(frame);
		if (!phrase) {
			return;
		}
		this.transcribing = true;
		this.phrasesSent = (this.phrasesSent ?? 0) + 1;
		this.sendSocketNotification("OUTFITCOACH_AUDIO", { id: this.identifier, audio: this.encodeAudio(phrase.samples) });
	},

	encodeAudio (samples) {
		const bytes = new Uint8Array(OutfitCoachVad.floatToInt16(samples).buffer);
		let binary = "";
		for (let i = 0; i < bytes.length; i += 8192) {
			binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
		}
		return btoa(binary);
	},

	handleTranscript (transcript) {
		const intent = OutfitCoachIntent.parse(transcript, { wakeWord: this.config.wakeWord, active: this.state === "answer" });
		if (!intent) {
			if (this.config.debug) {
				this.heard = `(ignored) ${OutfitCoachIntent.clean(transcript) || "nothing"}`;
				this.updateDom(0);
			}
			return;
		}
		// Show what was understood, never what was ignored.
		this.heard = OutfitCoachIntent.clean(transcript);
		clearTimeout(this.heardTimer);
		this.heardTimer = setTimeout(() => {
			this.heard = "";
			this.updateDom(this.config.animationSpeed);
		}, 6000);

		if (intent.type === "analyze") {
			this.takePhoto();
		} else if (intent.type === "dismiss") {
			this.backToIdle();
		} else if (intent.type === "ask") {
			if (this.state === "answer") {
				this.ask(intent.question);
			} else if (this.state === "idle" || this.state === "error") {
				// No photo yet: take one, then ask.
				this.pendingQuestion = intent.question;
				this.takePhoto();
			}
		}
	},

	async takePhoto () {
		if (this.state === "countdown" || this.state === "thinking") {
			return;
		}
		try {
			this.setState("countdown");
			const image = await this.capturePhoto();
			this.photo = image;
			this.photoOpen = false;
			this.setState("thinking");
			this.sendSocketNotification("OUTFITCOACH_ANALYZE", { id: this.identifier, image });
		} catch (error) {
			Log.error(`[MMM-OutfitCoach] Camera failed: ${error.name} ${error.message}`);
			this.errorCode = "CAMERA";
			this.setState("error");
		}
	},

	ask (question) {
		if (this.state === "thinking" || this.state === "countdown") {
			return;
		}
		this.setState("thinking");
		this.sendSocketNotification("OUTFITCOACH_ASK", { id: this.identifier, question });
	},

	/**
	 * Open the camera, count down, take one photo and close the camera again.
	 * The camera is only on while this runs.
	 * @returns {Promise<string>} JPEG data URL.
	 */
	async capturePhoto () {
		if (!navigator.mediaDevices?.getUserMedia) {
			throw new Error("Camera access needs https or localhost");
		}
		const video = { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: "user" };
		if (this.config.cameraDeviceId) {
			video.deviceId = { exact: this.config.cameraDeviceId };
		}
		const stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });

		try {
			const element = document.createElement("video");
			element.muted = true;
			element.playsInline = true;
			element.srcObject = stream;
			await element.play();

			for (let seconds = this.config.countdown; seconds > 0; seconds--) {
				this.countdownValue = seconds;
				this.updateDom(0);
				await new Promise((resolve) => setTimeout(resolve, 1000));
			}
			this.countdownValue = 0;
			this.updateDom(0);

			return this.encodeFrame(element);
		} finally {
			stream.getTracks().forEach((track) => track.stop());
		}
	},

	encodeFrame (video) {
		let scale = Math.min(1, this.config.maxImageSize / Math.max(video.videoWidth, video.videoHeight));
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");

		// Shrink until the photo fits through the socket.
		for (let attempt = 0; attempt < 5; attempt++) {
			canvas.width = Math.round(video.videoWidth * scale);
			canvas.height = Math.round(video.videoHeight * scale);
			context.drawImage(video, 0, 0, canvas.width, canvas.height);
			const dataUrl = canvas.toDataURL("image/jpeg", this.config.jpegQuality);
			if (dataUrl.length <= this.maxPayloadLength) {
				return dataUrl;
			}
			scale *= 0.75;
		}
		throw new Error("Photo too large");
	}
});
