import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import fs from 'fs'
import path from 'path'
import { shell } from 'electron'
import {
  FFmpegService,
  SystemService,
  LogService,
  TranscriptService,
  TtsService,
  uniqueOutputPath,
} from '../services'
import type {
  VideoImportRequest,
  RemoveSilenceRequest,
  AdjustVolumeRequest,
  GetLastFrameRequest,
  MergeVideosRequest,
  ScanDuplicatesRequest,
  ScanDuplicatesResult,
  DropFramesRequest,
  UpscaleRequest,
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
  TranscribeRequest,
  TranscriptData,
  SubtitleExportRequest,
  TranscriptCutsRequest,
  BurnSubtitlesRequest,
  FrameExtractRequest,
  FrameCompareRequest,
  ColorGradeRequest,
  TtsRequest,
  FaceRestoreRequest,
  ProcessResult,
} from '@/types/ipc'

/**
 * Forward ffmpeg progress to the window that started the job.
 * The renderer listens on 'render:progress' (see preload); jobs run
 * one at a time in the renderer queue, so a single progress stream
 * is unambiguous.
 */
function progressFor(event: IpcMainInvokeEvent) {
  return (progress: number, stage?: string) => {
    if (!event.sender.isDestroyed()) {
      event.sender.send('render:progress', { progress, stage })
    }
  }
}

function fail(event: IpcMainInvokeEvent, error: unknown): ProcessResult {
  const message = (error as Error).message
  LogService.log('job', `FAILED: ${message}`)
  if (!event.sender.isDestroyed()) {
    event.sender.send('render:error', message)
  }
  return { success: false, error: message }
}

function done(event: IpcMainInvokeEvent, outputPath: string): ProcessResult {
  LogService.log('job', `done -> ${outputPath}`)
  if (!event.sender.isDestroyed()) {
    event.sender.send('render:complete')
  }
  return { success: true, outputPath }
}

