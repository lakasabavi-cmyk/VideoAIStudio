import { FC, useEffect, useRef, useState } from 'react'
import { AudioLines, FolderOpen, Play, Square } from 'lucide-react'
import { useSettingsStore } from '@/stores/settingsStore'
import { useVideoStore } from '@/stores/videoStore'
import { TTS_VOICES } from '@/lib/ttsVoices'
import { toFileUrl } from '@/lib/files'

/**
 * Read (TTS): VieNeu-TTS v3 Turbo narration. Paste text, pick one
 * of the 23 preset voices or clone a voice from a 3-8 second
 * sample, and export a 48 kHz WAV next to the current video (or
 * wherever the output path points). The WAV then goes into the
 * Timeline voice lane or Add Music like any other audio file.
 */
export const Tts: FC = () => {
  const { vieneuPythonPath, ttsVoice, ttsSpeed, updateSettings } =
    useSettingsStore()
  const currentVideo = useVideoStore((s) => s.currentVideo)
  const [text, setText] = useState('')
  const [clonePath, setClonePath] = useState('')
  const [outputPath, setOutputPath] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [stage, setStage] = useState('')
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const busyRef = useRef(false)

  useEffect(() => {
    window.electronAPI.onRenderProgress((update) => {
      if (!busyRef.current) return
      if (update.progress >= 0) setProgress(update.progress)
      if (update.stage) setStage(update.stage)
    })
  }, [])

  const defaultOutput = () => {
    if (!currentVideo) return ''
    const sep = currentVideo.path.includes('\\') ? '\\' : '/'
    const parts = currentVideo.path.split(sep)
    parts.pop()
    return [...parts, 'voice.wav'].join(sep)
  }

  const pickClone = async () => {
    const picked = await window.electronAPI.selectFiles('audio')
    if (picked.success && picked.data?.[0]) {
      setClonePath(picked.data[0].filePath)
    }
  }

  const speak = async () => {
    setError('')
    setResult('')
    if (!vieneuPythonPath) {
      setError(
        'Chưa đặt VieNeu python. Chạy tools\\setup-vieneu.bat một lần, ' +
          'rồi dán đường dẫn python.exe vào Settings.'
      )
      return
    }
    if (!text.trim()) {
      setError('Chưa có văn bản để đọc.')
      return
    }
    const out = outputPath.trim() || defaultOutput()
    if (out && !/^[A-Za-z]:\\/.test(out) && !out.startsWith('/')) {
      setError(
        'Đường dẫn file xuất ra chưa đủ. Nhập đường dẫn đầy đủ, ví dụ D:\\voice\\voice.wav'
      )
      return
    }
    if (!out) {
      setError(
        'Chưa có video hiện hành để đặt file cạnh đó — nhập đường dẫn file WAV xuất ra.'
      )
      return
    }
    setBusy(true)
    busyRef.current = true
    setProgress(0)
    setStage('Starting')
    try {
      const res = await window.electronAPI.ttsSpeak({
        text,
        voice: ttsVoice,
        refAudioPath: clonePath,
        outputPath: out,
        pythonPath: vieneuPythonPath,
        speed: (ttsSpeed ?? 100) / 100,
      })
      if (res.success && res.outputPath) {
        setResult(res.outputPath)
        setProgress(100)
        setStage('Done')
      } else {
        setError(res.error ?? 'TTS failed.')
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
          <AudioLines className="text-indigo-500" size={36} />
          Đọc (TTS)
        </h1>
        <p className="text-gray-400">
          VieNeu-TTS v3 Turbo chạy CPU ngay trên máy, xuất WAV 48kHz.
          Lần đọc đầu tiên tải model khoảng 600 MB, sau đó chạy offline.
          Chèn [cười] hoặc [thở dài] trong câu để thêm cảm xúc.
        </p>
      </div>

      <div className="bg-gray-900 rounded-lg p-6 space-y-4">
        <label className="block text-sm text-gray-300">
          Văn bản ({text.length} ký tự)
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={8}
            placeholder="Dán văn bản cần đọc vào đây…"
            className="w-full mt-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm"
          />
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="block text-sm text-gray-300">
            Giọng mẫu
            <select
              value={ttsVoice}
              disabled={!!clonePath}
              onChange={(e) => updateSettings({ ttsVoice: e.target.value })}
              className="w-full mt-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm disabled:opacity-50"
            >
              {TTS_VOICES.map((v) => (
                <option key={v.name} value={v.name}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <div className="text-sm text-gray-300">
            Nhân bản giọng (mẫu 3–8 giây)
            <div className="flex gap-2 mt-1">
              <button
                onClick={pickClone}
                className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm hover:bg-gray-700"
              >
                Chọn file mẫu
              </button>
              {clonePath && (
                <button
                  onClick={() => setClonePath('')}
                  className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-400 text-sm hover:bg-gray-700"
                >
                  Bỏ mẫu
                </button>
              )}
            </div>
            {clonePath && (
              <p className="text-xs text-gray-500 mt-1 break-all">
                Đang nhân bản từ: {clonePath}
              </p>
            )}
          </div>
        </div>

        <label className="block text-sm text-gray-300">
          Tốc độ đọc: {ttsSpeed ?? 100}%
          {ttsSpeed === 100 ? ' (tự nhiên)' : ttsSpeed < 100 ? ' (chậm hơn)' : ' (nhanh hơn)'}
          <input
            type="range"
            min={70}
            max={130}
            step={5}
            value={ttsSpeed ?? 100}
            onChange={(e) =>
              updateSettings({ ttsSpeed: Number(e.target.value) })
            }
            className="w-full mt-1 accent-indigo-500"
          />
          <span className="flex justify-between text-xs text-gray-500">
            <span>70% chậm</span>
            <span>100%</span>
            <span>130% nhanh</span>
          </span>
        </label>

        <label className="block text-sm text-gray-300">
          File WAV xuất ra (để trống = voice.wav cạnh video hiện hành)
          <input
            type="text"
            value={outputPath}
            onChange={(e) => setOutputPath(e.target.value)}
            placeholder={defaultOutput() || 'C:\\...\\voice.wav'}
            className="w-full mt-1 px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-gray-200 text-sm"
          />
        </label>

        <div className="flex gap-3">
          <button
            onClick={speak}
            disabled={busy}
            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-lg transition-colors flex items-center gap-2"
          >
            <Play size={18} /> Đọc thành tiếng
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
            <audio controls src={toFileUrl(result)} className="w-full" />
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
