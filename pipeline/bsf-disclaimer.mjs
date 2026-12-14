// Automatic localized disclaimer end card for Bite-Sized Finance (`bitesizedfinance`) exports (REQ-002).
// Reads `settings/bsf-disclaimers.json` fresh on every export so channel translations can be swapped
// without rebuilding the template or restarting ContentSkills.
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {browserBinary} from './tools.mjs';

const PIPELINE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MIN_DURATION_SECONDS = 3.0;
const DEFAULT_DURATION_SECONDS = 3.2;
const DEFAULT_FADE_IN_SECONDS = 0.25;

/**
 * Resolves the swappable disclaimer lookup table path.
 * Priority:
 * 1. `BSF_DISCLAIMERS_PATH` env var (for explicit overrides or tests)
 * 2. Live repo `settings/bsf-disclaimers.json` when running from `.pipeline*` (instant swap without sync/restart)
 * 3. `<root>/settings/bsf-disclaimers.json`
 */
export function resolveBsfDisclaimersPath(rootDir = PIPELINE_ROOT) {
  const fromEnv = process.env.BSF_DISCLAIMERS_PATH?.trim();
  if (fromEnv && existsSync(fromEnv)) return resolve(fromEnv);
  const parentSettings = resolve(rootDir, '..', 'settings', 'bsf-disclaimers.json');
  if (existsSync(parentSettings)) return parentSettings;
  return join(rootDir, 'settings', 'bsf-disclaimers.json');
}

/** Loads the disclaimer lookup table fresh from disk on every call. */
export function loadBsfDisclaimers(rootDir = PIPELINE_ROOT) {
  const sourcePath = resolveBsfDisclaimersPath(rootDir);
  if (!existsSync(sourcePath)) throw new Error(`Bite-Sized Finance disclaimer table not found: ${sourcePath}`);
  const table = JSON.parse(readFileSync(sourcePath, 'utf8'));
  if (!table || typeof table !== 'object' || !table.channels || typeof table.channels !== 'object') {
    throw new Error(`Invalid Bite-Sized Finance disclaimer table in ${sourcePath}: missing "channels" map.`);
  }
  return {table, sourcePath};
}

/** Normalizes any locale code / alias (e.g. `zh-tw`, `tw`, `zh-hant`, `ja-JP`) to a canonical channel key. */
export function normalizeBsfLocale(raw, table) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!cleaned) return null;
  const aliases = table.aliases ?? {};
  const channels = table.channels ?? {};
  if (aliases[cleaned] && channels[aliases[cleaned]]) return aliases[cleaned];
  const exact = Object.keys(channels).find((k) => k.toLowerCase() === cleaned);
  if (exact) return exact;
  // Distinguish Traditional Chinese variants before falling back to 2-letter prefix.
  if (/(?:^|-)tw$|(?:^|-)hk$|hant|trad/.test(cleaned) && channels['zh-TW']) return 'zh-TW';
  const two = cleaned.slice(0, 2);
  if (aliases[two] && channels[aliases[two]]) return aliases[two];
  return channels[two] ? two : null;
}

/**
 * Resolves which of the 11 BSF channels a project belongs to.
 * Order:
 * 1. Explicit `storyboard.locale`
 * 2. Overlay `props.locale` (preferring `subscribe-outro` / `brand-header` / `money-hook` / `tip-card`)
 * 3. Project slug suffix (e.g. `bsf-ep011-zh-tw`, `bsf-ep011-tw`, `bsf-ep011-ja`)
 * 4. `table.defaultLocale` (`en`)
 */
export function resolveBsfChannelLocale({storyboard, project, table}) {
  const fallback = table.defaultLocale && table.channels[table.defaultLocale] ? table.defaultLocale : 'en';
  const fromRoot = normalizeBsfLocale(storyboard?.locale, table);
  if (fromRoot) return fromRoot;

  if (Array.isArray(storyboard?.overlays)) {
    const preferred = ['subscribe-outro', 'brand-header', 'money-hook', 'tip-card'];
    const ordered = [
      ...storyboard.overlays.filter((o) => preferred.some((p) => String(o?.piece ?? '').includes(p))),
      ...storyboard.overlays,
    ];
    for (const overlay of ordered) {
      const hit = normalizeBsfLocale(overlay?.props?.locale, table);
      if (hit) return hit;
    }
  }

  if (typeof project === 'string' && project.trim()) {
    const slug = project.trim().toLowerCase();
    // Check multi-segment suffixes first (e.g. `-zh-tw`, `-zh-hant`, `-pt-br`).
    const multi = /[-_](zh[-_](?:tw|hk|cn|sg|hant|hans)|pt[-_]br|es[-_]mx|en[-_]us|ja[-_]jp|ko[-_]kr|hi[-_]in|ar[-_](?:ae|sa))$/.exec(slug);
    if (multi) {
      const hit = normalizeBsfLocale(multi[1], table);
      if (hit) return hit;
    }
    const tail = /[-_]([a-z]{2})$/.exec(slug);
    if (tail) {
      const hit = normalizeBsfLocale(tail[1], table);
      if (hit) return hit;
    }
  }

  return fallback;
}

