export interface VideoFile {
  id: string
  path: string
  name: string
  duration: number
  width: number
  height: number
  fps: number
  codec: string
  bitrate: string
  size: number
  createdAt: Date
}

export interface Project {
  id: string
  name: string
  description?: string
  videos: VideoFile[]
  settings: ProjectSettings
  createdAt: Date
  updatedAt: Date
}

export interface ProjectSettings {
  removeSilence: boolean
  /** python.exe of the faster-whisper environment (Settings). */
  whisperPythonPath: string
  /** faster-whisper model name, e.g. 'large-v3'. */
  whisperModel: string
  /** Transcription language: 'vi', 'en', ... or 'auto'. */
  whisperLanguage: string
  /** python.exe of the VieNeu-TTS environment (Settings). */
  vieneuPythonPath: string
  /** VieNeu preset voice for Read (TTS), e.g. 'Minh Quân'. */
  ttsVoice: string
  /** Read (TTS) speed percent, 70-130 (100 = natural). */
  ttsSpeed: number
  /** python.exe of the face-restore environment (Settings). */
  facePythonPath: string
  /** CodeFormer fidelity for the Phục hồi mặt tab, 0.5-0.95. */
  faceFidelity: number
  /** ESRGAN model for the Phục hồi mặt tab (v0.6.5): the light
      video model at native -s 2, or the no-GAN photo model at
      -s 4 halved to 2x. Hung's criterion: add as little
      invented detail as possible before CodeFormer. */
  faceUpscaleModel: 'realesr-animevideov3' | 'realesrnet-x4plus'
  silenceThreshold: number
  backgroundMusic?: string
  musicVolume: number
  /** Volume of the ORIGINAL audio track, 0-100 percent (0 = muted). */
  originalVolume: number
  exportFormat: 'mp4' | 'webm' | 'mov'
  exportQuality: 'low' | 'medium' | 'high'
  /** Upscale method: none (RIFE / sharpen only), faithful Lanczos
   * resize, or Real-ESRGAN. Lanczos runs the frame pipeline (with
   * RIFE / sharpen) when either is on, otherwise a single fast
   * pass. */
  upscaleMethod: 'none' | 'lanczos' | 'realesrgan'
  /** Lanczos target resolution (output height follows the label). */
  lanczosTarget: '1080p' | '2k' | '4k' | '8k'
  /** Real-ESRGAN scale factor; the model follows from it. */
  esrganScale: 2 | 3 | 4
  /** 4x model: 'fast' = realesr-animevideov3-x4 (the same
   * light video model as 2x/3x); 'quality' = realesrgan-x4plus
   * (heavy photo model — sharper on real photos, several
   * times slower). */
  esrgan4xModel: 'fast' | 'quality'
  /** ESRGAN model choice: '' = Auto (model follows the scale,
   * using esrgan4xModel at 4x); a built-in model name (its
   * scale is fixed by the model); or 'custom' to type any
   * model name found in the models folder. */
  esrganModel: string
  /** Model name when esrganModel is 'custom'. */
  esrganCustomModel: string
  /** Sharpen pass applied while rebuilding the upscaled
   * video — counters the plastic smoothing of the light
   * video models. */
  esrganSharpen: 'off' | 'light' | 'medium' | 'strong'
  /** Real-ESRGAN tile size in px (0 = auto). Lower it (e.g. 256)
   * when a job dies with out-of-memory on large frames. */
  esrganTileSize: number
  /** Path to the realesrgan-ncnn-vulkan executable. */
  esrganPath: string
  /** Folder with the Real-ESRGAN model files (blank = "models" next to the executable). */
  esrganModelsPath: string
  /** Run RIFE frame interpolation inside the Real-ESRGAN pipeline. */
  rifeEnabled: boolean
  /** RIFE frame-rate multiplier (2 = double fps, 4 = quadruple). */
  rifeMultiplier: 2 | 4
  /** Path to the rife-ncnn-vulkan executable. */
  rifePath: string
  /** RIFE model folder (blank = "rife-v4.6" next to the executable). */
  rifeModelPath: string
}

