import type {
  RemoveSilenceRequest,
  AdjustVolumeRequest,
  GetLastFrameRequest,
  MergeVideosRequest,
  ScanDuplicatesRequest,
  ScanDuplicatesResult,
  DropFramesRequest,
  UpscaleRequest,
  RenderProgressUpdate,
  SystemStats,
  AddMusicRequest,
  ExportRequest,
  TrimRequest,
  SplitRequest,
  CropRequest,
  SpeedRequest,
  TransformRequest,
  TimelineThumbsRequest,
  ComposeRequest,
  ThumbnailsRequest,
  WaveformRequest,
  FrameExtractRequest,
  FrameCompareRequest,
  FrameCompareResult,
  ProcessResult,
  TranscribeRequest,
  TranscriptLoadResult,
  TranscriptData,
  SubtitleExportRequest,
  TranscriptCutsRequest,
  BurnSubtitlesRequest,
  ColorGradeRequest,
  TtsRequest,
  FaceRestoreRequest,
} from './ipc'

export interface ElectronAPI {
  selectVideo: () => Promise<{
    success: boolean
    data?: {
      filePath: string
      fileSize: number
      fileName: string
    }
    error?: string
  }>
  
  importVideo: (filePath: string) => Promise<{
    success: boolean
    data?: any
    error?: string
  }>
  
  getVideoMetadata: (videoPath: string) => Promise<{
    success: boolean
    data?: {
      format: string
      duration: number
      bitrate: number
      size?: number
      width: number
      height: number
      fps: number
      codec: string
      audioCodec?: string
    }
    error?: string
  }>
  
  removeSilence: (request: RemoveSilenceRequest) => Promise<ProcessResult>
  adjustVolume: (request: AdjustVolumeRequest) => Promise<ProcessResult>
  getLastFrame: (request: GetLastFrameRequest) => Promise<ProcessResult>
  mergeVideos: (request: MergeVideosRequest) => Promise<ProcessResult>
  /** Duplicate-frame scan (v0.4.5): freezedetect over the video. */
  scanDuplicates: (
    request: ScanDuplicatesRequest
  ) => Promise<ScanDuplicatesResult>
  dropFrames: (request: DropFramesRequest) => Promise<ProcessResult>
  upscaleVideo: (request: UpscaleRequest) => Promise<ProcessResult>
  trimVideo: (request: TrimRequest) => Promise<ProcessResult>
  splitVideo: (request: SplitRequest) => Promise<ProcessResult>
  cropVideo: (request: CropRequest) => Promise<ProcessResult>
  changeSpeed: (request: SpeedRequest) => Promise<ProcessResult>
  transformVideo: (request: TransformRequest) => Promise<ProcessResult>
  timelineThumbnails: (request: TimelineThumbsRequest) => Promise<ProcessResult>
  composeTimeline: (request: ComposeRequest) => Promise<ProcessResult>
  extractThumbnails: (request: ThumbnailsRequest) => Promise<{
    success: boolean
    data?: string[]
    error?: string
  }>
  extractWaveformPeaks: (request: WaveformRequest) => Promise<{
    success: boolean
    data?: number[]
    error?: string
  }>
  extractFrameAt: (request: FrameExtractRequest) => Promise<{
    success: boolean
    data?: string
    error?: string
  }>
  /** Frame compare (v0.4.3): same-timestamp frame from two videos. */
  getFrameCompare: (request: FrameCompareRequest) => Promise<{
    success: boolean
    data?: FrameCompareResult
    error?: string
  }>
  openFolder: (filePath: string) => Promise<{
    success: boolean
    error?: string
  }>
  deleteFile: (filePath: string) => Promise<{
    success: boolean
    error?: string
  }>
  selectFiles: (kind: 'video' | 'audio') => Promise<{
    success: boolean
    data?: { filePath: string; fileName: string; fileSize: number }[]
    error?: string
  }>
  getMediaDuration: (filePath: string) => Promise<{
    success: boolean
    data?: { duration: number }
    error?: string
  }>
  getLogTail: () => Promise<{ path: string; text: string }>
  transcribeVideo: (request: TranscribeRequest) => Promise<ProcessResult>
  loadTranscript: (request: { videoPath: string }) => Promise<TranscriptLoadResult>
  saveTranscript: (request: {
    videoPath: string
    data: TranscriptData
  }) => Promise<{ success: boolean; error?: string }>
  exportSubtitles: (
    request: SubtitleExportRequest
  ) => Promise<{ success: boolean; data?: string; error?: string }>
  applyTranscriptCuts: (
    request: TranscriptCutsRequest
  ) => Promise<ProcessResult>
  burnSubtitles: (request: BurnSubtitlesRequest) => Promise<ProcessResult>
  colorGrade: (request: ColorGradeRequest) => Promise<ProcessResult>
  ttsSpeak: (request: TtsRequest) => Promise<ProcessResult>
  faceRestore: (request: FaceRestoreRequest) => Promise<ProcessResult>
  /** Pick a .cube LUT file (custom LUT for Color Grade). */
  selectLutFile: () => Promise<{
    success: boolean
    data?: { filePath: string; fileName: string }
    error?: string
  }>
  openLogFile: () => Promise<{ success: boolean }>
  getSystemStats: () => Promise<SystemStats>
  /** Kill the processes of the currently running job. */
  cancelActiveProcessing: () => Promise<number>
  addMusic: (request: AddMusicRequest) => Promise<ProcessResult>
  exportVideo: (request: ExportRequest) => Promise<ProcessResult>
  
  onRenderProgress: (callback: (update: RenderProgressUpdate) => void) => void
  onRenderComplete: (callback: () => void) => void
  onRenderError: (callback: (error: string) => void) => void
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
