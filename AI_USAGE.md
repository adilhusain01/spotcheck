# How AI was used

The idea, its prior-art checks and the code were developed with an AI coding assistant working under Adil's direction during the hackathon. Adil chose the idea and the target customers, and decides what ships.

- Written with AI assistance and reviewed: every file in `src/`, `server.mjs`, `scripts/`, `public/`, `dev/` and the Android app in `android/`.
- Written by hand: the demo video narration (recorded by Adil).
- At runtime the product itself uses AI: a vision model reads camera frames into fixed fields, and a language model plans which cameras to buy from and phrases the final answer (`src/vision.mjs`, `src/planner.mjs`).
