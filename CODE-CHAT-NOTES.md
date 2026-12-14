# ContentSkills Code Chat Notes

Last updated: 2026-12-13  
Repo: `D:\Dev\contentskills` · Remote `origin`: `https://AVGibby@github.com/AVGibby/contentskills.git` · `upstream`: `https://github.com/blotato/contentskills`

---

## What's Merged on `main`

All 5 branches from the Dec 9 work have been merged into `main`, verified (`typecheck` 13/13, `build` 5/5, `api` 119/119, `mcp-server` 16/16, `library` 5/5, `engine` 13/13, `queue` 6/6, `shared` 4/4, `preview` 10/10, `machine-lock.spec.ts` 6/6, `pipeline:sync` 35 files), and pushed to `origin/main`:

1. `feature/windows-hide-child-consoles` (`134cd1b`) — Windows hidden child console windows + `taskkill /t /f` timeout cleanup.
2. `feature/brand-studio-multi-brand` (`18614ab`) — Multi-brand studios (`workspace_slug`, `brand_slug`), Weekly board publish time & storyboard links/thumbnails, `<BrandAvatar>`, `SKILL.md`, `layout.tsx` hydration fix.
3. `feature/voice-chatterbox` (`973ea31`) — Kokoro v1.0 fallback, `voice.pronounce` override support (`DEFAULT_PRONOUNCE = {}`), standalone `voice_chatterbox.py` + `voice_align.py`. (Gold Foil Ape already migrated its 10 IPA terms to `D:\Dev\content-brands\gold-foil-ape\voice\pronounce.json`.)
4. `feature/theme-pieces-dec` (`a53d418`) — December pieces across `comic`, `minimal`, `tech`, and `ui/claude` + regenerated `packages/library/src/catalog.gen.json`.
5. `fix/machine-wide-render-lock` (`0e7e3b1`) — Machine-wide `~/.contentskills/render.lock`, `--status` / `--run` CLI, single-lane local queue, and 15 locked pipeline scripts.
6. `update/upstream-2026-12-09` (`c1b5ccc`) — Synced 22 upstream commits (`9db6bf1..5a5e131`: `newsprint` and `phosphor` themes, 14 edit effects, caption safe-zone/shrink fixes, checker fixes, `lean-make` stock-render guard + temp dir, music-bed fix, settings page MCP URL fix); regenerated `catalog.gen.json` (20 themes, 3036 items).
7. `feature/render-queue-ui` (`6fa9ccc`) — DB-ordered render queue (`queue_order`), `/queue` web UI + live sidebar badge, drag-and-drop + Top/↑/↓ reordering, queued & running job cancellation (`AbortSignal` process-tree kill), MCP tools (`contentskills_get_render_queue`, `contentskills_reorder_render_queue`, `contentskills_cancel_job`), and 1–4 allowable concurrent renders dial (Select → Apply → Confirm) backed by multi-slot `pipeline/lock.mjs` + `.pipeline-slot-N`.
8. `fix/queue-menu-order` (`9deb784`) & `fix/queue-menu-badge` (`a6ee2d6`) — Moved **Render queue** to the bottom of the left sidebar menu and updated its right-side count badge to always display `<#-videos> / <render-slots>` (e.g., `0 / 1`, `0 / 2`).
9. `fix/fullscreen-video-contain` (`dbd15dd`) — Fixed Full Screen video previews stretching 9:16 videos across widescreen monitors by enforcing `object-fit: contain` on `:fullscreen` / `:-webkit-full-screen` in `globals.css` and on Library modal `<video controls>` previews.
10. `fix/queue-hardening` (`4919f5e`, merge `2aba4f6`) — Ignored `/.pipeline-slot-*/` in `.gitignore`, serialized multi-slot job reservation + `activeProjectIds` teardown isolation + startup sync of `.pipeline-slot-*` + clean Windows `SIGINT`/`SIGTERM` shutdown in `packages/local`, guarded cancelled-job `step`/`log` writes in `worker-render`, matched legacy `workspace_slug = 'default'` brands on carousel queue items, and added Windows NTFS rename fallback in `pipeline/lock.mjs`.
11. `feature/brand-studio-priority-badges` (`eeccfe6`) — Added live clickable priority action badges (`needs approval`, `failed`, `open notes`, `ready to watch`, `rendering` — quiet when all caught up) and attention-first auto-sorting on `/studio` Brand Studio cards (`packages/web/src/app/(app)/studio/brands-list.tsx`).
12. `fix/brand-studio-priority-reconcile` (`1a90285`) — Added `deliveredProjects` to `BrandSummary` (`GET /v1/brands`) from Brand Studio post folders that already have `video.mp4` / slides or a `Rendered & Ready` / `Scheduled` / `Published` status, so already-delivered videos no longer trigger stale approval, failed, or ready-to-watch badges on `/studio`.
13. `fix/studio-live-post-status` (`bbc1882`) — Updated the Brand Studio Weekly Board (`packages/web/src/app/(app)/studio/studio.tsx`) so linked posts without a delivered `video.mp4` or `Scheduled`/`Published` status display their live ContentSkills project state (`Ready to watch`, `1 note to do`, `Being made…`, `Needs your approval`, `Finished`) and show a direct `Watch & review →` button once rendered.
14. `feat/project-back-links` (`faeb718`) — Added back-navigation links (`← <Brand Name> Studio · Brand Studios · My videos` in Storyboard & Details modes, and `← <Avatar> <Brand Name>` in Review mode) in `packages/web/src/app/(app)/projects/[name]/project-view.tsx`.
15. `feat/studio-scrollable-post-list` (`7dc03d6`) — Made the existing left post-card column on Brand Studio's Weekly Board a dedicated scrollable pane (`.cs-board-list`) with the preview pinned beside it (`.cs-board-preview`) in `packages/web/src/app/globals.css` and `studio.tsx`.
16. `feat/active-edit-card-spinner` (`f7127d6`) — Added live `.cs-card-spin` active-job spinners on **My videos** card bottom-right corners (`projects.tsx`), left sidebar `MY VIDEOS` row top-right corners (`shell.tsx`), and **Brand Studios** card top-right corners beside `⋯` (`brands-list.tsx`), plus inline spinners in `rendering` / `working` pills (`studio.tsx`, `brands-list.tsx`).
17. `feat/brand-auto-approve` (`c77c0ae`) — Added `brands.auto_approve` migration, human-only `POST /v1/brands/:slug/auto-approve` toggle + UI switch on `/studio`, scoped `approve` / `finish` enforcement (403 for all non-autonomous brands), and MCP tools `contentskills_approve_project` / `contentskills_finish_project`.
18. `feat/queue-pause` (`16a602e`) — Added `POST /v1/queue/pause` (`after_current` & `stop_current`), `POST /v1/queue/resume`, worker pause gating in `packages/local`, and Pause/Resume controls + sidebar `⏸` indicator on `/queue`.
19. `fix/stable-video-playback` (`4e731f7`) — Added `useStableMediaUrl` (`packages/web/src/lib/stable-media-url.ts`) to prevent 15s signed-URL signature churn from reloading and pausing `<video>` playback in Brand Studio, Project Review, and Renders.
20. `update/upstream-2026-12-13` (`7220803`) — Synced 18 upstream commits (`5a5e131..e964eaf`: 30 new edit effects, `lean-make` FFmpeg caption burning, `net-guard.mjs` browser/preview security hardening, caption/footage timing polish); regenerated `catalog.gen.json` (3,066 items) and synced `packages/engine/vendor/`.
21. `feat/my-videos-card-avatars` (`95a18b5`) — Added `<BrandAvatar brand={project.brand} size={24} />` beside the title/slug on every card in `packages/web/src/app/(app)/projects/projects.tsx`.
22. `feat/brand-prefix-match` (`dea77e5`) — Added shared `resolveProjectBrand` helper (`studio.service.ts`, wired into `project.service.ts` and `job.service.ts`) to match unlinked projects by unique 3+ letter brand-initials prefix (`bsf-*`, `wgw-*`, `pcj-*`, `gfa-*`) while refusing ambiguous acronyms.
23. `fix/preserve-queued-on-restart` (`818a536`) — Updated `packages/local/src/index.ts` so restarts only fail interrupted `running` jobs and preserve + automatically resume `queued` jobs on startup.
24. `fix/long-render-stability` (`dae1bbd`) — Raised default `JOB_TIMEOUT_MINUTES` to `180` (3 hours), staggered Chrome worker startup before drawing in `pipeline/combine.mjs`, and added automatic 3-attempt retry on transient Chrome connect/`Page.navigate` failures in `pipeline/browser.mjs`.
25. `feat/native-auto-approve` (`b2a3e6d`, REQ-001) — Added `projects.approved_by` + `approval_log` migration, zero-bot-step `make` start for `auto_approve = true` brands, post-render quality gate (`0` QA FAILs + `> -20 LUFS` for Ape Chill Music) recording `approver = 'system'`, and `autoApprove`-aware `summarizeBrandAttention` on `/studio`.

