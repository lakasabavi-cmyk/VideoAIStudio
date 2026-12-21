import { FC, useEffect, useRef, useState } from 'react'
import { ScanFace, FolderOpen, Play, Square, FileVideo } from 'lucide-react'
import { useSettingsStore } from '@/stores/settingsStore'
import { useVideoStore } from '@/stores/videoStore'

/**
 * Phục hồi mặt (v0.6.0): fixed four-stage pipeline for small,
 * blurry faces in low-resolution exports.
 *   1. RIFE ncnn-vulkan x2 fps (24 -> 48) at native size
 *   2. Real-ESRGAN ncnn-vulkan to 2x (480x864 -> 960x1728),
 *      model chosen in the tab (v0.6.5): animevideov3 at its
 *      native -s 2, or realesrnet-x4plus (no GAN texture) at
 *      -s 4 Lanczos-halved. Criterion: as little invented
 *      detail as possible before CodeFormer.
 *   3. SCRFD + CodeFormer ONNX face restore on upscaled frames
 *      (tools/face_restore.py sidecar, CUDA first, CPU fallback)
 *   4. FFmpeg rebuild MP4, libx264, yuv420p, BT.709 tags,
 *      original audio copied through
 * Output defaults to <name>_face48.mp4 next to the source and
 * never overwrites an earlier run.
 */
