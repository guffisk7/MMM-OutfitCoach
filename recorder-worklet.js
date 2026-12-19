// Runs in the browser's audio thread. Hands the microphone over in blocks of
// 50 ms (800 samples at 16 kHz) to MMM-OutfitCoach.js.
class OutfitCoachRecorder extends AudioWorkletProcessor {
	constructor () {
		super();
		this.block = new Float32Array(800);
		this.filled = 0;
	}

	process (inputs) {
		const channel = inputs[0]?.[0];
		if (channel) {
			for (let i = 0; i < channel.length; i++) {
				this.block[this.filled++] = channel[i];
				if (this.filled === this.block.length) {
					this.port.postMessage(this.block.slice());
					this.filled = 0;
				}
			}
		}
		return true;
	}
}

registerProcessor("outfitcoach-recorder", OutfitCoachRecorder);
