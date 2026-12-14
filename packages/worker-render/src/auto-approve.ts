import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Db } from '@contentskills/db';
import type { ObjectStorage } from '@contentskills/storage';

export interface AutoApproveBrand {
  slug: string;
  displayName: string;
}

export interface QualityCheckResult {
  passed: boolean;
  reason?: string;
  checks: Record<string, unknown>;
}

export type MeasureLufs = (videoPath: string) => Promise<number | null>;

const STOP_WORDS = new Set(['and', 'the', 'of', 'for', 'a', 'an']);
const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PROJECT_FIELD = /\*\*(?:Project|Storyboard|Video Project):\*\*\s*(.+)/i;

function brandInitials(slug: string): string[] {
  const words = slug.toLowerCase().split(/[-_]+/).filter(Boolean);
  if (words.length < 3) return [];
  const all = words.map((w) => w[0]!).join('');
  const meaningful = words.filter((w) => !STOP_WORDS.has(w)).map((w) => w[0]!).join('');
  const out = new Set<string>();
  if (all.length >= 3) out.add(all);
  if (meaningful.length >= 3) out.add(meaningful);
  return [...out];
}

function extractProjectSlug(md: string): string {
  const raw = (PROJECT_FIELD.exec(md)?.[1] ?? '').replace(/`/g, '').trim();
  const hit =
    /\/projects\/([a-z0-9][a-z0-9_-]{0,80})/i.exec(raw)?.[1] ??
    /^\[?([a-z0-9][a-z0-9_-]{0,80})\]?(?:[\s(,|—–-]|$)/i.exec(raw)?.[1] ??
    /\/projects\/([a-z0-9][a-z0-9_-]{0,80})/i.exec(md)?.[1] ??
    '';
  return hit.trim().toLowerCase();
}

/**
 * Resolves whether a project belongs to a brand whose human-toggled `auto_approve` is enabled.
 * Returns null if no brand has `auto_approve = true` or the project does not belong to one.
 */
export async function resolveAutoApproveBrand(
  db: Db,
  storage: ObjectStorage,
  ownerId: string,
  projectName: string,
  storyboard: Record<string, unknown>,
): Promise<AutoApproveBrand | null> {
  const brands = await db
    .selectFrom('brands')
    .select(['slug', 'workspace_slug', 'display_name', 'handle', 'auto_approve'])
    .where('owner_id', '=', ownerId)
    .execute();
  const autoBrands = brands.filter((b) => b.auto_approve);
  if (autoBrands.length === 0) return null;

  const target = projectName.toLowerCase();

  // 1. Explicit storyboard.brand
  const explicit = typeof storyboard.brand === 'string' ? storyboard.brand.trim().toLowerCase() : '';
  if (explicit) {
    const hit = autoBrands.find((b) => b.slug === explicit);
    return hit ? { slug: hit.slug, displayName: hit.display_name } : null;
  }

  // 2. Explicit **Project:** link in an auto-approve brand's weekly post.md
  const autoWorkspaces = autoBrands.map((b) => b.workspace_slug);
  const postFiles = await db
    .selectFrom('brand_files')
    .select(['brand_slug', 'storage_key'])
    .where('owner_id', '=', ownerId)
    .where('status', '=', 'ready')
    .where('brand_slug', 'in', autoWorkspaces)
    .where('path', 'like', 'weeks/%/post.md')
    .execute();
  for (const file of postFiles) {
    const md = await storage.readText(file.storage_key);
    if (md && extractProjectSlug(md) === target) {
      const hit = autoBrands.find((b) => b.workspace_slug === file.brand_slug);
      if (hit) return { slug: hit.slug, displayName: hit.display_name };
    }
  }

  // 3. @handle or full brand slug in project name / storyboard
  const haystack = `${projectName}\n${JSON.stringify(storyboard)}`.toLowerCase();
  for (const entry of autoBrands) {
    const handle = entry.handle.trim().replace(/^@+/, '').toLowerCase();
    if (handle.length >= 3 && new RegExp(`@${escapeRegExp(handle)}(?:[^a-z0-9_]|$)`, 'i').test(haystack)) {
      return { slug: entry.slug, displayName: entry.display_name };
    }
    if (entry.slug.length >= 4 && new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(entry.slug)}(?:$|[^a-z0-9])`, 'i').test(haystack)) {
      return { slug: entry.slug, displayName: entry.display_name };
    }
  }

  // 4. Unique 3+ letter brand-initials prefix across ALL of the user's brands (never ambiguous)
  const firstSegment = target.split(/[-_]/)[0] ?? '';
  if (firstSegment.length >= 3 && target.length > firstSegment.length) {
    const allMatches = brands.filter((entry) => brandInitials(entry.slug).includes(firstSegment));
    if (allMatches.length === 1 && allMatches[0]!.auto_approve) {
      return { slug: allMatches[0]!.slug, displayName: allMatches[0]!.display_name };
    }
  }

  return null;
}

