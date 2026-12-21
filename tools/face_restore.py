#!/usr/bin/env python3
"""Face restore sidecar for VideoAI Studio (Phuc hoi mat tab).

Batch over a directory of PNG frames: SCRFD (det_10g.onnx) finds
each face with 5 landmarks, the face is aligned to the FFHQ 512
template, CodeFormer (codeformer.onnx) restores it at the given
fidelity, and the result is pasted back with a feathered ellipse
mask. Frames with no face are copied through unchanged.

Usage:
  face_restore.py --input <dir> --output <dir> \
      [--fidelity 0.65] [--models-dir <dir>]

Models (default: tools/models next to this script):
  codeformer.onnx, det_10g.onnx

Progress protocol on stdout (same as the other sidecars):
  PROVIDER <name>          once, the ONNX provider actually used
  PROGRESS <done>/<total>  after every frame, flushed

Deps: onnxruntime (or onnxruntime-gpu), opencv-python-headless,
numpy. No PyTorch. CUDA is tried first and falls back to CPU with
a clear log line; CPU is slow (seconds per frame), CUDA on an
RTX 4070 is the intended path.
"""
import argparse
import os
import shutil
import sys
import time

import cv2
import numpy as np
import onnxruntime as ort

# FFHQ 512 alignment template (5 points: eyes, nose, mouth corners)
TEMPLATE = np.array([
    [192.98138, 239.94708],
    [318.90277, 240.1936],
    [256.63416, 314.01935],
    [201.26117, 371.41043],
    [313.08905, 371.15118],
], dtype=np.float32)

FRAME_EXTS = ('.png', '.jpg', '.jpeg')


_DLL_PRELOADED = False


def make_session(model_path):
    """CUDA first, CPU fallback. Returns (session, provider_name)."""
    global _DLL_PRELOADED
    if not _DLL_PRELOADED:
        _DLL_PRELOADED = True
        # onnxruntime-gpu wheels do not bundle CUDA/cuDNN; the
        # [cuda,cudnn] extras install them as NVIDIA pip wheels,
        # which are not on the Windows DLL search path until
        # preloaded. Without this the CUDA provider silently
        # fails to load and everything runs on CPU.
        preload = getattr(ort, 'preload_dlls', None)
        if preload is not None:
            try:
                preload()
            except Exception as exc:  # CPU fallback still works
                print(f'preload_dlls failed: {exc}', flush=True)
    available = ort.get_available_providers()
    providers = []
    if 'CUDAExecutionProvider' in available:
        providers.append('CUDAExecutionProvider')
    providers.append('CPUExecutionProvider')
    sess = ort.InferenceSession(model_path, providers=providers)
    return sess, sess.get_providers()[0]


def detect(sess, img):
    """SCRFD det_10g: returns list of (score, bbox, 5 landmarks)."""
    h, w = img.shape[:2]
    scale = min(640 / w, 640 / h)
    nw, nh = int(w * scale), int(h * scale)
    canvas = np.zeros((640, 640, 3), dtype=np.uint8)
    canvas[:nh, :nw] = cv2.resize(img, (nw, nh))
    blob = cv2.dnn.blobFromImage(
        canvas, 1 / 128.0, (640, 640), (127.5, 127.5, 127.5), swapRB=True
    )
    outs = sess.run(None, {sess.get_inputs()[0].name: blob})
    # det_10g outputs: scores(3 strides), bboxes, kps
    strides = [8, 16, 32]
    results = []
    for i, stride in enumerate(strides):
        scores = outs[i].reshape(-1)
        bboxes = outs[i + 3].reshape(-1, 4) * stride
        kpss = outs[i + 6].reshape(-1, 10) * stride
        fh, fw = 640 // stride, 640 // stride
        centers = np.stack(
            np.meshgrid(np.arange(fw), np.arange(fh)), axis=-1
        ).reshape(-1, 2)
        centers = np.repeat(centers, 2, axis=0).astype(np.float32) * stride
        for j in np.where(scores > 0.5)[0]:
            cx, cy = centers[j]
            x1, y1 = cx - bboxes[j][0], cy - bboxes[j][1]
            x2, y2 = cx + bboxes[j][2], cy + bboxes[j][3]
            kps = kpss[j].reshape(5, 2) + np.array([cx, cy], dtype=np.float32)
            results.append((
                float(scores[j]),
                np.array([x1, y1, x2, y2], dtype=np.float32) / scale,
                kps / scale,
            ))
    if not results:
        return []
    boxes = np.array([r[1] for r in results])
    scores = np.array([r[0] for r in results])
    idx = cv2.dnn.NMSBoxes(boxes.tolist(), scores.tolist(), 0.5, 0.4)
    return [results[i] for i in np.array(idx).flatten()]


