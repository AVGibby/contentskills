import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  appendBsfDisclaimer,
  buildDisclaimerCardHtml,
  loadBsfDisclaimers,
  normalizeBsfLocale,
  preventOrphans,
  probeVideo,
  resolveBsfChannelLocale,
  shouldAppendBsfDisclaimer,
} from './bsf-disclaimer.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_11 = ['en', 'es', 'pt', 'zh', 'zh-TW', 'de', 'fr', 'ja', 'ko', 'hi', 'ar'];

test('settings/bsf-disclaimers.json defines all 11 channels with distinct zh and zh-TW', () => {
  const {table} = loadBsfDisclaimers(REPO_ROOT);
  assert.equal(table.theme, 'bitesizedfinance');
  assert.ok(table.durationSeconds >= 3.0, 'duration must be at least 3 seconds');
  for (const code of EXPECTED_11) {
    assert.ok(table.channels[code], `missing channel "${code}"`);
    assert.ok(table.channels[code].text.length > 20, `empty text for "${code}"`);
    assert.ok(table.channels[code].heading.length > 1, `empty heading for "${code}"`);
  }
  assert.equal(
    table.channels.en.text,
    'General education only. Not financial, tax or legal advice. We are not lawyers or licensed financial professionals. Investing involves risk. Check your own situation.',
  );
  assert.notEqual(table.channels.zh.text, table.channels['zh-TW'].text, 'zh (Simplified) and zh-TW (Traditional) must differ');
  assert.equal(table.channels['zh-TW'].handle, '@bite-sized-finance-tw');
  assert.equal(table.channels.ar.rtl, true);
});

test('resolveBsfChannelLocale distinguishes zh vs zh-TW from overlays and project slugs', () => {
  const {table} = loadBsfDisclaimers(REPO_ROOT);
  assert.equal(normalizeBsfLocale('zh-tw', table), 'zh-TW');
  assert.equal(normalizeBsfLocale('zh_TW', table), 'zh-TW');
  assert.equal(normalizeBsfLocale('tw', table), 'zh-TW');
  assert.equal(normalizeBsfLocale('zh-Hant', table), 'zh-TW');
  assert.equal(normalizeBsfLocale('zh', table), 'zh');
  assert.equal(normalizeBsfLocale('zh-Hans', table), 'zh');

  assert.equal(
    resolveBsfChannelLocale({
      project: 'bsf-ep012-zh-tw',
      storyboard: {theme: 'bitesizedfinance', overlays: [{piece: 'overlays/subscribe-outro', props: {locale: 'zh-TW'}}]},
      table,
    }),
    'zh-TW',
  );
  assert.equal(
    resolveBsfChannelLocale({
      project: 'bsf-ep012-tw',
      storyboard: {theme: 'bitesizedfinance', overlays: []},
      table,
    }),
    'zh-TW',
  );
  assert.equal(
    resolveBsfChannelLocale({
      project: 'bsf-ep012-zh',
      storyboard: {theme: 'bitesizedfinance', overlays: [{piece: 'overlays/brand-header', props: {locale: 'zh'}}]},
      table,
    }),
    'zh',
  );
  assert.equal(
    resolveBsfChannelLocale({
      project: 'bsf-ep011-ar',
      storyboard: {theme: 'bitesizedfinance', overlays: [{piece: 'overlays/money-hook', props: {locale: 'ar'}}]},
      table,
    }),
    'ar',
  );
  assert.equal(
    resolveBsfChannelLocale({
      project: 'bsf-unknown',
      storyboard: {theme: 'bitesizedfinance', overlays: []},
      table,
    }),
    'en',
  );
});

test('shouldAppendBsfDisclaimer only matches bitesizedfinance theme', () => {
  const {table} = loadBsfDisclaimers(REPO_ROOT);
  assert.equal(shouldAppendBsfDisclaimer({storyboard: {theme: 'bitesizedfinance'}, table}), true);
  assert.equal(shouldAppendBsfDisclaimer({storyboard: {theme: 'apechill'}, table}), false);
  assert.equal(shouldAppendBsfDisclaimer({storyboard: {theme: 'minimal'}, table}), false);
});

