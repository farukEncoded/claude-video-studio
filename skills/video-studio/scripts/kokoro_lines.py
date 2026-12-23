"""Speak several lines with the free Kokoro voice after loading it once (loading is the slow part).

Usage: python kokoro_lines.py job.json
job.json: {"model": path, "voices": path, "voice": id, "speed": 1.0, "lang": "en-us", "lines": [{"text": ..., "out": path}]}
Prints the number of each finished line. Used by lib/tts.mjs, which falls back to `hyperframes tts` if this fails.
"""
import inspect
import json
import os
import shutil
import sys
import tempfile


def short_espeak_data(kokoro_class):
    """espeak-ng cannot read its data from very long Windows paths, so hand it a copy in the temp folder."""
    if os.name != "nt" or "espeak_config" not in inspect.signature(kokoro_class.__init__).parameters:
        return {}
    import espeakng_loader
    from kokoro_onnx.config import EspeakConfig

    data = espeakng_loader.get_data_path()
    if len(data) < 200:
        return {}
    copy = os.path.join(tempfile.gettempdir(), "video-studio-espeak-data")
    if not os.path.isdir(copy):
        part = f"{copy}.{os.getpid()}"
        shutil.copytree(data, part)
        try:
            os.rename(part, copy)
        except OSError:
            shutil.rmtree(part, ignore_errors=True)
    return {"espeak_config": EspeakConfig(data_path=copy)}


def main():
    with open(sys.argv[1], encoding="utf-8") as f:
        job = json.load(f)
    from kokoro_onnx import Kokoro
    import soundfile

    kokoro = Kokoro(job["model"], job["voices"], **short_espeak_data(Kokoro))
    options = {"voice": job["voice"], "speed": float(job.get("speed") or 1)}
    if job.get("lang") and "lang" in inspect.signature(kokoro.create).parameters:
        options["lang"] = job["lang"]
    for number, line in enumerate(job["lines"], 1):
        samples, rate = kokoro.create(line["text"], **options)
        soundfile.write(line["out"], samples, rate)
        print(number, flush=True)


if __name__ == "__main__":
    main()
