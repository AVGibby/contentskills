# ContentSkills Changelog

All notable local changes to this fork (`gibbydevelopments/contentskills`) on top of `upstream/main` (`9db6bf1`) are recorded here.

## [2026-12-16] — Upstream Sync (`update/upstream-2026-12-16`, `25b58d6`) — Merged to `main`
- Synced 9 upstream commits (`e964eaf..003a60a`): 13 new 3D edit effects (`library/_shared/edit-fx/3d/*.js` + clips/sheets), unified Effects tab in `packages/web/src/app/(app)/library/[...slug]/theme-view.tsx`, and 5 new platform walkthrough skills (`skills/automate-*/SKILL.md`).
- Added private theme custom caption-style support (`packages/api/src/lib/caption-styles.ts`, `theme-file.service.ts`, `packages/library/src/custom-theme.ts`), storyboard player audio/SFX playback (`packages/preview/static/storyboard-player.html`), frame-rate-preserving trims (`pipeline/trim.mjs`), and loud-voice SFX mix fix (`pipeline/sounds.py`).
- Resolved the single generated-file conflict in `packages/library/src/catalog.gen.json` via `npm run library:build` (3,079 items); verified our machine-wide render lock (`pipeline/trim.mjs`), Brand Studio, auto-approve, and BSF disclaimer end card stayed intact.

## [2026-12-14] — Bite-Sized Finance Disclaimer End Card (`feat/bsf-disclaimer-end-card`, `7cca098`, REQ-002) — Merged to `main`
- Added swappable 11-channel disclaimer lookup table (`settings/bsf-disclaimers.json`) covering `en`, `es`, `pt`, `zh` (Simplified), `zh-TW` (Traditional, `@BiteSizedFinanceTW`), `de`, `fr`, `ja`, `ko`, `hi`, and `ar`; edits take effect on the next export with no template rebuild or server restart.
- Added automatic 3.2-second high-contrast disclaimer end-card renderer and FFmpeg concat appender (`pipeline/bsf-disclaimer.mjs`) with Chrome offline rendering, RTL support for Arabic, anti-orphan wrapping across all scripts, and `disclaimer-card.json` audit output.
- Wired automatic attachment into `pipeline/make.mjs` (before QA) and `pipeline/lean-make.mjs` for every `bitesizedfinance` export, with 5 unit + real Chrome/FFmpeg end-to-end tests (`pipeline/bsf-disclaimer.test.mjs`).

## [2026-12-14] — Native Post-Render Auto-Approve & Audit Log (`feat/native-auto-approve`, `b2a3e6d`, REQ-001) — Merged to `main`
- Added `projects.approved_by` and append-only `approval_log` migration (`supabase/migrations/20261214000000_auto_approval_log.sql`).
- Allowed valid storyboards (0 problems, 0 open notes) of `auto_approve = true` brands to start `make` without a manual approval or bot `approve_project` step (`packages/api/src/services/job.service.ts`).
- Added post-render quality gate (`packages/worker-render/src/auto-approve.ts`, `run-job.ts`): verifies `out/cut.mp4` + 0 QA `FAIL`s (Bite-Sized Finance & all auto-approve brands) and integrated loudness `> -20 LUFS` (Ape Chill Music), auto-approving as `approver = 'system'` and logging to `approval_log` on pass, or keeping failed videos unapproved and flagged.
- Updated `summarizeBrandAttention` (`packages/web/src/app/(app)/studio/brands-list.tsx`) to respect `brand.autoApprove` so auto-approve brands don't show manual `"needs approval"` flags while failed renders/checks remain flagged.

## [2026-12-14] — Long-Render Stability & 3-Hour Timeout (`fix/long-render-stability`, `dae1bbd`) — Merged to `main`
- Raised default `JOB_TIMEOUT_MINUTES` from `45` to `180` (3 hours) in `packages/local/src/index.ts` and `packages/worker-render/src/index.ts` so long 2–3+ minute talking-head renders finish in one run.
- Staggered headless Chrome worker startup in `pipeline/combine.mjs` (`drawFrames`) so all workers finish `Page.navigate` / WebGL initialization before any worker starts heavy SwiftShader rendering.
- Added up to 3 automatic attempts in `pipeline/browser.mjs` (`openDraft`) on transient Chrome startup/connect/`Page.navigate` timeouts.