export const FaceRestore: FC = () => {
  const {
    rifePath,
    rifeModelPath,
    esrganPath,
    esrganModelsPath,
    facePythonPath,
    faceFidelity,
    faceUpscaleModel,
    updateSettings,
  } = useSettingsStore()
  const currentVideo = useVideoStore((s) => s.currentVideo)
  const [videoPath, setVideoPath] = useState('')
  const [outputPath, setOutputPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState('')
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const busyRef = useRef(false)

  const fidelity = faceFidelity ?? 0.65
  const upscaleModel = faceUpscaleModel ?? 'realesr-animevideov3'
  const sourcePath = videoPath || currentVideo?.path || ''

  useEffect(() => {
    window.electronAPI.onRenderProgress((update) => {
      if (!busyRef.current) return
      if (update.progress >= 0) setProgress(update.progress)
      if (update.stage) setStage(update.stage)
    })
  }, [])

  const defaultOutput = () => {
    if (!sourcePath) return ''
    const sep = sourcePath.includes('\\') ? '\\' : '/'
    const parts = sourcePath.split(sep)
    const name = parts.pop() ?? ''
    const base = name.replace(/\.[^.]+$/, '')
    return [...parts, `${base}_face48.mp4`].join(sep)
  }

  const pickVideo = async () => {
    const picked = await window.electronAPI.selectVideo()
    if (picked.success && picked.data) {
      setVideoPath(picked.data.filePath)
    }
  }

  const run = async () => {
    setError('')
    setResult('')
    if (!sourcePath) {
      setError('Chưa chọn video. Bấm "Chọn video" hoặc import video trước.')
      return
    }
    if (!rifePath) {
      setError(
        'Chưa đặt đường dẫn RIFE. Điền rife-ncnn-vulkan.exe trong Settings.'
      )
      return
    }
    if (!esrganPath) {
      setError(
        'Chưa đặt đường dẫn Real-ESRGAN. Điền ' +
          'realesrgan-ncnn-vulkan.exe trong Settings.'
      )
      return
    }
    if (!facePythonPath) {
      setError(
        'Chưa đặt Face restore python. Chạy ' +
          'tools\\setup-face-restore.bat một lần, rồi dán đường ' +
          'dẫn python.exe vào Settings.'
      )
      return
    }
    setBusy(true)
    busyRef.current = true
    setProgress(0)
    setStage('Starting')
    try {
      const res = await window.electronAPI.faceRestore({
        videoPath: sourcePath,
        outputPath: outputPath.trim(),
        rifePath,
        rifeModelPath: rifeModelPath ?? '',
        esrganPath,
        esrganModelsPath: esrganModelsPath ?? '',
        facePythonPath,
        fidelity,
        upscaleModel,
      })
      if (res.success && res.outputPath) {
        setResult(res.outputPath)
        setProgress(100)
        setStage('Done')
      } else {
        setError(res.error ?? 'Face restore failed.')
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
      busyRef.current = false
    }
  }

  const cancel = async () => {
    await window.electronAPI.cancelActiveProcessing()
  }

  return (
    <div className="p-8 space-y-6 max-w-4xl">
      <div>
        <h1 className="text-4xl font-bold text-white mb-2 flex items-center gap-3">
          <ScanFace className="text-indigo-500" size={36} />
          Phục hồi mặt
        </h1>
        <p className="text-gray-400">
          Chuỗi cho video mặt nhỏ, mờ: RIFE nhân đôi fps
          (24 → 48), Real-ESRGAN phóng x2 (480×864 → 960×1728),
          CodeFormer khôi phục mặt trên frame đã phóng,
          rồi ghép MP4 chuẩn màu BT.709, giữ nguyên tiếng gốc.
        </p>
      </div>

      <div className="bg-gray-900 rounded-lg p-6 space-y-4">
        <div className="text-sm text-gray-300">
          Video nguồn
          <div className="flex gap-2 mt-1">
            <button
              onClick={pickVideo}
              disabled={busy}
              className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm hover:bg-gray-700 disabled:opacity-50 flex items-center gap-2"
            >
              <FileVideo size={16} /> Chọn video
            </button>
            {videoPath && currentVideo && (
              <button
                onClick={() => setVideoPath('')}
                className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-400 text-sm hover:bg-gray-700"
              >
                Dùng video hiện hành
              </button>
            )}
          </div>
          <p className="text-xs text-gray-500 mt-1 break-all">
            {sourcePath
              ? sourcePath
              : 'Chưa có video — chọn file hoặc import ở tab Import.'}
          </p>
        </div>

        <label className="block text-sm text-gray-300">
          Model phóng x2 (ít bịa chi tiết nhất có thể)
          <select
            value={upscaleModel}
            disabled={busy}
            onChange={(e) =>
              updateSettings({
                faceUpscaleModel: e.target.value as
                  | 'realesr-animevideov3'
                  | 'realesrnet-x4plus',
              })
            }
            className="w-full mt-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm disabled:opacity-50"
          >
            <option value="realesr-animevideov3">
              realesr-animevideov3 · x2 gốc (-s 2) · nhanh, ít bịa,
              da có thể mịn quá
            </option>
            <option value="realesrnet-x4plus">
              realesrnet-x4plus · x4 rồi hạ về x2 · không GAN,
              trung thực, chậm hơn
            </option>
          </select>
        </label>

        <label className="block text-sm text-gray-300">
          Độ giữ mặt gốc (fidelity): {fidelity.toFixed(2)}
          {fidelity <= 0.65
            ? ' (sửa mạnh, nét hơn)'
            : fidelity >= 0.85
              ? ' (giữ mặt gốc, ít bịa chi tiết)'
              : ' (cân bằng)'}
          <input
            type="range"
            min={0.5}
            max={0.95}
            step={0.05}
            value={fidelity}
            disabled={busy}
            onChange={(e) =>
              updateSettings({ faceFidelity: Number(e.target.value) })
            }
            className="w-full mt-1 accent-indigo-500"
          />
          <span className="flex justify-between text-xs text-gray-500">
            <span>0.50 sửa mạnh</span>
            <span>0.65 mặc định</span>
            <span>0.95 giữ gốc</span>
          </span>
        </label>

        <label className="block text-sm text-gray-300">
          File MP4 xuất ra (để trống = _face48.mp4 cạnh video nguồn)
          <input
            type="text"
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            placeholder={defaultOutput() || 'C:\\...\\video_face48.mp4'}
            className="w-full mt-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm"
          />
        </label>

        <div className="flex gap-3">
          <button
            onClick={run}
            disabled={busy}
            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg transition-colors flex items-center gap-2"
          >
            <Play size={18} /> Chạy phục hồi mặt
          </button>
          {busy && (
            <button
              onClick={cancel}
              className="px-6 py-3 bg-gray-800 hover:bg-gray-700 text-gray-200 rounded-lg transition-colors flex items-center gap-2"
            >
              <Square size={18} /> Dừng
            </button>
          )}
        </div>

        {busy && (
          <div>
            <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-xs text-gray-500 mt-1">
              {stage} — {Math.round(progress)}%
            </p>
          </div>
        )}

        {error && <p className="text-sm text-red-400">{error}</p>}

        {result && (
          <div className="space-y-3">
            <p className="text-sm text-green-400 break-all">
              Xong: {result}
            </p>
            <button
              onClick={() => window.electronAPI.openFolder(result)}
              className="px-4 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm hover:bg-gray-700 flex items-center gap-2"
            >
              <FolderOpen size={16} /> Mở thư mục chứa file
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