/** Returns true when this storyboard uses the Bite-Sized Finance template (no exceptions). */
export function shouldAppendBsfDisclaimer({storyboard, table}) {
  const targetTheme = String(table?.theme || 'bitesizedfinance').toLowerCase();
  return typeof storyboard?.theme === 'string' && storyboard.theme.trim().toLowerCase() === targetTheme;
}

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/**
 * Prevents orphaned single words on the final line of space-delimited scripts by binding
 * the last two words with a non-breaking space (paired with CSS `text-wrap: balance`).
 */
export function preventOrphans(text, script = 'latin') {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return '';
  if (script === 'cjk' || script === 'ja') return trimmed;
  // Bind the last two words so the final line never strands a lone orphan word.
  return trimmed.replace(/(\S+)\s+(\S+)$/, '$1\u00A0$2');
}

/** Builds a self-contained, 100%-offline HTML end card for headless Chrome screenshot capture. */
export function buildDisclaimerCardHtml({entry, locale, width = 1080, height = 1920}) {
  const script = entry.script || 'latin';
  const rtl = Boolean(entry.rtl);
  const lang = entry.lang || locale || 'en';
  const heading = escapeHtml(entry.heading || 'DISCLAIMER');
  const bodyText = escapeHtml(preventOrphans(entry.text, script));
  const handle = escapeHtml(entry.handle || '@Bite-Sized-Finance');

  // Scale typography cleanly if rendering at a non-1080 width (e.g., --scale 0.5 draft).
  const scale = Math.min(width / 1080, height / 1920);
  const px = (n) => `${Math.max(10, Math.round(n * scale))}px`;

  // Script-specific line-breaking rules to prevent orphaned words/characters across all 11 languages.
  const wrapCss =
    script === 'ja'
      ? 'word-break: auto-phrase; line-break: strict; text-wrap: balance;'
      : script === 'ko'
        ? 'word-break: keep-all; overflow-wrap: break-word; text-wrap: balance;'
        : script === 'cjk'
          ? 'line-break: strict; text-wrap: balance;'
          : 'overflow-wrap: break-word; text-wrap: balance;';

  const bodyFontSize =
    script === 'cjk' || script === 'ja' || script === 'ko'
      ? 48
      : script === 'arabic' || script === 'devanagari'
        ? 46
        : 44;

  const fontStack =
    '"Montserrat", "Inter", "Segoe UI", "Noto Sans SC", "Microsoft YaHei", "Noto Sans TC", "Microsoft JhengHei", "Noto Sans JP", "Yu Gothic", "Meiryo", "Noto Sans KR", "Malgun Gothic", "Noto Sans Devanagari", "Nirmala UI", "Noto Sans Arabic", "Tahoma", system-ui, sans-serif';

  return `<!doctype html>
<html lang="${escapeHtml(lang)}"${rtl ? ' dir="rtl"' : ''}>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: radial-gradient(circle at 50% 34%, #102A1D 0%, #070D0A 68%, #040806 100%);
    font-family: ${fontStack};
    color: #FFFFFF;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  .stage {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: ${px(240)} ${px(88)} ${px(300)};
  }
  .card {
    width: 100%;
    max-width: ${px(904)};
    background: rgba(9, 20, 15, 0.94);
    border: ${px(3)} solid rgba(74, 222, 128, 0.62);
    border-radius: ${px(34)};
    padding: ${px(64)} ${px(56)} ${px(56)};
    box-shadow: 0 ${px(28)} ${px(72)} rgba(0, 0, 0, 0.68), 0 0 ${px(48)} rgba(52, 155, 84, 0.24);
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: ${px(34)};
  }
  .accent-bar {
    width: ${px(112)};
    height: ${px(7)};
    border-radius: 999px;
    background: linear-gradient(90deg, #349B54 0%, #4ADE80 100%);
  }
  .badge {
    display: inline-block;
    padding: ${px(12)} ${px(30)};
    border-radius: 999px;
    background: rgba(74, 222, 128, 0.14);
    border: ${px(2)} solid rgba(74, 222, 128, 0.55);
    color: #4ADE80;
    font-size: ${px(26)};
    font-weight: 800;
    letter-spacing: ${script === 'latin' ? '0.14em' : '0.06em'};
    text-transform: ${script === 'latin' ? 'uppercase' : 'none'};
    line-height: 1.2;
  }
  .disclaimer {
    color: #FFFFFF;
    font-size: ${px(bodyFontSize)};
    font-weight: 700;
    line-height: ${script === 'arabic' ? '1.62' : script === 'devanagari' ? '1.56' : '1.46'};
    letter-spacing: ${script === 'latin' ? '-0.01em' : '0'};
    max-width: 100%;
    ${wrapCss}
  }
  .handle {
    margin-top: ${px(6)};
    color: #A7F3D0;
    font-size: ${px(24)};
    font-weight: 700;
    letter-spacing: 0.02em;
    direction: ltr;
    unicode-bidi: isolate;
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="card">
      <div class="accent-bar"></div>
      <div class="badge">${heading}</div>
      <p class="disclaimer">${bodyText}</p>
      <div class="handle">${handle}</div>
    </div>
  </div>
</body>
</html>`;
}

