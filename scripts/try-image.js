"use strict";

/*
 * Try the AI without MagicMirror, camera or browser:
 *   node scripts/try-image.js photo.jpg ["Does this match?"] ...
 * The photo is only sent to the Ollama server from your config (default: this computer).
 */

const fs = require("node:fs");
const { Coach, CoachError } = require("../coach");

const [file, ...questions] = process.argv.slice(2);
if (!file) {
	console.error("Usage: node scripts/try-image.js <photo.jpg|png> [question ...]");
	process.exit(2);
}

const config = {};
if (process.env.OLLAMA_URL) config.ollamaUrl = process.env.OLLAMA_URL;
if (process.env.OLLAMA_MODEL) config.model = process.env.OLLAMA_MODEL;
if (process.env.USER_NAME) config.userName = process.env.USER_NAME;

const run = async () => {
	const coach = new Coach(config);
	const image = fs.readFileSync(file).toString("base64");

	let started = Date.now();
	console.log(`Compliment: ${await coach.analyze("cli", { image })}  (${((Date.now() - started) / 1000).toFixed(1)}s)`);

	for (const question of questions) {
		started = Date.now();
		console.log(`\nQ: ${question}\nA: ${await coach.ask("cli", { question })}  (${((Date.now() - started) / 1000).toFixed(1)}s)`);
	}
};

run().catch((error) => {
	console.error(error instanceof CoachError ? `${error.code}: ${error.message}` : error);
	process.exit(1);
});
