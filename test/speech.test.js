const test = require("node:test");
const assert = require("node:assert/strict");
const { SpeechToText, SpeechError } = require("../speech");

function audio (seconds) {
	return Buffer.alloc(Math.round(seconds * 16000) * 2, 1).toString("base64");
}

function fakeLoader (calls, text = " Mirror, how do I look? ") {
	return async () => async (samples, options) => {
		calls.push({ samples, options });
		return { text };
	};
}

test("transcribes audio and passes float samples to the model", async () => {
	const calls = [];
	const stt = new SpeechToText({}, fakeLoader(calls));
	assert.equal(await stt.transcribe(audio(1)), "Mirror, how do I look?");
	assert.equal(calls[0].samples.length, 16000);
	assert.ok(calls[0].samples instanceof Float32Array);
	assert.deepEqual(calls[0].options, {});
});

test("multilingual models get a language", async () => {
	const calls = [];
	const stt = new SpeechToText({ speechModel: "Xenova/whisper-tiny", speechLanguage: "arabic" }, fakeLoader(calls));
	await stt.transcribe(audio(1));
	assert.deepEqual(calls[0].options, { language: "arabic", task: "transcribe" });
});

test("the model loads only once", async () => {
	let loads = 0;
	const stt = new SpeechToText({}, async () => {
		loads++;
		return async () => ({ text: "hi" });
	});
	await Promise.all([stt.load(), stt.load()]);
	await stt.transcribe(audio(1));
	assert.equal(loads, 1);
});

test("bad audio is rejected before the model is used", async () => {
	const calls = [];
	const stt = new SpeechToText({}, fakeLoader(calls));
	for (const bad of [undefined, "not base64!", audio(0.05), audio(30)]) {
		await assert.rejects(stt.transcribe(bad), (error) => error instanceof SpeechError && error.code === "BAD_AUDIO");
	}
	assert.equal(calls.length, 0);
});

test("a second phrase while one is running is refused", async () => {
	let release;
	const stt = new SpeechToText({}, async () => () => new Promise((resolve) => {
		release = () => resolve({ text: "ok" });
	}));
	const first = stt.transcribe(audio(1));
	await new Promise((resolve) => setImmediate(resolve));
	await assert.rejects(stt.transcribe(audio(1)), (error) => error.code === "STT_BUSY");
	release();
	assert.equal(await first, "ok");
});

test("a missing package is reported and can be retried", async () => {
	let attempt = 0;
	const stt = new SpeechToText({}, async () => {
		attempt++;
		if (attempt === 1) {
			throw new SpeechError("STT_UNAVAILABLE", "not installed");
		}
		return async () => ({ text: "now it works" });
	});
	await assert.rejects(stt.transcribe(audio(1)), (error) => error.code === "STT_UNAVAILABLE");
	assert.equal(await stt.transcribe(audio(1)), "now it works");
});

test("model failures become STT_FAILED", async () => {
	const stt = new SpeechToText({}, async () => async () => {
		throw new Error("boom");
	});
	await assert.rejects(stt.transcribe(audio(1)), (error) => error.code === "STT_FAILED");
	assert.equal(stt.busy, false);
});