/** Captures the disclaimer card HTML to a PNG using headless Chrome (zero external network access). */
export function renderDisclaimerCardPng({html, width, height, outPng}) {
  const tempDir = mkdtempSync(join(tmpdir(), 'bsf-disclaimer-chrome-'));
  const htmlPath = join(tempDir, 'card.html');
  const profileDir = join(tempDir, 'profile');
  writeFileSync(htmlPath, html, 'utf8');
  try {
    const url = pathToFileURL(htmlPath).href;
    const args = [
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      `--window-size=${width},${height}`,
      `--user-data-dir=${profileDir}`,
      `--screenshot=${outPng}`,
      url,
    ];
    const res = spawnSync(browserBinary(), args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 30_000,
      windowsHide: true,
    });
    if (res.status !== 0 || !existsSync(outPng)) {
      const errText = (res.stderr?.toString() || res.stdout?.toString() || '').trim();
      throw new Error(`Failed to render BSF disclaimer card PNG (exit ${res.status}): ${errText}`);
    }
  } finally {
    try {
      rmSync(tempDir, {recursive: true, force: true, maxRetries: 6, retryDelay: 150});
    } catch {
      // Best-effort temp cleanup.
    }
  }
}

/** Probes video stream dimensions, frame rate, and audio stream properties via ffprobe. */
export function probeVideo(videoPath) {
  const res = spawnSync(
    'ffprobe',
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', videoPath],
    {stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true},
  );
  if (res.status !== 0) {
    throw new Error(`ffprobe failed on ${videoPath}: ${res.stderr?.toString()?.trim() || res.status}`);
  }
  const info = JSON.parse(res.stdout.toString('utf8'));
  const streams = info.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  const audio = streams.find((s) => s.codec_type === 'audio');
  if (!video) throw new Error(`No video stream found in ${videoPath}`);

  let fps = 30;
  const rateStr = video.r_frame_rate || video.avg_frame_rate || '30/1';
  const [num, den] = String(rateStr).split('/').map(Number);
  if (num > 0 && den > 0) fps = num / den;

  return {
    width: Number(video.width) || 1080,
    height: Number(video.height) || 1920,
    fps: Number.isFinite(fps) && fps > 0 ? fps : 30,
    fpsRaw: num > 0 && den > 0 ? `${num}/${den}` : '30/1',
    duration: Number(info.format?.duration ?? video.duration ?? 0),
    hasAudio: Boolean(audio),
    sampleRate: Number(audio?.sample_rate) || 48000,
    channels: Number(audio?.channels) || 2,
    channelLayout: audio?.channel_layout || (Number(audio?.channels) === 1 ? 'mono' : 'stereo'),
  };
}

/**
 * Automatically appends the localized Bite-Sized Finance disclaimer end card to `videoPath`
 * when the storyboard uses the `bitesizedfinance` theme.
 */