def restore_frame(det, cf, img, fidelity):
    """Restore every face in one frame. Returns (image, face_count)."""
    faces = detect(det, img)
    if not faces:
        return img, 0
    out = img.copy()
    h, w = img.shape[:2]
    for _score, _bbox, kps in faces:
        M, _ = cv2.estimateAffinePartial2D(kps, TEMPLATE, method=cv2.LMEDS)
        if M is None:
            continue
        aligned = cv2.warpAffine(
            img, M, (512, 512), borderMode=cv2.BORDER_REPLICATE
        )
        x = aligned[:, :, ::-1].astype(np.float32) / 255.0
        x = (x - 0.5) / 0.5
        x = np.transpose(x, (2, 0, 1))[None]
        feeds = {cf.get_inputs()[0].name: x}
        if len(cf.get_inputs()) > 1:
            # weight is a scalar tensor(double) in this export;
            # float32 is rejected by ONNX Runtime.
            feeds[cf.get_inputs()[1].name] = np.array(fidelity, dtype=np.float64)
        y = cf.run(None, feeds)[0][0]
        if not np.isfinite(y).all():
            # Known NaN failure of this export: keep the original
            # face instead of pasting a black patch.
            print('WARNING NaN in CodeFormer output, keeping original face',
                  flush=True)
            continue
        restored = np.transpose(y, (1, 2, 0))
        restored = np.clip((restored * 0.5 + 0.5) * 255, 0, 255)
        restored = restored.astype(np.uint8)[:, :, ::-1]
        Minv = cv2.invertAffineTransform(M)
        warped = cv2.warpAffine(restored, Minv, (w, h))
        mask = np.zeros((512, 512), dtype=np.float32)
        cv2.ellipse(mask, (256, 270), (190, 230), 0, 0, 360, 1.0, -1)
        mask = cv2.GaussianBlur(mask, (0, 0), 12)
        mask = cv2.warpAffine(mask, Minv, (w, h))[:, :, None]
        out = (warped * mask + out * (1 - mask)).astype(np.uint8)
    return out, len(faces)


def main():
    parser = argparse.ArgumentParser(description='SCRFD + CodeFormer batch')
    parser.add_argument('--input', required=True, help='input frame dir')
    parser.add_argument('--output', required=True, help='output frame dir')
    parser.add_argument('--fidelity', type=float, default=0.65,
                        help='CodeFormer fidelity 0.5-0.95 (default 0.65)')
    parser.add_argument('--models-dir', default=None,
                        help='folder with codeformer.onnx + det_10g.onnx '
                             '(default: models next to this script)')
    args = parser.parse_args()

    models_dir = args.models_dir or os.path.join(
        os.path.dirname(os.path.abspath(__file__)), 'models'
    )
    det_path = os.path.join(models_dir, 'det_10g.onnx')
    cf_path = os.path.join(models_dir, 'codeformer.onnx')
    for p in (det_path, cf_path):
        if not os.path.exists(p):
            print(f'ERROR model not found: {p}. '
                  'Run tools/setup-face-restore.bat once.', flush=True)
            return 1
    if not os.path.isdir(args.input):
        print(f'ERROR input dir not found: {args.input}', flush=True)
        return 1
    os.makedirs(args.output, exist_ok=True)

    frames = sorted(
        f for f in os.listdir(args.input)
        if f.lower().endswith(FRAME_EXTS)
    )
    if not frames:
        print(f'ERROR no frames in {args.input}', flush=True)
        return 1

    det, det_provider = make_session(det_path)
    cf, cf_provider = make_session(cf_path)
    provider = cf_provider
    print(f'PROVIDER {provider} (detect={det_provider})', flush=True)
    if provider == 'CPUExecutionProvider':
        print('WARNING CodeFormer is running on CPU - expect seconds '
              'per frame. Install onnxruntime-gpu for CUDA.', flush=True)

    t0 = time.time()
    faces_total = 0
    for i, name in enumerate(frames, 1):
        src = os.path.join(args.input, name)
        dst = os.path.join(args.output, name)
        img = cv2.imread(src)
        if img is None:
            shutil.copyfile(src, dst)
        else:
            out, n_faces = restore_frame(det, cf, img, args.fidelity)
            faces_total += n_faces
            if n_faces == 0 and os.path.abspath(src) != os.path.abspath(dst):
                shutil.copyfile(src, dst)
            else:
                cv2.imwrite(dst, out)
        print(f'PROGRESS {i}/{len(frames)}', flush=True)

    print(f'DONE frames={len(frames)} faces={faces_total} '
          f'fidelity={args.fidelity} provider={provider} '
          f'elapsed={time.time() - t0:.1f}s', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