export type RenderJobKind =
  | 'remove-silence'
  | 'add-music'
  | 'export'
  | 'adjust-volume'
  | 'get-last-frame'
  | 'merge'
  | 'upscale'
  | 'trim'
  | 'split'
  | 'crop'
  | 'speed'
  | 'transform'
  | 'timeline'
  | 'compose'
  | 'transcribe'
  | 'transcript-cuts'
  | 'burn-subtitles'
  | 'color-grade'
  | 'drop-frames'

export interface RenderJobParams {
  /** Transcribe job snapshot (whisper settings at enqueue time). */
  transcribe?: { pythonPath: string; model: string; language: string }
  threshold?: number
  musicPath?: string
  musicVolume?: number
  /** Original-track volume, 0-1 (converted from the settings percent). */
  volume?: number
  originalVolume?: number
  /** All input paths for a merge job, in merge order. */
  inputPaths?: string[]
  /** Drop-frames job snapshot (v0.4.5): 0-based frame
   * indexes confirmed as duplicates by the scan. */
  dropFrames?: { frameIndexes: number[] }
  /** Upscale job snapshot (settings are copied at enqueue time). */
  upscale?: {
    method: 'none' | 'lanczos' | 'realesrgan'
    targetHeight?: number
    scale?: number
    model?: string
    exePath?: string
    modelsPath?: string
    rife?: { exePath: string; modelPath: string; multiplier: number }
    tileSize?: number
    sharpen?: 'off' | 'light' | 'medium' | 'strong'
    outputSuffix: string
  }
  format?: 'mp4' | 'webm' | 'mov'
  trim?: { startSeconds: number; endSeconds: number }
  split?: {
    mode: 'at' | 'segments'
    atSeconds?: number
    segmentSeconds?: number
  }
  crop?: { x: number; y: number; width: number; height: number }
  speed?: { factor: number }
  transform?: 'rot90' | 'rot-90' | 'rot180' | 'flipH' | 'flipV'
  /** Timeline composition snapshot (see composeTimeline). */
  compose?: {
    clips: {
      path: string
      startSeconds: number
      endSeconds: number
      offsetSeconds: number
      dropFirstFrame?: boolean
      transition?: string
      /** Color filter (built-in LUT id) on this clip, or 'none'. */
      filter?: string
      /** Filter strength 0-100. */
      filterStrength?: number
    }[]
    audioClips: {
      path: string
      volume: number
      startAtSeconds: number
      startSeconds: number
      endSeconds: number
      lane?: string
    }[]
    audioLaneFades?: Record<
      string,
      { fadeInSeconds: number; fadeOutSeconds: number }
    >
    originalVolume: number
    ducking?: boolean
    /** Build Movie renders into a new folder with this name. */
    projectName?: string
    originalFadeInSeconds?: number
    originalFadeOutSeconds?: number
  }
  quality?: 'low' | 'medium' | 'high'
  /** Color Grade job snapshot (v0.4.0). */
  colorGrade?: {
    autoBalance: boolean
    /** Built-in LUT id, 'none', or 'custom'. */
    lut: string
    /** Custom .cube path (when lut === 'custom'). */
    customLutPath?: string
    /** LUT strength 0-100. */
    strength: number
  }
}

export interface RenderJob {
  id: string
  projectId?: string
  kind: RenderJobKind
  videoName: string
  inputPath: string
  params?: RenderJobParams
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled'
  progress: number
  /** Current pipeline stage label (e.g. "Extract Frames"), when the
   * running job reports stages. Shown in the Render Queue. */
  stage?: string
  /** When the job actually started / finished processing. */
  startedAt?: Date
  finishedAt?: Date
  outputPath?: string
  error?: string
  createdAt: Date
  updatedAt: Date
}

export interface VideoMetadata {
  format: string
  duration: number
  bitrate: number
  width: number
  height: number
  fps: number
  codec: string
  audioCodec?: string
}
