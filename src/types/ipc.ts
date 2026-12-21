export interface IpcMessage<T = any> {
  type: string
  payload: T
  id?: string
}

export interface VideoImportRequest {
  filePath: string
}

export interface VideoImportResponse {
  id: string
  name: string
  path: string
  metadata: {
    duration: number
    width: number
    height: number
    fps: number
    codec: string
    bitrate: string
  }
}

export interface RemoveSilenceRequest {
  videoPath: string
  threshold?: number
  outputPath?: string
}

export interface AdjustVolumeRequest {
  videoPath: string
  /** Volume of the original audio track, 0-1 (0 = fully muted). */
  volume: number
  outputPath?: string
}

export interface GetLastFrameRequest {
  videoPath: string
  outputPath?: string
}

export interface MergeVideosRequest {
  videoPaths: string[]
  outputPath: string
}

/** Duplicate-frame scan (v0.4.5): freezedetect over a joined
 * video. Chained clips share one frame at each join (last
 * frame of clip N = first frame of clip N+1); when a join
 * kept both copies the joined video shows a 1-frame freeze. */
export interface ScanDuplicatesRequest {
  videoPath: string
}

/** One frozen run found by the scan. */
export interface FrozenRun {
  /** Time the frozen run starts, seconds. */
  startSeconds: number
  /** Length of the frozen run, seconds. */
  durationSeconds: number
  /** Frame index (0-based) of the first frame of the run. */
  frameIndex: number
  /** How many frames the run spans (1 extra copy = 2). */
  frameCount: number
}

export interface ScanDuplicatesResult {
  success: boolean
  error?: string
  fps?: number
  /** Short frozen runs (<= 3 frames): duplicate-frame joins.
   * Dropping frameIndex+1 .. frameIndex+frameCount-1 removes
   * the extra copies. */
  duplicates?: FrozenRun[]
  /** Longer frozen runs: intentional holds, reported only. */
  holds?: FrozenRun[]
}

export interface DropFramesRequest {
  videoPath: string
  outputPath: string
  /** 0-based frame indexes to remove (video and the matching
   * audio slice, so sync is kept). */
  frameIndexes: number[]
}

export interface UpscaleRequest {
  videoPath: string
  outputPath: string
  method: 'none' | 'lanczos' | 'realesrgan'
  /** Lanczos: target height in pixels (1080, 1440, 2160, 4320). */
  targetHeight?: number
  /** Real-ESRGAN: scale factor and model name for the ncnn binary. */
  scale?: number
  model?: string
  exePath?: string
  modelsPath?: string
  /** Tile size in px for the ncnn binary (0/undefined = auto). */
  tileSize?: number
  /** Sharpen pass (ffmpeg unsharp) during the rebuild stage. */
  sharpen?: 'off' | 'light' | 'medium' | 'strong'
  /** Optional RIFE interpolation stage (runs before the upscale). */
  rife?: { exePath: string; modelPath: string; multiplier: number }
}

/** Progress event payload; stage is set by multi-stage jobs. */
export interface RenderProgressUpdate {
  progress: number
  stage?: string
}

export interface SystemStats {
  cpuPercent: number
  ramUsedGB: number
  ramTotalGB: number
  ramPercent: number
  /** Present when nvidia-smi answered (NVIDIA GPU + driver). */
  gpu?: {
    name: string
    utilPercent: number
    vramUsedMB: number
    vramTotalMB: number
    tempC: number
  }
  /** CPU temperature when the OS exposes it (WMI thermal zone). */
  cpuTempC?: number
}

export interface TrimRequest {
  videoPath: string
  outputPath: string
  startSeconds: number
  endSeconds: number
}

export interface SplitRequest {
  videoPath: string
  /** Folder the parts are written into. */
  partsDir: string
  mode: 'at' | 'segments'
  atSeconds?: number
  segmentSeconds?: number
}

export interface CropRequest {
  videoPath: string
  outputPath: string
  x: number
  y: number
  width: number
  height: number
}

export interface SpeedRequest {
  videoPath: string
  outputPath: string
  /** >1 is faster, <1 is slower (0.5 = half speed). */
  factor: number
}

export type TransformKind = 'rot90' | 'rot-90' | 'rot180' | 'flipH' | 'flipV'

export interface TransformRequest {
  videoPath: string
  outputPath: string
  transform: TransformKind
}

export interface TimelineThumbsRequest {
  videoPath: string
  outputPath: string
  columns?: number
  rows?: number
}

export interface AddMusicRequest {
  videoPath: string
  musicPath: string
  musicVolume: number
  /** Volume of the original track in the mix, 0-1 (0 = muted). */
  originalVolume?: number
  outputPath: string
}

export interface ExportRequest {
  videoPath: string
  outputPath: string
  format: 'mp4' | 'webm' | 'mov'
  quality: 'low' | 'medium' | 'high'
}

/** Result returned by every ffmpeg processing handler. */
export interface ProcessResult {
  success: boolean
  outputPath?: string
  error?: string
}

export interface ComposeRequest {
  /** Video clips with absolute timeline offsets (seconds). */
  clips: {
    path: string
    startSeconds: number
    endSeconds: number
    offsetSeconds: number
    dropFirstFrame?: boolean
    /** Transition into this clip: fade | dissolve | zoom | slide. */
    transition?: string
    /** Color filter (built-in LUT id) on this clip, or 'none'. */
    filter?: string
    /** Filter strength 0-100. */
    filterStrength?: number
    /** Resolved .cube path for the filter (main process only). */
    lutPath?: string
  }[]
  /** Added audio clips at absolute start times, pre-trimmed. */
  audioClips: {
    path: string
    volume: number
    startAtSeconds: number
    startSeconds: number
    endSeconds: number
    lane?: string
  }[]
  /** Per-lane (track) fade durations in seconds. */
  audioLaneFades?: Record<
    string,
    { fadeInSeconds: number; fadeOutSeconds: number }
  >
  /** Auto Audio Ducking: dip the music lane while voice plays. */
  ducking?: boolean
  /** Volume of the clips' own audio, 0-1 (0 = muted). */
  originalVolume: number
  /** Video-track audio fades in seconds. */
  originalFadeInSeconds?: number
  originalFadeOutSeconds?: number
  outputPath: string
}

