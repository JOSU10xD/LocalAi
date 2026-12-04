# Verdant · Offline AI — React Native + llama.cpp (MiniCPM-1B)

A beautiful, 100% offline AI chat app. The phone downloads one quantized
GGUF model (~656 MiB MiniCPM-1B Q4) once, then chats forever with **zero
internet, zero API keys, zero tracking** — inference runs on-device via
[llama.rn](https://github.com/mybigday/llama.rn) (llama.cpp) on CPU/GPU.

Warm paper-beige + deep pine-green design. Not another purple-gradient bot.

## ✨ Features

- **First-launch setup** — auto-detects missing model → one-tap download
  from Hugging Face with live % / MB / speed → auto-loads into memory → chat.
- **Real-time streaming** — tokens render word-by-word like ChatGPT.
- **Stop button, clear history, tok/s badge** in the header.
- **Agent system, not just a prompt:**
  - 4 personas (Everyday / Study / Code / Write) with tuned sampling params
  - Token-budgeted context window (`buildWindow`) — never overflows `n_ctx`
  - Rolling memory note folds old turns + extracts facts (`Remember:…`,
    names, goals) so long chats stay coherent
  - `AgentOrchestrator` isolates UI from native code → unit-tested with a
    fake engine (`__tests__/`)
- **4 switchable models** (MiniCPM-1B Q4 default, Lite Q3, Qwen Tiny, LFM3-1.7B) with
  per-model download/delete in the Models sheet.
- **Cloud build** — `.github/workflows/build-apk.yml` compiles NDK + Hermes +
  Gradle on GitHub servers; you just download the APK on your phone.

## 💾 Disk-space truth (your question)

| Location | Takes space | Size |
|---|---|---|
| **Your PC** | Only these code files | ~5–15 MB |
| **GitHub cloud** | SDK, NDK, Gradle, compilers | Runs on their servers, deleted after |
| **Your phone** | App + MiniCPM model | App size varies + ~656 MiB model |

You skip locally: Android Studio (~4GB), SDK (~12GB), NDK (~6GB),
Gradle cache (~8GB), emulators (~15GB) — **~35–45GB saved.** ✅

## 🚀 Get the APK (no PC build tools needed)

1. Push this folder to a free GitHub repo (`main` branch).
2. Open the repo → **Actions** → *Build Android APK (cloud)* → **Run workflow**.
3. Download **`verdant-release-apk`** artifact **on your Android phone**.
4. Install (allow *Install unknown apps*), open **Verdant**.
5. Tap **Download MiniCPM 1B** on Wi-Fi → wait → chat offline forever. ✈️

> APKs are signed with the debug key by default (perfect for personal
> sideloading). For Play Store, add `MYAPP_UPLOAD_*` secrets — see
> `android/app/build.gradle`.

## 🧠 Models

| In-app name | File | Source |
|---|---|---|
| MiniCPM 1B · Q4 *(default)* | Q4_K_M · 688,065,920 bytes | `openbmb/MiniCPM5-1B-GGUF` |
| MiniCPM 1B · Lite Q3 | Q3_K_M · 580,982,688 bytes | `mradermacher/MiniCPM5-1B-SFT-GGUF` |
| Qwen 0.5B · Q8 | Q8_0 · 675,710,816 bytes | `Qwen/Qwen2.5-0.5B-Instruct-GGUF` |
| LFM3-1.7B · Q4 | Q4_K_M · 1,099,627,808 bytes | `LiquidAI/LFM3-1.7B-GGUF` |

Update the pinned URL, exact size and SHA-256 together in `src/models.ts`.
Verified files land in the app-private `models/` directory.

## iOS & Android builds

- **iOS (macOS + Xcode):** The shared Xcode scheme is `Verdant` (`ios/Verdant.xcodeproj`, bundle ID `com.verdant.localai.dev`). Run `bash scripts/ios-debug.sh simulator` (or `simulator embedded`) on macOS with Xcode, CocoaPods, and Node 22.
- **Android (Windows / Linux / macOS):** Run `npm run android:release` on Windows (`scripts/build-android-release.ps1`) or `./gradlew assembleRelease` from `android/` with JDK 17, Android SDK 36, NDK `27.1.12297006`, and CMake `3.22.1`.

Based on [LocalAI](https://github.com/vivek123r/LocalAi). The evaluation pins live in `scripts/model-evaluation.json`. With Node 22+
and the matching llama.cpp server, run the following on a local machine.
The harness checks the exact files and binds inference to localhost. Desktop
results supplement simulator and iPhone measurements.

```powershell
node scripts/evaluate-models.mjs <llama-server> <model-directory> <output.json>
```

## 🛠 Project layout

```
src/
  App.tsx                 boot: check model → setup | chat
  theme.ts                appearance modes and contrast-adjusted palettes
  models.ts               GGUF catalog (URLs, sizes, ctx)
  agent/
    personas.ts           4 system prompts + sampling params
    memory.ts             token budget + rolling memory note (tested)
    orchestrator.ts       send/stream/stop/clear state machine (tested)
  services/
    llama.ts              llama.rn singleton (load/completion/stop/release)
    downloader.ts         resumable, staged model downloads with SHA-256 verification
    storage.ts            private SQLite and legacy migration
    documents.ts          immutable local source snapshots and citations
  components/             MessageBubble, ChatInput, ChatHeader,
                          PersonaChips, EmptyState, TypingDots
  screens/
    SetupScreen.tsx       first-launch download UX
    ChatScreen.tsx        chat + model sheet
android/                  RN 0.81 (Kotlin, New Arch, Hermes, largeHeap)
ios/                      RN 0.81 Xcode and CocoaPods project
__tests__/                Jest regression tests
.github/workflows/       Android APK, iOS IPA and MobAI simulator
```

## 🧑‍💻 Local dev (optional — not needed for the APK)

```bash
npm ci               # pulls RN + locked llama.rn native artifacts
npm run typecheck
npm run lint
npm test -- --runInBand
npx react-native run-android   # needs local SDK/NDK — or just use the cloud build
```

## ⚙️ Tuning the brain

- `src/services/llama.ts` — `n_ctx` (4096 default; 2048 for 3GB-RAM phones),
  `n_gpu_layers` (raise for Hexagon/Metal offload).
- `src/agent/personas.ts` — temperatures, `maxTokens`, system prompts.
- `src/agent/memory.ts` — `maxTokens` budget, `keepRecent` window.

## 🔒 Privacy

Inference, conversations, document extraction, citations, and photo sampling
run on-device. Model downloads and the explicit document Fetch and Refresh
actions use the network. Document requests contain the selected source URL.
Clear chat deletes its stored messages and leaves independently imported
documents available.

## 📄 License

MIT — model weights follow their own licenses (MiniCPM: Apache-2.0-family
open license; Qwen: Apache-2.0 — check Hugging Face pages before
redistributing weights).