## [2026-12-13] — Preserve Queued Jobs Across Restarts (`fix/preserve-queued-on-restart`, `818a536`) — Merged to `main`
- Updated `packages/local/src/index.ts` so startup only marks interrupted `running` jobs as failed, preserving `queued` jobs in their saved `queue_order` and calling `kickPump()` once listening so queued jobs resume automatically.

## [2026-12-13] — Brand-Initials Prefix Matching (`feat/brand-prefix-match`, `dea77e5`) — Merged to `main`
- Added shared `resolveProjectBrand` helper (`packages/api/src/services/studio.service.ts`) used by both `project.service.ts` and `job.service.ts` to match unlinked projects by unique 3+ letter brand-initials prefix (e.g. `bsf-*` → Bite-Sized Finance, `wgw-*` → What's Gibby Watching, `pcj-*` → Paws, Claws, & Jaws) while refusing ambiguous acronyms.

## [2026-12-13] — Brand Avatars on My Videos Cards (`feat/my-videos-card-avatars`, `95a18b5`) — Merged to `main`
- Added `<BrandAvatar brand={project.brand} size={24} />` beside the title/slug on every card in `packages/web/src/app/(app)/projects/projects.tsx`.

## [2026-12-13] — Upstream Sync (`update/upstream-2026-12-13`, `7220803`) — Merged to `main`
- Synced 18 upstream commits (`5a5e131..e964eaf`): 30 new designed edit effects (`myth_marker`, `poll_glass`, `streak_grid`, `top_3_podium`, `coming_soon_splitflap`, etc. — catalog now 3,066 items), FFmpeg caption burning + empty-frame skipping in `lean-make` (`pipeline/captions-simple.mjs`), browser network/cookie/preview security hardening (`pipeline/net-guard.mjs`), and caption/footage timing polish.
- Resolved 4 conflicts (`pipeline/clip.mjs`, `pipeline/lean-make.mjs`, `pipeline/style.mjs`, `packages/library/src/catalog.gen.json`), keeping our machine-wide render lock and custom theme pieces intact.

## [2026-12-13] — Stable Video Playback Across Background Polling (`fix/stable-video-playback`, `4e731f7`) — Merged to `main`
- Added `useStableMediaUrl` (`packages/web/src/lib/stable-media-url.ts`) and wired it into `<video>` players in Brand Studio (`studio.tsx`), Project Review (`review-mode.tsx`), and Renders (`renders.tsx`) so 15-second background query refetches minting fresh `?expires=...&signature=...` URLs no longer reload and pause videos mid-playback.

## [2026-12-13] — Render Queue Pause & Resume (`feat/queue-pause`, `16a602e`) — Merged to `main`
- Added `POST /v1/queue/pause` (`after_current` / `stop_current`) and `POST /v1/queue/resume` (`packages/api-schema/src/modules/jobs.ts`, `packages/api/src/services/job.service.ts`, `packages/api/src/routes/job.routes.ts`, `packages/local/src/index.ts`), plus `paused` state on `GET /v1/queue`.
- Added **Pause after current job**, **Pause & stop current job** (with confirmation), **Resume queue**, and paused banner on `/queue` (`packages/web/src/app/(app)/queue/queue-view.tsx`) and a `⏸` indicator beside the sidebar queue count (`packages/web/src/components/shell.tsx`).

## [2026-12-13] — Per-Brand Auto-Approve Toggle & Scoped Agent Approval (`feat/brand-auto-approve`, `c77c0ae`) — Merged to `main`
- Added `brands.auto_approve` (`boolean not null default false`) migration (`supabase/migrations/20261213000000_brand_auto_approve.sql`) and human-only `POST /v1/brands/:slug/auto-approve` (`auth: 'session'`).
- Scoped `POST /v1/projects/:name/approval` and `POST /v1/projects/:name/final` so non-session callers (API keys / MCP agents) succeed only on projects linked to a brand with `auto_approve = true` (returning `403 session_required` for every other brand).
- Added scoped MCP tools `contentskills_approve_project` and `contentskills_finish_project` (`packages/mcp-server/src/tools/project.tools.ts`) and an **Auto-approve** toggle switch (with confirmation modal) + badge on `/studio` brand cards (`packages/web/src/app/(app)/studio/brands-list.tsx`).

## [2026-12-12] — Live Active-Edit Spinners on Cards (`feat/active-edit-card-spinner`, `f7127d6`) — Merged to `main`
- Added `.cs-card-spin` live active-job spinners in `packages/web/src/app/globals.css`, **My videos** card bottom-right corners (`projects.tsx`), left sidebar `MY VIDEOS` row top-right corners (`shell.tsx`), and **Brand Studios** card top-right corners beside `⋯` (`brands-list.tsx`), plus inline spinners in `rendering` / `working` pills (`studio.tsx`, `brands-list.tsx`).

## [2026-12-12] — Scrollable Brand Studio Weekly Board Cards (`feat/studio-scrollable-post-list`, `7dc03d6`) — Merged to `main`
- Made the existing left post-card column on Brand Studio's Weekly Board (`.cs-board-list`) a scrollable viewport-height pane (`max-height: calc(100dvh - 180px); overflow-y: auto`) with a sticky center preview (`.cs-board-preview`) in `packages/web/src/app/globals.css` and `packages/web/src/app/(app)/studio/studio.tsx`, keeping the 3-column layout unchanged.

## [2026-12-11] — Project Storyboard/Review Back-Navigation Links (`feat/project-back-links`, `faeb718`) — Merged to `main`
- Added a back-navigation row above the title in Storyboard and Details views (`packages/web/src/app/(app)/projects/[name]/project-view.tsx`) linking to `← <Brand Name> Studio · Brand Studios · My videos` (or `← My videos` for unbranded videos), and updated the Review slim header to link directly back to the brand's Weekly Board.

## [2026-12-11] — Brand Studio Weekly Board Live Status (`fix/studio-live-post-status`, `bbc1882`) — Merged to `main`
- Updated `packages/web/src/app/(app)/studio/studio.tsx` so linked Weekly Board posts without a delivered `video.mp4` or `Scheduled`/`Published` status automatically show their linked ContentSkills project's live status (`Ready to watch`, `1 note to do`, `Being made…`, `Needs your approval`, `Finished`) and add a direct `Watch & review →` button once rendered.

## [2026-12-11] — Brand Studio Priority Reconciliation (`fix/brand-studio-priority-reconcile`, `1a90285`) — Merged to `main`
- Exposed `deliveredProjects` on `BrandSummary` (`packages/api-schema/src/modules/brand.ts`, `packages/api/src/services/studio.service.ts`) for linked ContentSkills projects whose Brand Studio post already has delivered media (`video.mp4` / slides) or a finished status (`Rendered & Ready`, `Scheduled`, `Published`).
- Updated `packages/web/src/app/(app)/studio/brands-list.tsx` so already-delivered Brand Studio projects do not trigger stale `needs approval`, `failed`, or `ready to watch` badges (while active renders and open notes still show).

## [2026-12-11] — Brand Studio Priority Badges & Attention-First Sorting (`feature/brand-studio-priority-badges`, `eeccfe6`) — Merged to `main`
- Added live clickable priority badges (`needs approval`, `failed`, `open notes`, `ready to watch`, `rendering`) on `/studio` Brand Studio cards (`packages/web/src/app/(app)/studio/brands-list.tsx`), staying quiet when a brand has no items needing attention.
- Auto-sorted the Brand Studios grid by priority (**Needs approval → Failed → Open notes → Ready to watch → Rendering**) and added a top-level `N need approval` pill in the page header.

## [2026-12-10] — Queue & Multi-Slot Hardening (`fix/queue-hardening`, `4919f5e`) — Merged to `main`
- Added `/.pipeline-slot-*/` to `.gitignore` and synced existing/configured `.pipeline-slot-2..4` directories at local server startup with memoized `ensureSlotDir` promises.
- Serialized multi-slot worker job reservation (`reserveNextRunnable`) and tracked active `project_id` / carousel teardown in `packages/local/src/index.ts` so concurrent worker fibers never claim the same job or overwrite each other's `AbortController`, and wired `queue.close()` + Windows `taskkill /t /f` into `SIGINT`/`SIGTERM` shutdown.
- Guarded `run-job.ts` and `carousel.ts` background `step`/heartbeat writes with `.where('status', '=', 'running')` and persisted final cancellation logs even when `POST /v1/jobs/:id/cancel` flips status to `'failed'` first.
- Matched `workspaceSlug` (legacy `'default'` workspace) in `job.service.ts` `resolveQueueBrand` so carousel renders on a promoted-away legacy default brand still show the right brand name and avatar in `/queue`.
- Added Windows NTFS `EPERM`/`EACCES`/`EBUSY` write fallback in `pipeline/lock.mjs` `setMaxConcurrent`.

## [2026-12-10] — Full Screen Video Preview Fit (`fix/fullscreen-video-contain`, `dbd15dd`) — Merged to `main`
- Added `:fullscreen` and `:-webkit-full-screen` CSS rules in `packages/web/src/app/globals.css` enforcing `object-fit: contain !important; background: var(--cs-stage); border-radius: 0 !important;` so 9:16 vertical videos fit top-to-bottom instead of stretching across widescreen monitors.
- Updated Library modal `<video controls>` previews in `packages/web/src/app/(app)/library/[...slug]/theme-view.tsx` from `objectFit: 'cover'` to `objectFit: 'contain'`.

## [2026-12-09] — Render Queue Sidebar Placement & Always-On Badge (`9deb784`, `a6ee2d6`) — Merged to `main`
- Placed **Render queue** at the bottom of the left sidebar navigation (`packages/web/src/components/shell.tsx`).
- Updated the right-side sidebar badge to always display `{queueCount} / {queueSlots}` (e.g., `0 / 1`, `0 / 2`, `12 / 1`).

## [2026-12-09] — Render Queue UI, MCP Controls & Concurrency Dial (`feature/render-queue-ui`, `6fa9ccc`) — Merged to `main`
- Added `queue_order` column & index on `public.jobs` (`supabase/migrations/20261209000000_job_queue_order.sql`) and replaced the local FIFO Promise chain in `packages/local/src/index.ts` with a DB-ordered, multi-slot worker pool that re-reads priority order right before claiming each job.
- Upgraded `pipeline/lock.mjs` to support configurable concurrent render slots (`1..4`, default `1`, persisted in `~/.contentskills/render.config.json`), `exclusiveSlot` pooling with isolated `.pipeline-slot-N` run folders, and safe dial-down draining.
- Added queue endpoints (`GET /v1/queue`, `PUT /v1/queue/order`, `POST /v1/jobs/:id/cancel`, `PUT /v1/queue/settings`) and `AbortSignal` process-tree cancellation in `packages/worker-render` so both queued and actively running renders can be cancelled cleanly.
- Added MCP tools (`contentskills_get_render_queue`, `contentskills_reorder_render_queue`, `contentskills_cancel_job`) so agents can inspect, reorder, and cancel jobs when away from the computer.
- Added the `/queue` **Render queue** page and live sidebar count badge in `packages/web` (drag-and-drop + Top/↑/↓ reordering, cancel queued / stop running with confirmation, external lock & waiter visibility, and the 1–4 allowable renders Select → Apply → Confirm dial).

## [2026-12-09] — Upstream Sync (`update/upstream-2026-12-09`, `c1b5ccc`) — Merged to `main`
- Merged 22 upstream commits (`9db6bf1..5a5e131`):
  - Two new base themes: `newsprint` and `phosphor` (`#88`), plus their skills.
  - 14 new edit effects: 7 2D effects (`layers`, `sunset`, `scrapbook`, `neon`, `slice`, `city`, `schedule`, `#84`) and 7 3D effects (`claw`, `inflate`, `unbox`, `shatter`, `castle`, `origami`, `domino`, `#92`).
  - Caption safe-zone fixes across base themes (`#97`, `#99`, `#100`) and automatic shrinking when captions exceed the safe zone (`#102`).
  - Storyboard checker improvements for malformed list entries and unknown candidate fields (`#90`, `#94`, `#95`, `#98`).
  - `pipeline/lean-make.mjs`: unique temp dir + guard preventing overwriting stock `out/cut.mp4` / `out/final.mp4` (`#32`), combined with our `lockRender(project)`.
  - `pipeline/sounds.py`: music bed now audible under footage with no voice (`#101`); `pipeline/theme-test.mjs` step reporting (`#57`).
  - `packages/web` Settings page: real MCP connect URL on hosts that keep `MCP_URL` secret (`#103`) + custom connection name (`580c937`).
  - Skills updates (`personal-brand-os` description under 1,024 chars `#96`, `generate` ledger & animate fixes `#56`/`#58`, `setup` & docs `#77`/`#86`/`#87`).
- Regenerated `packages/library/src/catalog.gen.json` (20 themes, 3036 items, keeping our December pieces + Brand Studio `SKILL.md`).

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
