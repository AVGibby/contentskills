"""Narrate a storyboard in the user's own cloned voice with Chatterbox (free, MIT, runs locally on the graphics card).
Writes <project>/voice/<shot>.wav and voice/voice.json like pipeline/voice.py; the word timings are filled in afterwards
by pipeline/voice_align.py (faster-whisper, in the transcribe venv), since Chatterbox gives none.

  .tools/venv-chatterbox/Scripts/python.exe pipeline/voice_chatterbox.py <project dir>

The storyboard's voice: {"provider": "chatterbox", "ref": "<10 s clip of the user's own voice>", "exaggeration": 0.55,
"cfg": 0.5, "seed": 7}; a shot may set its own "seed"
when a line comes out wrong. Only ever clone the user's own voice. Chatterbox's Perth watermark stays on.
"""
import json, os, sys
from pathlib import Path

project = Path(sys.argv[1])
root = Path(__file__).resolve().parent.parent
os.environ.setdefault('HF_HOME', str(root / '.tools' / 'hf-cache'))
import torch, torchaudio as ta
from chatterbox.tts import ChatterboxTTS

storyboard = json.loads((project / 'storyboard.json').read_text(encoding='utf8'))
settings = {'provider': 'chatterbox', 'exaggeration': 0.55, 'cfg': 0.5, 'seed': 7, **storyboard.get('voice', {})}
if settings['provider'] != 'chatterbox': sys.exit(f"voice_chatterbox.py: the storyboard asks for '{settings['provider']}'")
ref = (root / settings['ref']).resolve()
if not ref.exists(): sys.exit(f'voice_chatterbox.py: reference clip not found: {ref}')
out = project / 'voice'; out.mkdir(exist_ok=True)
index_file = out / 'voice.json'
previous = json.loads(index_file.read_text(encoding='utf8')) if index_file.exists() else {}
keys = ('provider', 'ref', 'exaggeration', 'cfg', 'seed')
same_voice = all(previous.get(k) == settings[k] for k in keys)

model = None
shots = {}
for shot in storyboard['shots']:
    text = (shot.get('narration') or '').strip()
    if not text: continue
    old = previous.get('shots', {}).get(shot['id'])
    seed = shot.get('seed', settings['seed'])
    if same_voice and old and old['text'] == text and old.get('seed', settings['seed']) == seed and (out / old['file']).exists() and old.get('words'):
        shots[shot['id']] = old; print(f"  {shot['id']}: unchanged, kept", flush=True); continue
    if model is None: model = ChatterboxTTS.from_pretrained(device='cuda' if torch.cuda.is_available() else 'cpu')
    torch.manual_seed(seed)
    wav = model.generate(text, audio_prompt_path=str(ref), exaggeration=settings['exaggeration'], cfg_weight=settings['cfg'])
    # trim the silence Chatterbox leaves around the line (keeps 40 ms either side)
    level = wav.abs()[0]; loud = (level > level.max() * 0.02).nonzero()
    if len(loud): wav = wav[:, max(0, int(loud[0]) - int(model.sr * .04)): int(loud[-1]) + int(model.sr * .04)]
    file = f"{shot['id']}.wav"; ta.save(str(out / file), wav, model.sr)
    shots[shot['id']] = {'text': text, 'file': file, 'duration': round(wav.shape[1] / model.sr, 3), 'timing': 'pending', 'words': [], **({'seed': seed} if seed != settings['seed'] else {})}
    print(f"  {shot['id']}: {wav.shape[1] / model.sr:.2f}s", flush=True)

index_file.write_text(json.dumps({**{k: settings[k] for k in keys}, 'shots': shots}, indent=2) + '\n', encoding='utf8')
