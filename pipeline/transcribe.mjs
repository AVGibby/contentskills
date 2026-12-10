#!/usr/bin/env node
// Word-level transcript of a recording, made locally (faster-whisper, pipeline/transcribe.py):
//   node pipeline/transcribe.mjs <video or audio file> <words.json>
import {basename, resolve} from 'node:path';
import {transcribe} from './cut.mjs';
import {lockMachine} from './lock.mjs';

try {
  const [media, output] = process.argv.slice(2);
  if (!media || !output) throw Error('Usage: node pipeline/transcribe.mjs <video or audio file> <words.json>');
  const release = await lockMachine({project: basename(media)});
  try { transcribe(resolve(media), resolve(output)); } finally { release(); }
} catch (error) { console.error(error.message); process.exitCode = 1; }
