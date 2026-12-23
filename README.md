# MMM-OutfitCoach

A [MagicMirror²](https://github.com/MagicMirrorOrg/MagicMirror) module that acts as your personal stylist. Say "Mirror, how do I look?" (or tap a button). The mirror's camera takes one photo, and a **vision AI running on your own computer** compliments your outfit. Then you can ask follow-up questions, by voice or by tapping, such as "Would a belt help?" or "Is it good for today?".

![MMM-OutfitCoach screenshot](docs/screenshot.png)

## Highlights

- **Everything runs locally.** The AI is [Ollama](https://ollama.com) and the speech recognition is Whisper. No cloud service, no account, no API key, and nothing is sent to the internet.
- **Voice or touch.** A **Voice** button switches the microphone on and off. Every action also has a button, so the mirror works without a microphone.
- **Camera only when needed.** The camera is on for the countdown and the photo, then switched off.
- **Short memory.** The photo is kept in memory for the conversation only and is dropped when the answer disappears or after 5 minutes.
- **Outfit talk only.** The AI is told to speak about clothes, colours, fit, layering and accessories, never about your body, face, skin, age or identity.
- **Check what it saw.** The photo is shown above the answer. Tap it to enlarge it.
- **Works with other modules.** Notifications let other modules (a voice assistant, a motion sensor) start it, and the module reports each answer.

## Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Update](#update)
- [Configuration](#configuration)
- [Choosing a model](#choosing-a-model)
- [Using voice](#using-voice)
- [Controlling it from other modules](#controlling-it-from-other-modules)
- [Privacy and safety](#privacy-and-safety)
- [How it works](#how-it-works)
- [Try the AI without the mirror](#try-the-ai-without-the-mirror)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)

## Requirements

- MagicMirror² with Node.js 22 or newer. Developed and tested on MagicMirror² 2.39 (`develop`) with Node.js 24.
- A camera, and for voice a microphone, that the mirror's browser can use. On the mirror itself this is Electron. In another browser the page must be opened on `localhost` or over `https`.
- [Ollama](https://ollama.com) on this or another computer, with a **vision model** (see [Choosing a model](#choosing-a-model)).

A Raspberry Pi is too slow to run a vision model. Run Ollama on a stronger computer and point the module at it with `ollamaUrl`.

## Installation

1. Install [Ollama](https://ollama.com) and download a vision model (on the computer that will run the AI):

   ```bash
   ollama pull qwen2.5vl:7b
   ```

2. Install the module on the mirror:

   ```bash
   cd ~/MagicMirror/modules
   git clone https://github.com/guffisk7/MMM-OutfitCoach.git
   cd MMM-OutfitCoach
   npm ci --omit=dev
   ```

   `npm ci` adds the speech package used for voice. Voice is optional. If you do not want it, set `voice: false` and skip `npm ci`.

3. Add the module to `config/config.js` (see [Configuration](#configuration)) and restart MagicMirror². The first start downloads the small speech model (about 40 MB) once. The AI model is loaded in the background, so the first answer is not slower than the next ones.

## Update

```bash
cd ~/MagicMirror/modules/MMM-OutfitCoach
git pull
npm ci --omit=dev
```

Then restart MagicMirror². See the [changelog](CHANGELOG.md) for what changed.

## Configuration

A minimal example for your `config/config.js`:

```js
{
  module: "MMM-OutfitCoach",
  position: "middle_center",
  config: {
    model: "qwen2.5vl:7b"
  }
},
```

### Options for the display

These are used in the browser.

| Option           | Default     | Description                                                                                                 |
| ---------------- | ----------- | ----------------------------------------------------------------------------------------------------------- |
| `countdown`      | `3`         | Seconds to get ready before the photo is taken.                                                             |
| `maxImageSize`   | `768`       | Longest side of the photo in pixels. Smaller is faster.                                                     |
| `jpegQuality`    | `0.8`       | JPEG quality from 0 to 1.                                                                                   |
| `cameraDeviceId` | `""`        | Pick a specific camera. Empty uses the default one.                                                         |
| `displayTime`    | `30000`     | How long an answer stays on screen (ms). The photo is forgotten when it goes away.                          |
| `quickQuestions` | 3 questions | Buttons shown under an answer. Set `[]` to hide them.                                                       |
| `speak`          | `false`     | Read answers aloud with the browser's speech synthesis.                                                     |
| `voice`          | `true`      | Show the voice button. Also read by the server: `false` never loads the speech model.                       |
| `startListening` | `false`     | Start with the microphone already on.                                                                       |
| `wakeWord`       | `"mirror"`  | Word that starts a spoken command. `""` reacts to every sentence.                                           |
| `debug`          | `false`     | Show the microphone level and everything the speech model heard, including ignored phrases. For setting up. |
| `animationSpeed` | `400`       | Fade speed (ms).                                                                                            |

### Options for the AI

These are read by the server part of the module from your `config.js`. They are never taken from the browser, so a page cannot point the module at another address.

| Option                | Default                    | Description                                                                                                |
| --------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `userName`            | `""`                       | Name the AI uses once in its compliment.                                                                   |
| `ollamaUrl`           | `http://127.0.0.1:11434`   | Address of Ollama, for example `http://192.168.1.20:11434`.                                                |
| `model`               | `gemma3:4b`                | Any Ollama model that accepts images.                                                                      |
| `keepAlive`           | `"30m"`                    | How long Ollama keeps the model in memory after use.                                                       |
| `requestTimeout`      | `120000`                   | Give up after this many ms.                                                                                |
| `conversationTimeout` | `300000`                   | Forget the photo after this many ms of silence.                                                            |
| `maxHistoryMessages`  | `8`                        | How many recent messages of the conversation are sent along with the photo.                                |
| `temperature`         | `0.7`                      | Higher is more varied.                                                                                     |
| `maxTokens`           | `220`                      | Longest answer. Keeps the answers short enough for a mirror.                                               |
| `speechModel`         | `"Xenova/whisper-tiny.en"` | Whisper model. `"Xenova/whisper-base.en"` is more accurate. Models without `.en` support other languages. |
| `speechLanguage`      | `""`                       | Language name for multilingual models, for example `"arabic"`.                                             |

To use Ollama on another computer, start it there with `OLLAMA_HOST=0.0.0.0` and only on a network you trust.

## Choosing a model

Bigger vision models describe clothes more accurately and invent fewer details. The table shows what was seen on a test machine (NVIDIA RTX 4060 laptop GPU with 8 GB, Ollama).

| Model          | Size   | Notes                                                                                                                                                                       |
| -------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gemma3:4b`    | 3.4 GB | The default. Light and fast, but it sometimes gets clothes wrong or invents details.                                                                                        |
| `qwen2.5vl:7b` | 6 GB   | Recommended if it fits in your memory. It read layers and colours correctly in testing and fits fully on an 8 GB GPU. About 20 s for the first answer while it loads, then about a second. |

The first request after Ollama starts includes loading the model into memory. The module asks Ollama to load it at startup, and `keepAlive` keeps it there.

## Using voice

Tap **Voice** to switch the microphone on, and tap it again to switch it off. While it is on:

| Say                                                                         | Effect                                               |
| --------------------------------------------------------------------------- | ---------------------------------------------------- |
| "Mirror, how do I look?" or "Mirror, rate my outfit"                        | Take a photo and give a compliment.                  |
| "Mirror, does this jacket go with these jeans?"                             | Take a photo, then answer the question.              |
| Any question while an answer is on screen, for example "Would a belt help?" | Answer about the same photo. No wake word is needed. |
| "Take a new photo"                                                          | Take another photo.                                  |
| "Never mind" or "Stop"                                                      | Close the answer.                                    |

A question is sent about a second after you stop talking.

- The microphone is ignored while the mirror counts down, thinks or speaks (`speak: true`), so it does not hear itself.
- Only spoken phrases are transcribed. The module looks for the start and end of a phrase in the browser and sends nothing during silence.
- The last understood phrase is shown under the button.
- Set up the wake word with `debug: true`: it shows the live microphone level and the text of every phrase, including ignored ones. If your voice is not picked up, check that the level goes above the number it needs. If "mirror" is misheard, try `speechModel: "Xenova/whisper-base.en"` or `wakeWord: ""`.

## Controlling it from other modules

Send a notification from any module (for example a voice assistant or a motion sensor):

| Notification          | Payload                                | Effect                                          |
| --------------------- | -------------------------------------- | ----------------------------------------------- |
| `OUTFITCOACH_ANALYZE` | none                                   | Count down, take a photo and give a compliment. |
| `OUTFITCOACH_ASK`     | `"Does this match?"` or `{ question }` | Ask about the current photo.                    |
| `OUTFITCOACH_VOICE`   | `true`, `false` or none                | Switch the microphone on, off or toggle it.     |

The module sends `OUTFITCOACH_RESULT` with `{ text }` whenever it has an answer.

## Privacy and safety

- **Photos:** one photo per conversation, held in memory in the browser and in the server. It is never written to disk and never logged. It goes only to the Ollama address in your config.
- **Audio:** only detected phrases are sent from the browser to the MagicMirror server, transcribed there, and thrown away. Audio is not stored. The server logs error codes, never what was said or the answers. If you open the mirror from another device, the audio and the photo travel over that connection, so use a network you trust.
- **Camera and microphone:** the camera is only on during the countdown and the photo. The microphone is only on while the Voice button shows it is on.
- **The AI is told:** to talk about clothes only and never about body, weight, face, skin, age, attractiveness or identity. A small language model can still ignore its instructions or invent details, so treat the answers as friendly suggestions, not facts. Use the photo preview to check what it saw.
- **No face recognition yet.** The module does not identify people.

## How it works

```text
 browser (MagicMirror page)                    MagicMirror server (node_helper)
 ┌──────────────────────────────┐   socket.io   ┌───────────────────────────────┐
 │ camera ─► one photo (JPEG)   │ ────────────► │ coach.js ──► Ollama (vision)  │
 │ microphone ─► phrase finder  │ ────────────► │ speech.js ─► Whisper (local)  │
 │ intent.js: text ─► action    │ ◄──────────── │                               │
 └──────────────────────────────┘   answers     └───────────────────────────────┘
```

| File                   | What it does                                                                                     |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `MMM-OutfitCoach.js`   | The module in the browser: screens, camera, microphone, buttons.                                 |
| `node_helper.js`       | Connects the browser to the AI and to speech recognition. Reads the server settings from config. |
| `coach.js`             | Talks to Ollama, keeps the conversation, validates photos. No MagicMirror dependency.            |
| `speech.js`            | Local speech to text with Whisper. No MagicMirror dependency.                                    |
| `vad.js`               | Finds spoken phrases in the microphone stream. Runs in the browser, also tested in Node.js.      |
| `intent.js`            | Turns a transcript into an action (take a photo, ask, close). Runs in the browser, also tested.  |
| `recorder-worklet.js`  | Hands microphone audio to the module in small blocks.                                            |
| `scripts/try-image.js` | Try the AI on a photo file without the mirror.                                                   |

## Try the AI without the mirror

```bash
node scripts/try-image.js photo.jpg "Does this match?"
```

Optional environment variables: `OLLAMA_URL`, `OLLAMA_MODEL` and `USER_NAME`.

## Troubleshooting

| Message on the mirror                   | What to do                                                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| "I could not use the camera"            | Check the camera is connected and the browser may use it. Over the network the mirror page needs https.                  |
| "I cannot reach the local AI"           | Start Ollama and check `ollamaUrl`.                                                                                      |
| "The AI model is not installed"         | Run `ollama pull <model>` for the `model` in your config.                                                                |
| "This model cannot look at pictures"    | Choose a vision model such as `qwen2.5vl:7b`.                                                                            |
| "The AI took too long to answer"        | The model may still be loading, or does not fit in memory. Try again, or choose a smaller model.                         |
| "I could not use the microphone"        | Check the microphone is connected and allowed. Over the network the mirror page needs https.                             |
| "Voice is not available"                | Run `npm install` in the module folder, then restart MagicMirror².                                                       |
| It does not react when I speak          | Set `debug: true` and look at the microphone level. Speak closer, or raise the microphone volume in your system settings. |
| It hears me but nothing happens         | Say the wake word first ("Mirror, ..."). Check the heard text with `debug: true`.                                        |
| The answer describes my clothes wrongly | Tap the photo to see what the AI saw (light, distance, cropping). Try a bigger model.                                    |

The Electron window of MagicMirror hides the mouse cursor on purpose. To try the module with a mouse, open the mirror's address (`http://localhost:8080` by default) in a normal browser while MagicMirror runs in `serveronly` mode.

## Development

```bash
npm install
npm test
node --run lint
```

The tests use a fake Ollama server and a fake speech model, so they need no GPU, no camera and no microphone.

## Roadmap

- [x] Talk to it with a voice, with a tap/voice toggle, using local speech recognition.
- [ ] Recognise who is standing at the mirror with local face recognition, so each person gets their own name and history.
- [ ] More languages for the text on the screen and for the AI.
- [ ] Tighter instructions and an evaluation set of photos to measure wrong descriptions.

## Contributing

Bug reports, ideas and pull requests are welcome. Please run `npm test` before opening a pull request and describe what you tested.

## License

MIT, see [LICENSE](LICENSE).