/** Measures integrated loudness (LUFS) of a rendered video using FFmpeg's EBU R128 filter. */
export const measureIntegratedLufs: MeasureLufs = (videoPath) =>
  new Promise((resolvePromise) => {
    let stderr = '';
    const child = spawn('ffmpeg', ['-hide_banner', '-nostats', '-i', videoPath, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolvePromise(null);
    }, 30_000);
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolvePromise(null);
    });
    child.on('close', () => {
      clearTimeout(timer);
      // Parse the Summary integrated loudness line: "I: -14.3 LUFS"
      const matches = [...stderr.matchAll(/\bI:\s*(-?\d+(?:\.\d+)?)\s*LUFS\b/gi)];
      const last = matches.at(-1)?.[1];
      const value = last !== undefined ? Number(last) : Number.NaN;
      resolvePromise(Number.isFinite(value) ? value : null);
    });
  });

/** Inspects an optional out/qa.json or job stdout for any QA FAIL result. */
async function checkQaPassed(workspaceDir: string, output: string): Promise<{ passed: boolean; fails: string[] }> {
  const fails: string[] = [];
  const qaPath = join(workspaceDir, 'out/qa.json');
  if (existsSync(qaPath)) {
    try {
      const parsed = JSON.parse(await readFile(qaPath, 'utf8')) as Record<string, unknown>;
      if (parsed.ok === false || parsed.passed === false) fails.push('out/qa.json reported ok=false');
      if (typeof parsed.failed === 'number' && parsed.failed > 0) fails.push(`out/qa.json reported ${parsed.failed} failed check(s)`);
      const list = Array.isArray(parsed.checks) ? parsed.checks : Array.isArray(parsed.results) ? parsed.results : [];
      for (const item of list) {
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const status = typeof rec.status === 'string' ? rec.status.toLowerCase() : '';
          if (status === 'fail' || status === 'failed' || rec.ok === false || rec.pass === false) {
            const label = typeof rec.name === 'string' ? rec.name : typeof rec.id === 'string' ? rec.id : 'QA check';
            const detail = typeof rec.message === 'string' ? `: ${rec.message}` : '';
            fails.push(`${label}${detail}`);
          }
        }
      }
    } catch {
      fails.push('out/qa.json could not be parsed');
    }
  }

  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^FAIL\b/i.test(trimmed) || /\bQA failed\b/i.test(trimmed)) {
      fails.push(trimmed.slice(0, 160));
    }
  }
  return { passed: fails.length === 0, fails };
}

/**
 * Evaluates a brand's quality gate after rendering completes.
 * - All auto-approve brands (including Bite-Sized Finance): rendered video exists + 0 QA FAIL results.
 * - Ape Chill Music: additionally requires integrated audio loudness louder than -20 LUFS.
 *   (Publishing rules — daily post cap, 2-hour same-platform spacing, own channels — are enforced at posting time;
 *   approval never triggers posting.)
 */
export async function evaluateAutoApproveChecks(input: {
  brandSlug: string;
  workspaceDir: string;
  files: string[];
  output: string;
  measureLufs?: MeasureLufs;
}): Promise<QualityCheckResult> {
  const { brandSlug, workspaceDir, files, output } = input;
  const measure = input.measureLufs ?? measureIntegratedLufs;
  const checks: Record<string, unknown> = { brand: brandSlug };

  const hasVideo = files.includes('out/cut.mp4') || files.includes('out/final.mp4');
  checks.videoPresent = hasVideo;
  if (!hasVideo) {
    return { passed: false, reason: 'No rendered video (out/cut.mp4) was produced.', checks };
  }

  const qa = await checkQaPassed(workspaceDir, output);
  checks.qa = { passed: qa.passed, fails: qa.fails };
  if (!qa.passed) {
    return { passed: false, reason: `QA check failed: ${qa.fails.slice(0, 3).join('; ')}`, checks };
  }

  if (brandSlug === 'ape-chill-music') {
    const videoFile = files.includes('out/cut.mp4') ? join(workspaceDir, 'out/cut.mp4') : join(workspaceDir, 'out/final.mp4');
    const lufs = await measure(videoFile);
    const loudEnough = lufs !== null && lufs > -20;
    checks.audioLufs = { value: lufs, threshold: -20, passed: loudEnough };
    if (!loudEnough) {
      return {
        passed: false,
        reason:
          lufs === null
            ? 'Could not measure integrated audio loudness (LUFS) for Ape Chill Music quality check.'
            : `Audio loudness (${lufs.toFixed(1)} LUFS) is not louder than -20 LUFS.`,
        checks,
      };
    }
  }

  return { passed: true, checks };
}
