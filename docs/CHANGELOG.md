# ContentSkills Changelog

All notable local changes to this fork (`AVGibby/contentskills`) on top of `upstream/main` (`9db6bf1`) are recorded here.

## [2026-12-09] — Merged to `main`

### Machine-Wide Render Lock (`fix/machine-wide-render-lock`, `0e7e3b1`)
- Upgraded `pipeline/lock.mjs` to enforce a single machine-wide render lock (`~/.contentskills/render.lock`, waiters tracked in `~/.contentskills/render.waiters/`) with race-free stale takeover, half-written lock tolerance, in-process & child-process re-entrancy (`CONTENTSKILLS_MACHINE_LOCK_HOLDER`), and 1-minute wait progress heartbeats.
- Added CLI commands `node pipeline/lock.mjs --status [--json]` (shows holder + queued waiters in plain text) and `node pipeline/lock.mjs --run [--project <name>] [--timeout <min>] [--no-wait] -- <command...>` so external brand scripts join the exact same render queue.
- Wired `lockRender` / `lockMachine` into all 15 heavy pipeline scripts (`make`, `combine`, `lean-make`, `footage`, `frames`, `stills`, `sketch`, `patch`, `cut`, `trim`, `voice`, `transcribe`, `qa`, `style from`, `clip`) and passed `USERPROFILE` / `TEMP` / `TMP` through `pipelineEnv()`.
- Switched `packages/local/src/index.ts` to a single FIFO local queue (`createLocalQueue`) holding the machine lock before claiming jobs (optional `LOCAL_PARALLEL_QUICK=true` opt-in).
- Added multi-process tests in `packages/worker-render/test/machine-lock.spec.ts` and documented external `--run`/`--status` usage with a Python example in `README.md`.

### Multi-Brand Studios & Storyboard Links (`feature/brand-studio-multi-brand`, `18614ab`)
- Added multi-brand Brand Studios (`brands` table + immutable `workspace_slug`, `brand_slug` scoping on `brand_files`), directory page at `/studio`, per-brand studio at `/studio/[brand]`, `⋯` menu for primary switching and typed delete confirmation, and MCP tools (`contentskills_list_brands`, `contentskills_create_brand`, `contentskills_set_primary_brand`, plus optional `brand` parameter across brand tools).
- Added scheduled publish time (`post.time`) and ContentSkills storyboard linking + preview thumbnails (`post.project`, `post.projectThumb`) on the Weekly board, plus `?tab=storyboard|review|details` support on project pages and updated `skills/personal-brand-os/SKILL.md`.
- Added `<BrandAvatar>` on video project headers and left sidebar project rows via `ProjectBrand` metadata.
- Scoped `worker-render` carousel jobs by `brand_slug`.
- Added `suppressHydrationWarning` on `<body>` in `packages/web/src/app/layout.tsx` to avoid browser-extension attribute hydration noise.
- Neutralized brand examples to generic names (`Acme Studio` / `acme-studio` / `my-brand`).

### Windows Child Console Suppression (`feature/windows-hide-child-consoles`, `134cd1b`)
- Suppressed Windows child console window pop-ups when spawning Next.js (`packages/local/src/index.ts`) and pipeline child processes (`packages/worker-render/src/run-command.ts`, `packages/worker-render/windows/hide-child-windows.cjs`, `packages/worker-render/windows/sitecustomize.py`).
- Updated Windows job timeout cleanup in `run-command.ts` to terminate process trees with `taskkill /pid <pid> /t /f`.

### Voice Improvements & Chatterbox Scripts (`feature/voice-chatterbox`, `973ea31`)
- Added Kokoro v1.0 male-voice fallback (`.tools/voice-models-v1.0`) in `pipeline/voice.py` when a requested voice is not in `voices-v1.1-zh.bin`.
- Added `phonemize_with_lexicon()` and per-storyboard `voice.pronounce` IPA override support (plus `phones` cache invalidation in `voice.json`) with an empty `DEFAULT_PRONOUNCE = {}` so brand-specific pronunciations stay in brand storyboards.
- Added standalone `pipeline/voice_chatterbox.py` and `pipeline/voice_align.py` scripts (not yet wired into `pipeline/voice.mjs` or `commands.ts`).

### December Theme Pieces (`feature/theme-pieces-dec`, `a53d418`)
- Added new pieces:
  - `minimal/scenes`: `brain-weight`, `energy-share`, `neuron-fire`
  - `tech/overlays`: `catalog-doc`, `contact-sheet`
  - `tech/three`: `clip-archive` (default tags neutralized)
  - `ui/claude/overlays`: `desktop`
- Updated `comic/text/pieces/lower-third.js` (`x`, `width`, `roleColor` props) and `tech/three/pieces/frame-corridor.js` (`images` prop).
- Updated theme catalogs and rebuilt `packages/library/src/catalog.gen.json` for the combined catalog.

## [Baseline — `9db6bf1`] — 2026-12-09
- Synced `origin/main` to `upstream/main` (`9db6bf1`, `fix(web): show a sent note as being edited once its shot has been re-made since`).
