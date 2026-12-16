# ContentSkills Code Chat Notes

Last updated: 2026-12-16  
Repo: `D:\Dev\contentskills` · Remote `origin`: `https://github.com/gibbydevelopments/contentskills.git` · `upstream`: `https://github.com/blotato/contentskills`

- **Merged history:** See `docs/CHANGELOG.md` (do not duplicate merged entries here).
- **Working docs:**
  - DEV-REQUESTS: https://docs.google.com/document/d/1hQY0sNSwRAGswTjeWwtXt1WSvs3iAq_5/edit
  - Dev Team Guidelines: https://docs.google.com/document/d/1AUEk_tUYEBHpy4AgyK7Sq--MRrJ9ThSzFAdEHmg41k0/edit
  - QA Guidelines: https://docs.google.com/document/d/1mIv29RRgMssplGvmNthbaFUyq8IIyGkMsUyyvcjHI1E/edit

---

## Branches in Flight

- None currently open. (14-day runway logic for auto-approve brands will arrive as a separate DEV-REQUESTS entry.)

---

## Open Backlog (awaiting DEV-REQUESTS approval before starting)

1. **Dec 9 server crashes (ports 4100 / 3000 / 4000 refused connections twice):** Investigate logs and add persistent crash/process logging if missing.
2. **Unsaved approvals during server failure:** Surface an explicit error in the web UI when an approval fails to save.
3. **Approve-only option / render queuing:** Consider adding an "Approve only" button alongside approve-and-make.
4. **Explicit/required `brand` in brand-writing MCP tools:** Prevent brand-writing tools like `contentskills_save_brand_brief` from silently defaulting to the primary brand when `brand` is omitted.
5. **`contentskills_save_storyboard` revision parameter mismatch:** Either accept and enforce optimistic `revision` checks, or fix the `get_project` tool wording.
6. **Per-brand style profile (`style/profile.json`):** Move per-brand style into each brand's Brand Studio workspace so brands don't share one app-wide file.

---

## Known Issues & Local State

- **Pre-existing Windows-only test failures (inherited from `upstream/main`):**
  1. `packages/worker-render/test/carousel.spec.ts`: Windows temp paths with backslashes aren't scrubbed in log output.
  2. `packages/worker-render/test/run-job.spec.ts`: `ran[0].seen.settings` is `null` on Windows.
  3. `packages/library/test/library.spec.ts:51`: frontmatter regex does not match CRLF (`\r\n`) `SKILL.md` files on Windows (`library:build` itself handles CRLF fine).
  4. `dashboard/serve.test.mjs:74`: `EPERM` creating symlink on Windows without Admin/Developer Mode.
- **`.claude/skills` on Windows:** Tracked as a symlink (`120000 -> ../skills`) in git, exists as an NTFS `ReparsePoint` on disk with `core.symlinks=false`; marked `git update-index --assume-unchanged .claude/skills` locally.
- **Backup branches & worktrees:** Safety backups `backup/2026-12-09-live-working-tree` (`origin`) and `backup/v1-before-v2` (local), plus merged worktrees under `D:\Dev\contentskills-wt\`, remain intact until cleanup is explicitly approved. Untracked `style/profile.json.bak-2026-12-09` left untouched.
