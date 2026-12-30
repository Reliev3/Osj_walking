#!/usr/bin/env python3
"""EN narration: TTS (Helio) -> loudnorm -16 LUFS / TP -1 -> public/assets/audio/en/"""
import json, os, re, subprocess, sys

REPO = os.path.expanduser("~/workspace/osj_walking")
RAW = "/tmp/osj_raw_en"
os.makedirs(RAW, exist_ok=True)
VOICE = "avocado_v2:MAI_03"

def body(path):
    text = open(path, encoding="utf-8").read()
    if text.startswith("---"):
        text = text[text.find("\n---", 3) + 4:]
    text = re.sub(r"^#+\s.*$", "", text, flags=re.M)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    return re.sub(r"\n{2,}", "\n\n", text.replace("*", "")).strip()

def measure(path):
    r = subprocess.run(["ffmpeg", "-i", path, "-af",
                        "loudnorm=I=-16:TP=-1:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True)
    return json.loads(re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", r.stderr, re.S).group(0))

results = []
for i in range(1, 11):
    stop = f"stop_{i:02d}"
    text = body(f"{REPO}/content/scripts/en/{stop}.md")
    words = len(text.split())
    raw, out = f"{RAW}/{stop}.mp3", f"{REPO}/public/assets/audio/en/{stop}.mp3"
    src = raw
    if os.path.exists(raw) and os.path.getsize(raw) > 10000:
        pass
    elif os.path.exists(out) and os.path.getsize(out) > 100000:
        src = out  # renormalize existing final (raw lost in restart)
        raw = f"{RAW}/{stop}_src.mp3"
        subprocess.run(["cp", out, raw], check=True)
        src = raw
    else:
        r = subprocess.run(["/opt/hatch/bin/tts", "speak", "--voice", VOICE,
                            "--language", "en", "--output", raw,
                            "--text-stdin", "--timeout-secs", "300"],
                           input=text.encode(), capture_output=True, timeout=360)
        print(stop, "tts rc", r.returncode, flush=True)
        if r.returncode != 0:
            print(r.stdout.decode()[-500:], r.stderr.decode()[-500:]); sys.exit(1)
    m = measure(src)
    af = (f"loudnorm=I=-16:TP=-1:LRA=11:measured_I={m['input_i']}"
          f":measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}"
          f":measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=false")
    tmp = f"{RAW}/{stop}_norm.mp3"
    r = subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", src, "-af", af,
                        "-ac", "1", "-ar", "44100", "-codec:a", "libmp3lame",
                        "-b:a", "112k", tmp], capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-1000:]); sys.exit(1)
    subprocess.run(["cp", tmp, out], check=True)
    dur = float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", out], text=True))
    m2 = measure(out)
    results.append(dict(stop=stop, words=words, duration=round(dur, 1),
                        expected=round(words / 150 * 60, 1),
                        wpm=round(words / dur * 60), size=os.path.getsize(out),
                        lufs=float(m2["input_i"]), tp=float(m2["input_tp"])))
    print(results[-1], flush=True)

json.dump(results, open("/tmp/osj_narration_results.json", "w"), indent=1)
print("TOTAL dur", round(sum(r["duration"] for r in results), 1),
      "size", sum(r["size"] for r in results))