export interface WaveformRequest {
  path: string
  startSeconds: number
  endSeconds: number
  buckets: number
}

export interface FrameExtractRequest {
  path: string
  timeSeconds: number
  which: 'first' | 'last'
  rangeStartSeconds: number
}

/** Frame compare (Render Queue, v0.4.3): same-timestamp frame from
 * two videos — the two ticked jobs' outputs. */
export interface FrameCompareRequest {
  /** First video (left side). */
  firstPath: string
  /** Second video (right side). */
  secondPath: string
}

export interface FrameCompareResult {
  /** Extracted PNG of the first video at timeSeconds. */
  firstFrame: string
  /** Extracted PNG of the second video at the same timeSeconds. */
  secondFrame: string
  /** Timestamp (seconds) both frames were taken at: half the
   * shorter video's duration, so the moment exists in both. */
  timeSeconds: number
  firstWidth: number
  firstHeight: number
  secondWidth: number
  secondHeight: number
}

export interface ThumbnailsRequest {
  videoPath: string
  startSeconds: number
  endSeconds: number
  count: number
}

/** One word of a transcript, timed on the ORIGINAL media. */
export interface TranscriptWord {
  start: number
  end: number
  /** The word as recognized (trimmed, no leading space). */
  word: string
  probability?: number
  /** Marked for removal: cutting the video removes this word. */
  cut?: boolean
  /** User-corrected display text (subtitles only; audio unchanged). */
  text?: string
}

export interface TranscriptSegment {
  start: number
  end: number
  words: TranscriptWord[]
}

/** The `<media>.transcript.json` sidecar written by faster-whisper. */
export interface TranscriptData {
  version: 1
  mediaPath: string
  language: string
  duration: number
  model?: string
  segments: TranscriptSegment[]
}

export interface TranscribeRequest {
  videoPath: string
  /** python.exe of the environment created by tools/setup-whisper.bat. */
  pythonPath: string
  model: string
  /** 'vi', 'en', ... or 'auto' to detect. */
  language: string
}

/** Read (TTS) job: VieNeu-TTS v3 Turbo sidecar (tools/tts_vieneu.py). */
export interface TtsRequest {
  text: string
  /** Preset voice name, e.g. 'Minh Quân' (ignored when refAudioPath set). */
  voice: string
  /** 3-8s voice sample to clone; '' = use the preset voice. */
  refAudioPath: string
  outputPath: string
  /** python.exe of the environment created by tools/setup-vieneu.bat. */
  pythonPath: string
  /** Reading speed 0.7-1.3 (1 = natural); pitch unchanged. */
  speed: number
}

/**
 * Face restore job (Phục hồi mặt tab, v0.6.0): RIFE x2 fps ->
 * Real-ESRGAN -n realesrgan-x4plus -s 4, halved to 2x -> SCRFD + CodeFormer
 * ONNX face restore -> FFmpeg rebuild with BT.709 tags.
 */
export interface FaceRestoreRequest {
  videoPath: string
  /** '' = next to the source with the _face48.mp4 suffix. */
  outputPath: string
  /** rife-ncnn-vulkan executable (Settings). */
  rifePath: string
  /** RIFE model folder ('' = rife-v4.6 next to the executable). */
  rifeModelPath: string
  /** realesrgan-ncnn-vulkan executable (Settings). */
  esrganPath: string
  /** Real-ESRGAN models folder ('' = models next to the exe). */
  esrganModelsPath: string
  /** python.exe of the env created by tools/setup-face-restore.bat. */
  facePythonPath: string
  /** CodeFormer fidelity 0.5-0.95 (0.65 default). */
  fidelity: number
  /** ESRGAN model (v0.6.5): 'realesr-animevideov3' runs its
      native x2 weights at -s 2; 'realesrnet-x4plus' (no GAN
      step) runs -s 4 then Lanczos-halves to 2x. */
  upscaleModel: 'realesr-animevideov3' | 'realesrnet-x4plus'
}

export interface TranscriptLoadResult {
  success: boolean
  data?: TranscriptData | null
  error?: string
}

export interface SubtitleExportRequest {
  videoPath: string
  data: TranscriptData
  format: 'srt' | 'ass'
}

export interface TranscriptCutsRequest {
  videoPath: string
  outputPath: string
}

export interface BurnSubtitlesRequest {
  videoPath: string
  outputPath: string
}

/**
 * Color Grade job (v0.4.0): auto brightness balance (2-pass
 * signalstats + one fixed colorlevels) + a 3D LUT with
 * adjustable strength. Output is <name>.graded.mp4.
 */
export interface ColorGradeRequest {
  videoPath: string
  outputPath: string
  /** Auto brightness balance (2-pass signalstats + colorlevels). */
  autoBalance: boolean
  /** Built-in LUT id (see src/lib/luts.ts), 'none', or 'custom'. */
  lut: string
  /** Custom .cube file path (used when lut === 'custom'). */
  customLutPath?: string
  /** LUT strength 0-100 (70 = default). */
  strength: number
}
