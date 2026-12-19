"use strict";

const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Coach, CoachError } = require("../coach");

// 1x1 JPEG header is enough: the coach only checks the signature and the alphabet.
const IMAGE = `data:image/jpeg;base64,/9j/${"A".repeat(40)}`;

let server;
let url;
let requests;
let handler;

beforeEach(async () => {
	requests = [];
	handler = (req, res, body) => {
		res.end(JSON.stringify({ message: { role: "assistant", content: `**Nice** reply ${requests.length}` } }));
	};
	server = http.createServer((req, res) => {
		let raw = "";
		req.on("data", (chunk) => (raw += chunk));
		req.on("end", () => {
			const body = JSON.parse(raw);
			requests.push({ url: req.url, body });
			res.setHeader("Content-Type", "application/json");
			handler(req, res, body);
		});
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	url = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
	server.closeAllConnections();
	await new Promise((resolve) => server.close(resolve));
});

const rejectsWith = (promise, code) => assert.rejects(promise, (error) => error instanceof CoachError && error.code === code);

test("analyze sends the photo once, with the system prompt and the name", async () => {
	const coach = new Coach({ ollamaUrl: `${url}/`, model: "test-model", userName: "Sam" });
	const reply = await coach.analyze("a", { image: IMAGE });

	assert.equal(reply, "Nice reply 1", "markdown asterisks are stripped");
	const { body } = requests[0];
	assert.equal(requests[0].url, "/api/chat");
	assert.equal(body.model, "test-model");
	assert.equal(body.stream, false);
	assert.equal(body.messages[0].role, "system");
	assert.match(body.messages[1].content, /Sam/);
	assert.deepEqual(body.messages[1].images, [IMAGE.split(",")[1]], "data URL prefix is removed");
});

test("follow-up questions reuse the conversation without sending the photo again", async () => {
	const coach = new Coach({ ollamaUrl: url });
	await coach.analyze("a", { image: IMAGE });
	await coach.ask("a", { question: "  Does it match?  " });

	const messages = requests[1].body.messages;
	assert.deepEqual(messages.map((m) => m.role), ["system", "user", "assistant", "user"]);
	assert.equal(messages[3].content, "Does it match?");
	assert.equal(messages[3].images, undefined);
});

test("a new photo with a question starts a fresh conversation", async () => {
	const coach = new Coach({ ollamaUrl: url });
	await coach.analyze("a", { image: IMAGE });
	await coach.ask("a", { question: "How about now?", image: IMAGE });

	assert.equal(requests[1].body.messages.length, 2);
});

test("conversations are separate per module instance and can be reset", async () => {
	const coach = new Coach({ ollamaUrl: url });
	await coach.analyze("a", { image: IMAGE });
	await rejectsWith(coach.ask("b", { question: "Hi?" }), "NO_IMAGE");

	coach.reset("a");
	await rejectsWith(coach.ask("a", { question: "Hi?" }), "NO_IMAGE");
});

test("the photo is forgotten after the conversation timeout", async () => {
	const coach = new Coach({ ollamaUrl: url, conversationTimeout: 20 });
	await coach.analyze("a", { image: IMAGE });
	await new Promise((resolve) => setTimeout(resolve, 40));
	await rejectsWith(coach.ask("a", { question: "Hi?" }), "NO_IMAGE");
});

test("history is trimmed but keeps the system prompt and the photo", async () => {
	const coach = new Coach({ ollamaUrl: url, maxHistoryMessages: 4 });
	await coach.analyze("a", { image: IMAGE });
	for (let i = 0; i < 6; i++) {
		await coach.ask("a", { question: `Question ${i}` });
	}

	const { messages } = requests.at(-1).body;
	assert.equal(messages[0].role, "system");
	assert.ok(messages[1].images, "the photo message is still there");
	assert.ok(messages.length <= 2 + 4 + 1);
	assert.equal(messages.at(-1).content, "Question 5");
});

test("a failed follow-up does not leave the question in the history", async () => {
	const coach = new Coach({ ollamaUrl: url });
	await coach.analyze("a", { image: IMAGE });

	handler = (req, res) => {
		res.statusCode = 500;
		res.end("boom");
	};
	await rejectsWith(coach.ask("a", { question: "Fails" }), "OLLAMA_ERROR");

	handler = (req, res) => res.end(JSON.stringify({ message: { content: "ok" } }));
	await coach.ask("a", { question: "Works" });
	const roles = requests.at(-1).body.messages.map((m) => m.role);
	assert.deepEqual(roles, ["system", "user", "assistant", "user"]);
});

test("input is validated before anything is sent", async () => {
	const coach = new Coach({ ollamaUrl: url, maxImageBytes: 100 });

	await rejectsWith(coach.analyze("a", {}), "NO_IMAGE");
	await rejectsWith(coach.analyze("a", { image: "not an image" }), "BAD_IMAGE");
	await rejectsWith(coach.analyze("a", { image: `data:image/jpeg;base64,/9j/${"A".repeat(200)}` }), "BAD_IMAGE");
	await rejectsWith(coach.ask("a", { question: "   " }), "NO_QUESTION");
	assert.equal(requests.length, 0);
});

test("a missing model is reported with its own code", async () => {
	handler = (req, res) => {
		res.statusCode = 404;
		res.end(JSON.stringify({ error: "model 'x' not found" }));
	};
	await rejectsWith(new Coach({ ollamaUrl: url }).analyze("a", { image: IMAGE }), "MODEL_MISSING");
});

test("a text-only model is reported with its own code", async () => {
	handler = (req, res) => {
		res.statusCode = 400;
		res.end(JSON.stringify({ error: "this model is missing data required for image input" }));
	};
	await rejectsWith(new Coach({ ollamaUrl: url }).analyze("a", { image: IMAGE }), "MODEL_NO_VISION");
});

test("an empty reply is an error", async () => {
	handler = (req, res) => res.end(JSON.stringify({ message: { content: "  " } }));
	await rejectsWith(new Coach({ ollamaUrl: url }).analyze("a", { image: IMAGE }), "OLLAMA_ERROR");
});

test("an unreachable server is reported", async () => {
	const closed = http.createServer();
	await new Promise((resolve) => closed.listen(0, "127.0.0.1", resolve));
	const { port } = closed.address();
	await new Promise((resolve) => closed.close(resolve));

	await rejectsWith(new Coach({ ollamaUrl: `http://127.0.0.1:${port}` }).analyze("a", { image: IMAGE }), "OLLAMA_UNREACHABLE");
});

test("a slow server times out", async () => {
	handler = () => {};
	await rejectsWith(new Coach({ ollamaUrl: url, requestTimeout: 50 }).analyze("a", { image: IMAGE }), "TIMEOUT");
});

test("a second request for the same instance is rejected while one is running", async () => {
	let release;
	handler = (req, res) => {
		release = () => res.end(JSON.stringify({ message: { content: "done" } }));
	};
	const coach = new Coach({ ollamaUrl: url });
	const first = coach.analyze("a", { image: IMAGE });
	await new Promise((resolve) => setTimeout(resolve, 30));

	await rejectsWith(coach.analyze("a", { image: IMAGE }), "BUSY");
	release();
	assert.equal(await first, "done");
});

test("warmUp asks Ollama to load the model and never throws", async () => {
	handler = (req, res) => res.end(JSON.stringify({ done: true }));
	assert.equal(await new Coach({ ollamaUrl: url, model: "m", keepAlive: "5m" }).warmUp(), true);
	assert.equal(requests[0].url, "/api/generate");
	assert.deepEqual(requests[0].body, { model: "m", keep_alive: "5m" });

	assert.equal(await new Coach({ ollamaUrl: "http://127.0.0.1:1", requestTimeout: 500 }).warmUp(), false);
});