### Backup & Worktree State
- Safety backup branches preserved on `origin`:
  - `backup/2026-12-09-live-working-tree` (`638d86b`) — exact snapshot of all 48 pre-merge live working-tree files.
  - `backup/v1-before-v2` (`a48f898`, local) — pre-v2 backup.
- Temporary worktrees under `D:\Dev\contentskills-wt\` and the 5 merged feature branches are still intact until you explicitly approve cleanup.
- Untracked local backup file `style/profile.json.bak-2026-12-09` was left untouched on disk.

---

## Branches in Flight

- None currently open (ready for Known Issue #2 or next backlog item on a fresh branch off `main`).

---

## External Script Usage — Machine-Wide Render Lock (Live on `main`)

Every ContentSkills render (web app, MCP, approve-and-make, and pipeline scripts) shares one machine-wide lock at `~/.contentskills/render.lock` (waiters tracked in `~/.contentskills/render.waiters/`).

Brand repos running their own FFmpeg/Python jobs (such as Quadratic06's `tools/make_short.py` or `render_guard.py`) can join the exact same queue:

```powershell
# Check who holds the lock and who is waiting (plain text; exit 0 = free, exit 1 = busy)
node D:\Dev\contentskills\pipeline\lock.mjs --status

# Wait in line (45 min default, prints a waiting line every minute), run command, release on exit/crash
node D:\Dev\contentskills\pipeline\lock.mjs --run --project q06-short-01 -- python tools/make_short.py
```

Python wrapper example:

```python
import subprocess, sys

