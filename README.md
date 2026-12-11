# AI CAD

Describe a part in plain English and get a precise, printable 3D model.

    npm install
    npm run dev          # run the app
    npm test             # geometry, units and AI-loop tests
    npm run test:e2e     # drives the real window against a stand-in AI server
    npm run dist:mac     # builds dist/AI CAD-*.dmg

The AI runs locally and free through [Ollama](https://ollama.com):

    ollama pull qwen3.5:9b     # 6.6 GB, wants 16 GB of memory

Claude is an optional alternative in Settings (Cmd+,) and needs an Anthropic API key.

Hold Space (or the mic button) to talk. Speech is recognised on this computer by Whisper, after a one-time 190 MB download inside the app.
To include voice in the end-to-end test: `VOICE_MODEL=path/to/ggml-small.en-q5_1.bin npm run test:e2e`

When a request is too vague to build, the app asks. Obvious gaps (`src/shared/vague.ts`, `src/shared/which.ts`) are caught instantly; the AI asks about the rest.

To score a local model on real requests: `EVAL_MODEL=qwen3.5:9b npx vitest run tests/local-ai.test.ts`

## How it works

1. `src/main/local-agent.ts` (Ollama) or `src/main/agent.ts` (Claude) sends your words and the current model to the AI, which replies with structured parts, never with geometry.
2. `src/shared/schema.ts` validates those parts and converts units. Saved files and manual edits use the same schema.
3. `src/main/kernel/build.ts` builds exact solids with OpenCascade in a worker thread and checks every step. Failures go back to the AI to correct.
4. `src/main/session.ts` owns the document, undo history and rollback. One request is one undo step.
5. `src/renderer` draws the result. It has no file, network or API key access.

## Before distributing

- macOS: needs an Apple Developer ID, hardened runtime with the `com.apple.security.device.audio-input` entitlement, and notarization, otherwise Gatekeeper blocks it on other Macs.
- OpenCascade is LGPL-2.1. Include its licence notice with the app.
