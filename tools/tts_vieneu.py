#!/usr/bin/env python3
"""VieNeu-TTS v3 Turbo sidecar for VideoAI Studio.

Reads text from a UTF-8 file, synthesizes 48 kHz WAV with a preset
voice (or a cloned voice from a 3-8s reference clip). Long text is
split into sentence chunks so progress can be reported per chunk.
Prints PROGRESS <pct> and STAGE <label> lines on stdout, the same
protocol tools/transcribe.py uses.

Environment: tools/setup-vieneu.bat (venv with pinned vieneu).
License: VieNeu v3 Turbo is Apache-2.0; generated audio may be
used commercially. Do not swap in the old 0.3B model (CC BY-NC).
"""
import argparse
import re
import sys

import numpy as np
import soundfile as sf

SAMPLE_RATE = 48000
MAX_CHARS = 220


def chunk_text(text: str):
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return []
    sentences = re.split(r"(?<=[.!?…])\s+", text)
    chunks, current = [], ""
    for sentence in sentences:
        while len(sentence) > MAX_CHARS:
            cut = sentence.rfind(" ", 0, MAX_CHARS)
            if cut <= 0:
                cut = MAX_CHARS
            piece, sentence = sentence[:cut].strip(), sentence[cut:].strip()
            if current:
                chunks.append(current)
                current = ""
            if piece:
                chunks.append(piece)
        if current and len(current) + 1 + len(sentence) > MAX_CHARS:
            chunks.append(current)
            current = sentence
        else:
            current = f"{current} {sentence}".strip()
    if current:
        chunks.append(current)
    return chunks


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text-file", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--voice", default="Minh Quân")
    parser.add_argument("--ref-audio", default="")
    args = parser.parse_args()

    with open(args.text_file, encoding="utf-8") as fh:
        text = fh.read()
    chunks = chunk_text(text)
    if not chunks:
        print("No text to read.", file=sys.stderr)
        return 2

    print("STAGE Loading VieNeu model", flush=True)
    from vieneu import Vieneu

    tts = Vieneu()
    silence = np.zeros(int(SAMPLE_RATE * 0.25), dtype=np.float32)
    parts = []
    for i, chunk in enumerate(chunks):
        print(f"STAGE Reading part {i + 1}/{len(chunks)}", flush=True)
        if args.ref_audio:
            audio = tts.infer(text=chunk, ref_audio=args.ref_audio)
        else:
            audio = tts.infer(text=chunk, voice=args.voice)
        parts.append(np.asarray(audio, dtype=np.float32).reshape(-1))
        if i < len(chunks) - 1:
            parts.append(silence)
        print(f"PROGRESS {(i + 1) * 100 / len(chunks):.1f}", flush=True)

    sf.write(args.output, np.concatenate(parts), SAMPLE_RATE)
    print("PROGRESS 100", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