LOCK = r"D:\Dev\contentskills\pipeline\lock.mjs"

subprocess.run(
    ["node", LOCK, "--run", "--project", "q06-short-01", "--", sys.executable, "tools/make_short.py"],
    check=True,
)
```

---

## Known Issues & Requests From Brand Chats

### Completed
- ~~1. **Machine-wide render lock:**~~ Merged on `main` via `fix/machine-wide-render-lock` (`0e7e3b1`).

### Open Backlog (each gets its own branch)
2. **Dec 9 server crashes (ports 4100 / 3000 / 4000 refused connections twice):** Investigate logs (likely OOM or concurrent render crash — mitigated by #1) and add persistent crash/process logging if missing.
3. **Unsaved approvals during server failure:** Projects approved while the server was failing showed "not approved" after restart; web UI should surface an explicit error when an approval fails to save.
4. **Approve-only option / render queuing:** Both approve buttons currently trigger renders immediately (now safely queued by #1 instead of crashing). Consider adding an "Approve only" option.
5. **Auto-retry on "Could not connect to Chrome" during frame drawing:** A transient Chrome connection error succeeded on retry; add automatic retry for that step.
6. **Explicit/required `brand` in brand-writing MCP tools:** `contentskills_save_brand_brief` (and related brand-writing tools) currently default to the primary brand when `brand` is omitted, risking accidental writes to the wrong brand.
7. **`contentskills_save_storyboard` revision parameter mismatch:** `get_project` tells agents to "pass its revision when saving", but `contentskills_save_storyboard` accepts no `revision` parameter. Either accept and enforce optimistic revision checks, or fix the tool description.
8. **Per-brand style profile (`style/profile.json`):** `style/profile.json` is currently a single app-wide "my style" file (mostly Gold Foil Ape's rules). Look at moving per-brand style into each brand's Brand Studio workspace so brands don't share one profile.

### Reference: Gold Foil Ape IPA Pronunciations (Migrated 2026-12-09)
All 10 entries removed from `pipeline/voice.py` `DEFAULT_PRONOUNCE` now live in `D:\Dev\content-brands\gold-foil-ape\voice\pronounce.json`:
`pokemon`, `pokémon`, `pikachu`, `applin`, `greninja`, `terastal`, `beehiiv`, `tcg`, `sar`, `easttcg`.

### Other Known Issues
- **Pre-existing Windows-only test failures (inherited from `upstream/main`):**
  1. `packages/worker-render/test/carousel.spec.ts`: fails `expect(job.log).not.toContain(tmpdir())` because Windows temp paths with backslashes aren't scrubbed in the log output.
  2. `packages/worker-render/test/run-job.spec.ts`: `ran[0].seen.settings` is `null` on Windows.
  3. `packages/library/test/library.spec.ts:51` (added in upstream `b423a1e`): `/^---\n([\s\S]*?)\n---\n/` does not match CRLF (`\r\n`) `SKILL.md` files on Windows (`library:build` itself handles CRLF fine).
- **`.claude/skills` on Windows:** Tracked as a symlink (`120000 -> ../skills`) in git, but exists as an NTFS `ReparsePoint` on disk with `core.symlinks=false`. Currently marked `git update-index --assume-unchanged .claude/skills` locally so git merges work cleanly without touching the symlink.
