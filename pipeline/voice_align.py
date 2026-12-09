"""Word timings for voice clips that came without any (Chatterbox): transcribes each clip with faster-whisper and lays the
script's own words on the times of the words it heard. Runs in the transcribe venv:

  .tools/venv-transcribe/Scripts/python.exe pipeline/voice_align.py <project dir> <speech model folder>

Fills in voice/voice.json for every shot whose timing is 'pending'. A clip whose words do not match the script is
reported (Chatterbox sometimes skips or repeats a word on very short lines); its timing falls back to letter counts.
"""
import difflib, json, re, sys
from pathlib import Path
from faster_whisper import WhisperModel

project, models = Path(sys.argv[1]), sys.argv[2]
out = project / 'voice'; index_file = out / 'voice.json'
index = json.loads(index_file.read_text(encoding='utf8'))
norm = lambda w: re.sub(r'[^a-z0-9]', '', w.lower().replace('é', 'e'))
model = None
bad = []
for sid, shot in index['shots'].items():
    if shot.get('timing') != 'pending': continue
    model = model or WhisperModel('small.en', device='cpu', compute_type='int8', download_root=models)
    tokens = shot['text'].split()
    segs, _ = model.transcribe(str(out / shot['file']), word_timestamps=True, vad_filter=False, initial_prompt=shot['text'])
    heard = [w for s in segs for w in s.words]
    a, b = [norm(t) for t in tokens], [norm(w.word) for w in heard]
    times = [None] * len(tokens)
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b, autojunk=False).get_opcodes():
        if tag == 'equal' or (tag == 'replace' and i2 - i1 == j2 - j1):
            for k in range(i2 - i1): times[i1 + k] = (heard[j1 + k].start, heard[j1 + k].end)
        elif tag == 'replace':  # n script words heard as m words: share the heard span
            s0, e0 = heard[j1].start, heard[j2 - 1].end
            for k in range(i2 - i1): times[i1 + k] = (s0 + (e0 - s0) * k / (i2 - i1), s0 + (e0 - s0) * (k + 1) / (i2 - i1))
    exact = difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()
    if exact < 0.8: bad.append(f"{sid}: script '{shot['text']}' / heard '{' '.join(w.word.strip() for w in heard)}'")
    # fill words the transcriber missed between their neighbours
    dur = shot['duration']
    for i, t in enumerate(times):
        if t: continue
        prev = next((times[j][1] for j in range(i - 1, -1, -1) if times[j]), 0.0)
        nxt = next((times[j][0] for j in range(i + 1, len(times)) if times[j]), dur)
        times[i] = (prev, max(prev + .05, nxt))
    shot['words'] = [{'text': t, 'start': round(max(0, s), 3), 'end': round(min(dur, e), 3)} for t, (s, e) in zip(tokens, times)]
    shot['timing'] = 'whisper' if exact >= 0.8 else 'whisper-loose'
    print(f"  {sid}: {len(tokens)} words, match {exact:.2f}", flush=True)
index_file.write_text(json.dumps(index, indent=2) + '\n', encoding='utf8')
if bad: print('  ! clips that do not read as written:\n    ' + '\n    '.join(bad))
