#!/usr/bin/env python3
"""Segmented, resumable downloader for setup-face-restore.bat.

Why: a single curl/pip stream was measured at ~415 kB/s on the
target machine while the same line tested at 723 Mbps on a phone
and GitHub ping was 60 ms with no loss. Splitting the file into
parallel Range requests avoids a per-connection throttle, and
keeping the partial segments means a rerun resumes instead of
restarting a 360 MB download from zero.

Stdlib only, so it runs in the fresh face-env before anything
else is installed. Prints progress with the measured speed so a
slow run shows where it is slow instead of a black window.
"""
import argparse
import hashlib
import os
import sys
import threading
import time
import urllib.request

CHUNK = 256 * 1024


def probe(url):
    """Return total size if the server honours Range, else None."""
    req = urllib.request.Request(url, headers={"Range": "bytes=0-0"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        if resp.status != 206:
            return None
        crange = resp.headers.get("Content-Range", "")
        # "bytes 0-0/376951650"
        if "/" in crange:
            total = crange.rsplit("/", 1)[1].strip()
            if total.isdigit():
                return int(total)
    return None


class Progress:
    def __init__(self, total):
        self.total = total
        self.done = 0
        self.lock = threading.Lock()
        self.start = time.time()
        self.last_print = 0.0

    def add(self, n):
        with self.lock:
            self.done += n
            now = time.time()
            if now - self.last_print >= 2.0 or self.done >= self.total:
                self.last_print = now
                elapsed = max(now - self.start, 0.001)
                speed = self.done / elapsed / (1024 * 1024)
                pct = 100.0 * self.done / self.total if self.total else 0
                print(
                    f"  {self.done / (1024 * 1024):.1f} / "
                    f"{self.total / (1024 * 1024):.1f} MB "
                    f"({pct:.0f}%) at {speed:.2f} MB/s",
                    flush=True,
                )


def download_segment(url, part_path, start, end, progress, errors):
    """Download bytes [start, end] inclusive into part_path, resuming."""
    want = end - start + 1
    have = os.path.getsize(part_path) if os.path.exists(part_path) else 0
    if have > want:  # stale part from a different file version
        have = 0
        os.remove(part_path)
    if have:
        progress.add(have)
    if have == want:
        return
    req = urllib.request.Request(
        url, headers={"Range": f"bytes={start + have}-{end}"}
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            if resp.status != 206:
                raise IOError(f"server ignored Range (HTTP {resp.status})")
            with open(part_path, "ab") as fh:
                while True:
                    data = resp.read(CHUNK)
                    if not data:
                        break
                    fh.write(data)
                    progress.add(len(data))
    except Exception as exc:  # keep the partial file for resume
        errors.append(f"segment {start}-{end}: {exc}")
        return
    got = os.path.getsize(part_path)
    if got != want:
        errors.append(f"segment {start}-{end}: got {got} of {want} bytes")


def download_single(url, dest, progress):
    """Fallback when Range is unsupported: one stream, resumable."""
    have = os.path.getsize(dest + ".part") if os.path.exists(dest + ".part") else 0
    headers = {"Range": f"bytes={have}-"} if have else {}
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=60) as resp:
        mode = "ab" if have and resp.status == 206 else "wb"
        if mode == "wb":
            have = 0
        progress.total = progress.total or (
            have + int(resp.headers.get("Content-Length") or 0)
        )
        if have:
            progress.add(have)
        with open(dest + ".part", mode) as fh:
            while True:
                data = resp.read(CHUNK)
                if not data:
                    break
                fh.write(data)
                progress.add(len(data))
    os.replace(dest + ".part", dest)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("url")
    ap.add_argument("dest")
    ap.add_argument("--segments", type=int, default=8)
    ap.add_argument("--sha256", default="")
    ap.add_argument("--size", type=int, default=0)
    args = ap.parse_args()

    total = probe(args.url)

    if os.path.exists(args.dest):
        size = os.path.getsize(args.dest)
        expected = args.size or total or 0
        if expected and size == expected and not args.sha256:
            print(f"{args.dest} already present, skipping download.")
            return 0
        if args.sha256:
            digest = hashlib.sha256()
            with open(args.dest, "rb") as fh:
                while True:
                    data = fh.read(CHUNK)
                    if not data:
                        break
                    digest.update(data)
            if digest.hexdigest().lower() == args.sha256.lower():
                print(f"{args.dest} already present and verified, skipping.")
                return 0
        # A partial file from an interrupted single-stream
        # download is a prefix of the real file: split it into
        # segment parts so those bytes are resumed, not lost.
        if total and 0 < size < total and args.segments > 1:
            print(f"Found a partial {args.dest} ({size} bytes); "
                  "splitting it into segments to resume.")
            seg = (total + args.segments - 1) // args.segments
            with open(args.dest, "rb") as src:
                remaining = size
                for i in range(args.segments):
                    if remaining <= 0:
                        break
                    take = min(seg, remaining)
                    part = f"{args.dest}.part{i}"
                    have = os.path.getsize(part) if os.path.exists(part) else 0
                    data = src.read(take)
                    if have < take:
                        with open(part, "wb") as out:
                            out.write(data)
                    remaining -= take
            os.remove(args.dest)
        else:
            print(f"{args.dest} exists but fails verification; "
                  "deleting and downloading again.")
            os.remove(args.dest)
    started = time.time()
    if total is None or args.segments <= 1:
        print("Server does not support segmented download; "
              "using a single resumable stream.")
        download_single(args.url, args.dest, Progress(total or 0))
    else:
        print(f"Downloading {total / (1024 * 1024):.1f} MB in "
              f"{args.segments} parallel segments (resumable).")
        seg = (total + args.segments - 1) // args.segments
        ranges = []
        for i in range(args.segments):
            start = i * seg
            end = min(start + seg - 1, total - 1)
            if start <= end:
                ranges.append((start, end))
        progress = Progress(total)
        errors = []
        threads = [
            threading.Thread(
                target=download_segment,
                args=(args.url, f"{args.dest}.part{i}", s, e, progress, errors),
            )
            for i, (s, e) in enumerate(ranges)
        ]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        if errors:
            print("Download incomplete; partial segments kept, "
                  "run setup again to resume:")
            for err in errors:
                print(" ", err)
            return 1
        with open(args.dest + ".tmp", "wb") as out:
            for i in range(len(ranges)):
                part = f"{args.dest}.part{i}"
                with open(part, "rb") as fh:
                    while True:
                        data = fh.read(CHUNK)
                        if not data:
                            break
                        out.write(data)
        if os.path.getsize(args.dest + ".tmp") != total:
            print("Merged size does not match the server size; "
                  "keeping parts, run setup again.")
            os.remove(args.dest + ".tmp")
            return 1
        os.replace(args.dest + ".tmp", args.dest)
        for i in range(len(ranges)):
            os.remove(f"{args.dest}.part{i}")

    if args.sha256:
        digest = hashlib.sha256()
        with open(args.dest, "rb") as fh:
            while True:
                data = fh.read(CHUNK)
                if not data:
                    break
                digest.update(data)
        if digest.hexdigest().lower() != args.sha256.lower():
            print("SHA256 mismatch; deleting the file, run setup again.")
            os.remove(args.dest)
            return 1
        print("SHA256 verified.")

    size = os.path.getsize(args.dest)
    elapsed = max(time.time() - started, 0.001)
    print(f"Done: {size / (1024 * 1024):.1f} MB in {elapsed:.0f}s "
          f"({size / elapsed / (1024 * 1024):.2f} MB/s average).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
