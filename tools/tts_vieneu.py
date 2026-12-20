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


def time_stretch(audio, speed: float):
    """WSOLA time-stretch: speed < 1 reads slower, pitch unchanged.
    VieNeu has no speed parameter, so pace is adjusted here."""
    if len(audio) == 0 or speed <= 0:
        return audio
    frame = 2048
    synth_hop = 512
    analysis_hop = synth_hop * speed
    window = np.hanning(frame).astype(np.float32)
    out_len = int(len(audio) / speed) + frame
    out = np.zeros(out_len, dtype=np.float32)
    norm = np.zeros(out_len, dtype=np.float32)
    tolerance = 256
    in_pos = 0.0
    out_pos = 0
    while out_pos + frame < out_len and int(in_pos) + frame < len(audio):
        center = int(in_pos)
        if out_pos > 0:
            # Find the offset near center that best continues the
            # already-synthesized overlap, to avoid echo/doubling.
            overlap = frame - synth_hop
            target = out[out_pos:out_pos + overlap]
            lo = max(0, center - tolerance)
            hi = min(len(audio) - frame, center + tolerance)
            best, best_err = center, None
            for cand in range(lo, hi + 1, 16):
                err = float(np.mean((audio[cand:cand + overlap] - target) ** 2))
                if best_err is None or err < best_err:
                    best, best_err = cand, err
            center = best
        segment = audio[center:center + frame] * window
        out[out_pos:out_pos + frame] += segment
        norm[out_pos:out_pos + frame] += window
        in_pos += analysis_hop
        out_pos += synth_hop
    valid = norm > 1e-3
    out[valid] /= norm[valid]
    return out[:int(len(audio) / speed)]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text-file", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--voice", default="Minh Quân")
    parser.add_argument("--ref-audio", default="")
    parser.add_argument("--speed", type=float, default=1.0)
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

    audio = np.concatenate(parts)
    if abs(args.speed - 1.0) > 0.01:
        audio = time_stretch(audio, args.speed)
    sf.write(args.output, audio, SAMPLE_RATE)
    print("PROGRESS 100", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