export async function appendBsfDisclaimer({project, storyboard, videoPath, rootDir = PIPELINE_ROOT}) {
  if (!videoPath || !existsSync(videoPath)) return {appended: false, reason: 'missing_video'};
  const {table, sourcePath} = loadBsfDisclaimers(rootDir);
  if (!shouldAppendBsfDisclaimer({storyboard, table})) return {appended: false, reason: 'other_theme'};

  const locale = resolveBsfChannelLocale({storyboard, project, table});
  const entry = table.channels[locale] ?? table.channels[table.defaultLocale ?? 'en'];
  if (!entry || !entry.text) throw new Error(`No disclaimer text configured for BSF locale "${locale}" in ${sourcePath}`);

  const requestedDur = Number(table.durationSeconds);
  const durationSeconds = Math.max(MIN_DURATION_SECONDS, Number.isFinite(requestedDur) ? requestedDur : DEFAULT_DURATION_SECONDS);
  const fadeInSeconds = Math.max(0, Math.min(1, Number(table.fadeInSeconds ?? DEFAULT_FADE_IN_SECONDS) || 0));

  const meta = probeVideo(videoPath);
  const workDir = mkdtempSync(join(tmpdir(), 'bsf-disclaimer-concat-'));
  const cardPng = join(workDir, 'disclaimer.png');
  const outTemp = join(dirname(videoPath), `.disclaimer-tmp-${process.pid}-${Date.now()}.mp4`);

  try {
    const html = buildDisclaimerCardHtml({entry, locale, width: meta.width, height: meta.height});
    renderDisclaimerCardPng({html, width: meta.width, height: meta.height, outPng: cardPng});

    const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', videoPath, '-loop', '1', '-t', durationSeconds.toFixed(3), '-i', cardPng];
    let filterComplex;
    if (meta.hasAudio) {
      args.push('-f', 'lavfi', '-t', durationSeconds.toFixed(3), '-i', `anullsrc=channel_layout=${meta.channelLayout}:sample_rate=${meta.sampleRate}`);
      const cardV = fadeInSeconds > 0
        ? `[1:v]scale=${meta.width}:${meta.height},fps=${meta.fpsRaw},format=yuv420p,fade=t=in:st=0:d=${fadeInSeconds.toFixed(3)},setsar=1[v1]`
        : `[1:v]scale=${meta.width}:${meta.height},fps=${meta.fpsRaw},format=yuv420p,setsar=1[v1]`;
      filterComplex = `[0:v]fps=${meta.fpsRaw},format=yuv420p,setsar=1[v0];${cardV};[0:a]aresample=${meta.sampleRate},aformat=sample_rates=${meta.sampleRate}:channel_layouts=${meta.channelLayout}[a0];[2:a]aformat=sample_rates=${meta.sampleRate}:channel_layouts=${meta.channelLayout}[a1];[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`;
      args.push(
        '-filter_complex', filterComplex,
        '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k', '-ar', String(meta.sampleRate), '-ac', String(meta.channels),
        '-movflags', '+faststart',
        outTemp,
      );
    } else {
      const cardV = fadeInSeconds > 0
        ? `[1:v]scale=${meta.width}:${meta.height},fps=${meta.fpsRaw},format=yuv420p,fade=t=in:st=0:d=${fadeInSeconds.toFixed(3)},setsar=1[v1]`
        : `[1:v]scale=${meta.width}:${meta.height},fps=${meta.fpsRaw},format=yuv420p,setsar=1[v1]`;
      filterComplex = `[0:v]fps=${meta.fpsRaw},format=yuv420p,setsar=1[v0];${cardV};[v0][v1]concat=n=2:v=1:a=0[v]`;
      args.push(
        '-filter_complex', filterComplex,
        '-map', '[v]',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        outTemp,
      );
    }

    const res = spawnSync('ffmpeg', args, {stdio: ['ignore', 'pipe', 'pipe'], timeout: 120_000, windowsHide: true});
    if (res.status !== 0 || !existsSync(outTemp)) {
      throw new Error(`ffmpeg failed appending BSF disclaimer card: ${res.stderr?.toString()?.trim() || res.status}`);
    }

    renameSync(outTemp, videoPath);
    const metadataPath = join(dirname(videoPath), 'disclaimer-card.json');
    const record = {
      locale,
      label: entry.label ?? locale,
      heading: entry.heading ?? 'DISCLAIMER',
      text: entry.text,
      status: entry.status ?? 'draft, unchecked',
      durationSeconds,
      sourcePath,
      appliedAt: new Date().toISOString(),
    };
    writeFileSync(metadataPath, JSON.stringify(record, null, 2) + '\n', 'utf8');
    console.log(`Disclaimer end card: appended ${durationSeconds.toFixed(1)}s (${locale}, ${entry.status ?? 'draft'}) to ${videoPath}`);
    return {appended: true, locale, durationSeconds, metadataPath, record};
  } finally {
    rmSync(outTemp, {force: true});
    rmSync(workDir, {recursive: true, force: true});
  }
}