export function setupFFmpegWorkers() {
  // One implementation behind both channels: 'video:import' (called by
  // preload.importVideo with { filePath }) and 'video:metadata' (called
  // by preload.getMetadata with { videoPath }) used to duplicate the
  // same getVideoMetadata call. Both channels stay — preload and the
  // renderer already use both — but they now share this helper.
  async function loadVideoMetadata(videoPath: string) {
    try {
      const metadata = await FFmpegService.getVideoMetadata(videoPath)
      return {
        success: true,
        data: metadata,
      }
    } catch (error) {
      return {
        success: false,
        error: (error as Error).message,
      }
    }
  }

  // Import and get metadata
  ipcMain.handle('video:import', async (_, request: VideoImportRequest) => {
    return loadVideoMetadata(request.filePath)
  })

  ipcMain.handle('video:metadata', async (_, { videoPath }: { videoPath: string }) => {
    return loadVideoMetadata(videoPath)
  })

  // Remove silence
  ipcMain.handle(
    'ffmpeg:removeSilence',
    async (event, request: RemoveSilenceRequest): Promise<ProcessResult> => {
      try {
        // "clip.mp4" -> "clip.nosil.mp4" next to the source file,
        // unless the caller chose the output path itself.
        const parsed = path.parse(request.videoPath)
        const outputPath =
          request.outputPath ??
          path.join(parsed.dir, `${parsed.name}.nosil.mp4`)
        await FFmpegService.removeSilence(
          request.videoPath,
          outputPath,
          request.threshold,
          progressFor(event)
        )
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Adjust the original track's volume (0 = mute)
  ipcMain.handle(
    'ffmpeg:adjustVolume',
    async (event, request: AdjustVolumeRequest): Promise<ProcessResult> => {
      try {
        const parsed = path.parse(request.videoPath)
        const outputPath =
          request.outputPath ??
          path.join(parsed.dir, `${parsed.name}.vol.mp4`)
        await FFmpegService.adjustVolume(
          request.videoPath,
          outputPath,
          request.volume,
          progressFor(event)
        )
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Get last frame (saved into a "first frame" folder)
  ipcMain.handle(
    'ffmpeg:getLastFrame',
    async (event, request: GetLastFrameRequest): Promise<ProcessResult> => {
      try {
        const parsed = path.parse(request.videoPath)
        const outputPath =
          request.outputPath ??
          path.join(
            parsed.dir,
            'first frame',
            `${parsed.name}_lastframe.png`
          )
        await FFmpegService.extractLastFrame(
          request.videoPath,
          outputPath,
          progressFor(event)
        )
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Merge videos (first frame of each following clip is dropped)
  ipcMain.handle(
    'ffmpeg:merge',
    async (event, request: MergeVideosRequest): Promise<ProcessResult> => {
      try {
        await FFmpegService.mergeVideos(
          request.videoPaths,
          request.outputPath,
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Duplicate-frame scan (freezedetect; interactive, no job)
  ipcMain.handle(
    'ffmpeg:scanDuplicates',
    async (
      _event,
      request: ScanDuplicatesRequest
    ): Promise<ScanDuplicatesResult> => {
      try {
        const result = await FFmpegService.scanDuplicateFrames(
          request.videoPath
        )
        return { success: true, ...result }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : String(error),
        }
      }
    }
  )

  // Drop specific frames (duplicate-frame cut)
  ipcMain.handle(
    'ffmpeg:dropFrames',
    async (event, request: DropFramesRequest): Promise<ProcessResult> => {
      try {
        await FFmpegService.dropFrames(
          request.videoPath,
          request.outputPath,
          request.frameIndexes,
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Trim to [startSeconds, endSeconds]
  ipcMain.handle('ffmpeg:trim', async (event, request: TrimRequest) => {
    try {
      await FFmpegService.trimVideo(
        request.videoPath,
        request.outputPath,
        request.startSeconds,
        request.endSeconds,
        progressFor(event)
      )
      return done(event, request.outputPath)
    } catch (error) {
      return fail(event, error)
    }
  })

  // Split into a parts folder; the first part is the reported output
  ipcMain.handle('ffmpeg:split', async (event, request: SplitRequest) => {
    try {
      const parts = await FFmpegService.splitVideo(
        request.videoPath,
        request.partsDir,
        {
          mode: request.mode,
          atSeconds: request.atSeconds,
          segmentSeconds: request.segmentSeconds,
        },
        progressFor(event)
      )
      if (parts.length === 0) throw new Error('Split produced no files')
      return done(event, parts[0])
    } catch (error) {
      return fail(event, error)
    }
  })

  // Crop to a rectangle
  ipcMain.handle('ffmpeg:crop', async (event, request: CropRequest) => {
    try {
      await FFmpegService.cropVideo(
        request.videoPath,
        request.outputPath,
        { x: request.x, y: request.y, width: request.width, height: request.height },
        progressFor(event)
      )
      return done(event, request.outputPath)
    } catch (error) {
      return fail(event, error)
    }
  })

  // Change playback speed (video + audio)
  ipcMain.handle('ffmpeg:speed', async (event, request: SpeedRequest) => {
    try {
      await FFmpegService.changeSpeed(
        request.videoPath,
        request.outputPath,
        request.factor,
        progressFor(event)
      )
      return done(event, request.outputPath)
    } catch (error) {
      return fail(event, error)
    }
  })

  // Rotate / flip
  ipcMain.handle('ffmpeg:transform', async (event, request: TransformRequest) => {
    try {
      await FFmpegService.transformVideo(
        request.videoPath,
        request.outputPath,
        request.transform,
        progressFor(event)
      )
      return done(event, request.outputPath)
    } catch (error) {
      return fail(event, error)
    }
  })

  // Timeline thumbnail contact sheet (PNG)
  ipcMain.handle('ffmpeg:timelineThumbs', async (event, request: TimelineThumbsRequest) => {
    try {
      await FFmpegService.timelineThumbnails(
        request.videoPath,
        request.outputPath,
        request.columns ?? 5,
        request.rows ?? 2,
        progressFor(event)
      )
      return done(event, request.outputPath)
    } catch (error) {
      return fail(event, error)
    }
  })

  // Compose a timeline (trimmed clips + added-audio track)
  ipcMain.handle(
    'ffmpeg:compose',
    async (event, request: ComposeRequest): Promise<ProcessResult> => {
      try {
        // Resolve each clip's color filter to an absolute .cube
        // path (v0.4.1). Built-ins ship in tools/luts/ (asarUnpack),
        // same resolution as the Color Grade job.
        const clips = request.clips.map((clip) => {
          const filter = (clip.filter ?? 'none').trim()
          if (!filter || filter === 'none') return clip
          const lutPath = path.join(
            app.getAppPath(),
            'tools',
            'luts',
            `${filter}.cube`
          )
          if (!fs.existsSync(lutPath)) {
            throw new Error(`Built-in LUT not found: ${lutPath}`)
          }
          return { ...clip, lutPath }
        })
        await FFmpegService.composeTimeline(
          { ...request, clips },
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Filmstrip thumbnails for the timeline editor (cached)
  ipcMain.handle(
    'media:thumbnails',
    async (_, request: ThumbnailsRequest) => {
      try {
        const paths = await FFmpegService.extractThumbnails(
          request.videoPath,
          request.startSeconds,
          request.endSeconds,
          request.count
        )
        return { success: true, data: paths }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  // Waveform peaks for the audio lanes (cached)
  ipcMain.handle(
    'media:waveform',
    async (_, request: WaveformRequest) => {
      try {
        const peaks = await FFmpegService.extractWaveformPeaks(
          request.path,
          request.startSeconds,
          request.endSeconds,
          request.buckets
        )
        return { success: true, data: peaks }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  // Extract the first / last frame of a timeline clip
  ipcMain.handle(
    'media:extractFrame',
    async (_, request: FrameExtractRequest) => {
      try {
        const saved = await FFmpegService.extractFrameAt(
          request.path,
          request.timeSeconds,
          request.which,
          request.rangeStartSeconds
        )
        return { success: true, data: saved }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  // Frame compare: same-timestamp frame from two videos
  ipcMain.handle(
    'ffmpeg:frameCompare',
    async (_, request: FrameCompareRequest) => {
      try {
        const result = await FFmpegService.getFrameCompare(
          request.firstPath,
          request.secondPath
        )
        return { success: true, data: result }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  // Duration probe that also works for audio-only files
  ipcMain.handle('media:duration', async (_, { filePath }: { filePath: string }) => {
    try {
      const duration = await FFmpegService.getMediaDuration(filePath)
      return { success: true, data: { duration } }
    } catch (error) {
      return { success: false, error: (error as Error).message }
    }
  })

  // App log: tail for the in-app viewer, and open the file itself
  ipcMain.handle('log:getTail', async () => ({
    path: LogService.getFilePath(),
    text: LogService.readTail(300),
  }))

  ipcMain.handle('log:openFile', async () => {
    await shell.openPath(LogService.getFilePath())
    return { success: true }
  })

  // Cancel the currently running job's processes
  ipcMain.handle('ffmpeg:cancelActive', async () => {
    TranscriptService.cancelActive()
    TtsService.cancelActive()
    return FFmpegService.cancelActive()
  })

  // ---- Transcript Editor (faster-whisper) ----

  ipcMain.handle(
    'transcript:transcribe',
    async (event, request: TranscribeRequest): Promise<ProcessResult> => {
      try {
        const scriptPath = path.join(
          app.getAppPath(),
          'tools',
          'transcribe.py'
        )
        const outputPath = await TranscriptService.transcribe(
          request.videoPath,
          request.pythonPath,
          scriptPath,
          request.model,
          request.language,
          progressFor(event)
        )
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  ipcMain.handle(
    'transcript:load',
    async (_, request: { videoPath: string }) => {
      try {
        const data = await TranscriptService.load(request.videoPath)
        return { success: true, data }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  ipcMain.handle(
    'transcript:save',
    async (
      _,
      request: { videoPath: string; data: TranscriptData }
    ) => {
      try {
        await TranscriptService.save(request.videoPath, request.data)
        return { success: true }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  ipcMain.handle(
    'transcript:exportSubtitles',
    async (_, request: SubtitleExportRequest) => {
      try {
        // Persist the edits first so the sidecar and the exported
        // subtitles can never disagree.
        await TranscriptService.save(request.videoPath, request.data)
        const outputPath = await TranscriptService.exportSubtitles(
          request.videoPath,
          request.data,
          request.format
        )
        return { success: true, data: outputPath }
      } catch (error) {
        return { success: false, error: (error as Error).message }
      }
    }
  )

  ipcMain.handle(
    'transcript:applyCuts',
    async (event, request: TranscriptCutsRequest): Promise<ProcessResult> => {
      try {
        await TranscriptService.applyCuts(
          request.videoPath,
          request.outputPath,
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  ipcMain.handle(
    'transcript:burnSubtitles',
    async (
      event,
      request: BurnSubtitlesRequest
    ): Promise<ProcessResult> => {
      try {
        await TranscriptService.burnSubtitles(
          request.videoPath,
          request.outputPath,
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // ---- Read (TTS): VieNeu-TTS v3 Turbo sidecar ----
  ipcMain.handle(
    'tts:speak',
    async (event, request: TtsRequest): Promise<ProcessResult> => {
      try {
        const scriptPath = path.join(
          app.getAppPath(),
          'tools',
          'tts_vieneu.py'
        )
        // Never overwrite an earlier narration with the same name.
        const outputPath = uniqueOutputPath(request.outputPath)
        await TtsService.speak(
          request.text,
          request.voice,
          request.refAudioPath,
          outputPath,
          request.pythonPath,
          request.speed ?? 1,
          scriptPath,
          progressFor(event)
        )
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // ---- Face restore: RIFE x2 + ESRGAN x4plus -s 4 halved to 2x + CodeFormer ----
  ipcMain.handle(
    'face:restore',
    async (event, request: FaceRestoreRequest): Promise<ProcessResult> => {
      try {
        const scriptPath = path.join(
          app.getAppPath(),
          'tools',
          'face_restore.py'
        )
        const modelsDir = path.join(app.getAppPath(), 'tools', 'models')
        // Default output sits next to the source; never overwrite
        // an earlier run with the same derived name.
        const parsed = path.parse(request.videoPath)
        const outputPath = uniqueOutputPath(
          request.outputPath?.trim() ||
            path.join(parsed.dir, `${parsed.name}_face48.mp4`)
        )
        const result = await FFmpegService.faceRestorePipeline(
          { ...request, outputPath },
          scriptPath,
          modelsDir,
          progressFor(event)
        )
        return done(event, result)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // System monitor (CPU / RAM / GPU / temperatures)
  ipcMain.handle('system:stats', async () => SystemService.getStats())

  // Upscale (Lanczos quick, or Real-ESRGAN ncnn-vulkan pipeline)
  ipcMain.handle(
    'ffmpeg:upscale',
    async (event, request: UpscaleRequest): Promise<ProcessResult> => {
      try {
        // Never overwrite a previous render with the same derived
        // name: a re-run with identical settings used to destroy
        // the earlier output (25/11/2026: Tile 400 overwrote the
        // good Tile 256 file). The resolved path is what the
        // service writes and what the queue reports.
        const outputPath = uniqueOutputPath(request.outputPath)
        if (outputPath !== request.outputPath) {
          LogService.log(
            'upscale',
            `output exists, writing to ${path.basename(outputPath)} instead`
          )
        }
        if (request.method === 'realesrgan') {
          await FFmpegService.upscaleRealEsrgan(
            { ...request, outputPath },
            progressFor(event)
          )
        } else if (request.method === 'none') {
          await FFmpegService.upscaleFramePipeline(
            { ...request, outputPath },
            progressFor(event)
          )
        } else {
          await FFmpegService.upscaleLanczos(
            { ...request, outputPath },
            progressFor(event)
          )
        }
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Color Grade (v0.4.0): auto brightness balance + LUT
  ipcMain.handle(
    'ffmpeg:colorGrade',
    async (event, request: ColorGradeRequest): Promise<ProcessResult> => {
      try {
        const outputPath = uniqueOutputPath(
          request.outputPath ??
            path.join(
              path.parse(request.videoPath).dir,
              `${path.parse(request.videoPath).name}.graded.mp4`
            )
        )
        // Resolve the LUT to an absolute .cube path. Built-ins
        // ship in tools/luts/ (asarUnpack, like transcribe.py).
        let lutPath: string | undefined
        if (request.lut === 'custom') {
          lutPath = request.customLutPath?.trim() || undefined
          if (!lutPath) {
            throw new Error('Pick a custom .cube file first.')
          }
        } else if (request.lut && request.lut !== 'none') {
          lutPath = path.join(
            app.getAppPath(),
            'tools',
            'luts',
            `${request.lut}.cube`
          )
          if (!fs.existsSync(lutPath)) {
            throw new Error(`Built-in LUT not found: ${lutPath}`)
          }
        }
        const result = await FFmpegService.colorGrade(
          {
            videoPath: request.videoPath,
            outputPath,
            autoBalance: request.autoBalance,
            lutPath,
            strength: request.strength,
          },
          progressFor(event)
        )
        LogService.log(
          'colorgrade',
          `job done: balance=${result.balanced ? 'applied' : 'skipped'} ` +
            `black=${result.blackPoint} white=${result.whitePoint}`
        )
        return done(event, outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Add music
  ipcMain.handle(
    'ffmpeg:addMusic',
    async (event, request: AddMusicRequest): Promise<ProcessResult> => {
      try {
        await FFmpegService.addBackgroundMusic(
          request.videoPath,
          request.musicPath,
          request.outputPath,
          request.musicVolume,
          request.originalVolume ?? 1,
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )

  // Export
  ipcMain.handle(
    'ffmpeg:export',
    async (event, request: ExportRequest): Promise<ProcessResult> => {
      try {
        await FFmpegService.exportVideo(
          request.videoPath,
          request.outputPath,
          request.quality,
          progressFor(event)
        )
        return done(event, request.outputPath)
      } catch (error) {
        return fail(event, error)
      }
    }
  )
}
