# AI CAD

Describe a part in plain English and get a precise, printable 3D model.

    npm install
    npm run dev          # run the app
    npm test             # geometry, units and AI-loop tests
    npm run test:e2e     # drives the real window against a stand-in AI server
    npm run dist:mac     # builds dist/AI CAD-*.dmg

The AI runs locally and free through [Ollama](https://ollama.com). On first run the app says what's missing and downloads the model itself (`qwen3.5:9b`, 6.6 GB, wants 16 GB of memory). To do it by hand:

    ollama pull qwen3.5:9b

Claude is an optional alternative in Settings (Cmd+,) and needs an Anthropic API key.

Hold Space (or the mic button) to talk. Speech is recognised on this computer by Whisper, after a one-time 190 MB download inside the app.
To include voice in the end-to-end test: `VOICE_MODEL=path/to/ggml-small.en-q5_1.bin npm run test:e2e`

When a request is too vague to build, the app asks. Obvious gaps (`src/shared/vague.ts`, `src/shared/which.ts`) are caught instantly; the AI asks about the rest.

To score a local model on real requests: `EVAL_MODEL=qwen3.5:9b npx vitest run tests/local-ai.test.ts`

## Technology

Electron, React, TypeScript, Three.js, Replicad/OpenCascade, Zod, Ollama, and local Whisper speech recognition. This archive preserves the `complex-builds` development checkout.

## How it works

1. `src/main/local-agent.ts` (Ollama) or `src/main/agent.ts` (Claude) sends your words and the current model to the AI, which replies with structured parts, never with geometry.
   - Detailed things (a house, a truck, a robot) take a different route in `src/main/design/`. They start from the closest well-made example in `examples.ts`, and the AI only resizes, removes and adds *pieces* (`pieces.ts`), which attach to each other by side and percent instead of coordinates. "Twice as big" and "120 mm wide" are done by arithmetic, without the AI.
2. `src/shared/schema.ts` validates those parts and converts units. Saved files and manual edits use the same schema.
3. `src/main/kernel/build.ts` builds exact solids with OpenCascade in a worker thread and checks every step. Failures go back to the AI to correct.
4. `src/main/session.ts` owns the document, undo history and rollback. One request is one undo step.
5. `src/renderer` draws the result. It has no file, network or API key access.

## When something goes wrong

Problems are logged to the system log folder (Help > Show Log File); what the user asked for is never written there. A crashed window reloads without losing the model.

The app icon is drawn in `build/icon.svg`; `build/icon.png` (1024 px) is what electron-builder uses.

## Before distributing

- macOS: needs an Apple Developer ID, hardened runtime with the `com.apple.security.device.audio-input` entitlement, and notarization, otherwise Gatekeeper blocks it on other Macs.
- OpenCascade is LGPL-2.1. Its licence file ships inside the app (unpacked with the WASM), and the About box credits it.

## Project checks

```bash
npm run typecheck
npm test
npm run test:e2e
```

These commands are provided for local verification; the storage-archive operation did not rerun the application test suite. Local Ollama models, optional API credentials, installers, and dependency folders are not included.
