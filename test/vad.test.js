const test = require("node:test");
const assert = require("node:assert/strict");
const { UtteranceDetector, floatToInt16 } = require("../vad");

const RATE = 16000;
const FRAME = 800; // 50 ms

function frame (amplitude) {
	const samples = new Float32Array(FRAME);
	for (let i = 0; i < FRAME; i++) {
		samples[i] = amplitude * Math.sin(i / 5);
	}
	return samples;
}

function feed (detector, amplitude, ms) {
	let result = null;
	for (let t = 0; t < ms; t += 50) {
		result = detector.push(frame(amplitude)) ?? result;
	}
	return result;
}

test("a phrase followed by silence is returned once", () => {
	const detector = new UtteranceDetector({ sampleRate: RATE });
	assert.equal(feed(detector, 0.001, 1000), null);
	assert.equal(feed(detector, 0.2, 1500), null);
	const phrase = feed(detector, 0.001, 1200);
	assert.ok(phrase);
	assert.equal(phrase.reason, "silence");
	assert.ok(phrase.samples.length >= 1500 / 1000 * RATE);
});

test("silence and quiet noise never produce a phrase", () => {
	const detector = new UtteranceDetector({ sampleRate: RATE });
	assert.equal(feed(detector, 0.0005, 10000), null);
	assert.equal(feed(detector, 0.006, 10000), null);
});

test("a short click is dropped", () => {
	const detector = new UtteranceDetector({ sampleRate: RATE });
	feed(detector, 0.001, 500);
	feed(detector, 0.3, 100);
	assert.equal(feed(detector, 0.001, 2000), null);
});

test("a short pause inside a phrase does not end it", () => {
	const detector = new UtteranceDetector({ sampleRate: RATE });
	feed(detector, 0.2, 800);
	assert.equal(feed(detector, 0.001, 400), null);
	feed(detector, 0.2, 800);
	const phrase = feed(detector, 0.001, 1200);
	assert.ok(phrase.samples.length >= 2000 / 1000 * RATE);
});

test("a very long phrase is cut off", () => {
	const detector = new UtteranceDetector({ sampleRate: RATE, maxSpeechMs: 3000 });
	const phrase = feed(detector, 0.2, 5000);
	assert.equal(phrase.reason, "max");
});

test("reset forgets a phrase in progress", () => {
	const detector = new UtteranceDetector({ sampleRate: RATE });
	feed(detector, 0.2, 500);
	detector.reset();
	assert.equal(feed(detector, 0.001, 2000), null);
});

test("floatToInt16 converts and clips", () => {
	const out = floatToInt16(new Float32Array([0, 1, -1, 2, -2, 0.5]));
	assert.deepEqual(Array.from(out), [0, 32767, -32768, 32767, -32768, 16383]);
});
