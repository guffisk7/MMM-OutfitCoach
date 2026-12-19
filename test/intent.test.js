const test = require("node:test");
const assert = require("node:assert/strict");
const { parse, clean } = require("../intent");

test("wake word and an outfit check starts a photo", () => {
	assert.deepEqual(parse("Mirror, how do I look today?"), { type: "analyze" });
	assert.deepEqual(parse("Hey mirror, rate my outfit"), { type: "analyze" });
	assert.deepEqual(parse("OK Mirror."), { type: "analyze" });
	assert.deepEqual(parse("Mirror, take a new photo"), { type: "analyze" });
});

test("without the wake word nothing happens while idle", () => {
	assert.equal(parse("how do I look today"), null);
	assert.equal(parse("I think the mirror is dirty"), null);
	assert.equal(parse("what is for dinner"), null);
});

test("an empty wake word listens to everything", () => {
	assert.deepEqual(parse("how do I look", { wakeWord: "" }), { type: "analyze" });
});

test("a question before any photo keeps the question", () => {
	assert.deepEqual(parse("Mirror, does this jacket go with these jeans?"), {
		type: "ask",
		question: "does this jacket go with these jeans?"
	});
});

test("while an answer is shown no wake word is needed", () => {
	const active = { active: true };
	assert.deepEqual(parse("would a belt help?", active), { type: "ask", question: "would a belt help?" });
	assert.deepEqual(parse("how do I look in this", active), { type: "ask", question: "how do I look in this" });
	assert.deepEqual(parse("take a new photo", active), { type: "analyze" });
	assert.deepEqual(parse("never mind", active), { type: "dismiss" });
	assert.deepEqual(parse("Mirror, stop", active), { type: "dismiss" });
});

test("noise and one-word fragments are ignored", () => {
	assert.equal(parse("[BLANK_AUDIO]", { active: true }), null);
	assert.equal(parse("Thank you.", { active: true }), null);
	assert.equal(parse("you", { active: true }), null);
	assert.equal(parse("hmm", { active: true }), null);
	assert.equal(parse("", { active: true }), null);
	assert.equal(parse(undefined), null);
});

test("long questions are shortened", () => {
	const intent = parse(`mirror, ${"does this match ".repeat(50)}`);
	assert.equal(intent.type, "ask");
	assert.ok(intent.question.length <= 300);
});

test("a wake word with special characters is safe", () => {
	assert.deepEqual(parse("a.b, how do I look", { wakeWord: "a.b" }), { type: "analyze" });
	assert.equal(parse("axb, how do I look", { wakeWord: "a.b" }), null);
});

test("clean removes markers", () => {
	assert.equal(clean(" [MUSIC] hello  (laughs) there *click* "), "hello there");
});