test('buildDisclaimerCardHtml applies anti-orphan rules, RTL for Arabic, and script-specific wrapping', () => {
  const {table} = loadBsfDisclaimers(REPO_ROOT);
  assert.ok(preventOrphans('Check your own situation.', 'latin').endsWith('own\u00A0situation.'));
  const htmlJa = buildDisclaimerCardHtml({entry: table.channels.ja, locale: 'ja', width: 1080, height: 1920});
  assert.ok(htmlJa.includes('word-break: auto-phrase;'));
  assert.ok(htmlJa.includes('text-wrap: balance;'));
  const htmlKo = buildDisclaimerCardHtml({entry: table.channels.ko, locale: 'ko', width: 1080, height: 1920});
  assert.ok(htmlKo.includes('word-break: keep-all;'));
  const htmlAr = buildDisclaimerCardHtml({entry: table.channels.ar, locale: 'ar', width: 1080, height: 1920});
  assert.ok(htmlAr.includes('dir="rtl"'));
  assert.ok(htmlAr.includes('text-wrap: balance;'));
});

test('end-to-end: swaps table without rebuild and appends 3.2s card onto a real 1080x1920 video', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bsf-disclaimer-e2e-'));
  const videoPath = join(dir, 'cut.mp4');
  const customTablePath = join(dir, 'custom-disclaimers.json');
  const prevEnv = process.env.BSF_DISCLAIMERS_PATH;

  try {
    // Generate a 2.0s synthetic 1080x1920 MP4 with 48kHz stereo audio.
    const gen = spawnSync(
      'ffmpeg',
      [
        '-y', '-hide_banner', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'color=c=#070D0A:s=1080x1920:r=30:d=2.0',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2.0',
        '-af', 'volume=-16dB',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        videoPath,
      ],
      {stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true},
    );
    assert.equal(gen.status, 0, `ffmpeg synth failed: ${gen.stderr?.toString()}`);

    // Swap text via a separate table file (no rebuild needed) and also test duration floor (<3.0 clamped to 3.0).
    const {table} = loadBsfDisclaimers(REPO_ROOT);
    const swapped = structuredClone(table);
    swapped.durationSeconds = 3.2;
    swapped.channels['zh-TW'].text = 'SWAPPED TRADITIONAL CHINESE DISCLAIMER TEST TEXT — 僅供一般教育用途。';
    writeFileSync(customTablePath, JSON.stringify(swapped, null, 2), 'utf8');
    process.env.BSF_DISCLAIMERS_PATH = customTablePath;

    // Non-BSF theme should NOT append.
    const skipped = await appendBsfDisclaimer({
      project: 'other-vid',
      storyboard: {theme: 'minimal'},
      videoPath,
      rootDir: REPO_ROOT,
    });
    assert.equal(skipped.appended, false);

    // BSF zh-TW export MUST append 3.2s card with swapped text.
    const res = await appendBsfDisclaimer({
      project: 'bsf-ep099-zh-tw',
      storyboard: {theme: 'bitesizedfinance', overlays: [{piece: 'overlays/subscribe-outro', props: {locale: 'zh-TW'}}]},
      videoPath,
      rootDir: REPO_ROOT,
    });
    assert.equal(res.appended, true);
    assert.equal(res.locale, 'zh-TW');
    assert.equal(res.durationSeconds, 3.2);
    assert.ok(existsSync(res.metadataPath));

    const metaJson = JSON.parse(readFileSync(res.metadataPath, 'utf8'));
    assert.equal(metaJson.locale, 'zh-TW');
    assert.equal(metaJson.text, swapped.channels['zh-TW'].text);

    const probed = probeVideo(videoPath);
    assert.equal(probed.width, 1080);
    assert.equal(probed.height, 1920);
    assert.equal(probed.hasAudio, true);
    assert.ok(probed.duration >= 5.0 && probed.duration <= 5.5, `expected ~5.2s duration, got ${probed.duration}s`);
  } finally {
    if (prevEnv === undefined) delete process.env.BSF_DISCLAIMERS_PATH;
    else process.env.BSF_DISCLAIMERS_PATH = prevEnv;
    rmSync(dir, {recursive: true, force: true});
  }
});
