import { spawn, type ChildProcess } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { LogService } from './log.service'

/**
 * Read (TTS) backend: runs the VieNeu-TTS v3 Turbo sidecar
 * (tools/tts_vieneu.py) on CPU via ONNX Runtime. Text travels
 * through a temp file so long scripts never hit command-line
 * length limits; the sidecar prints PROGRESS / STAGE lines on
 * stdout, same protocol as the faster-whisper sidecar.
 */
export class TtsService {
  private static activeChild: ChildProcess | null = null

  /** Kill a running synthesis (job cancel). */
  static cancelActive(): boolean {
    if (TtsService.activeChild) {
      TtsService.activeChild.kill()
      TtsService.activeChild = null
      return true
    }
    return false
  }

  static async speak(
    text: string,
    voice: string,
    refAudioPath: string,
    outputPath: string,
    pythonPath: string,
    speed: number,
    scriptPath: string,
    onProgress?: (progress: number, stage?: string) => void
  ): Promise<string> {
    if (!pythonPath) {
      throw new Error(
        'VieNeu python is not set. Run tools/setup-vieneu.bat ' +
          'once, then set the python path in Settings.'
      )
    }
    if (!text.trim()) throw new Error('No text to read.')
    if (!fs.existsSync(scriptPath)) {
      throw new Error(`TTS script not found: ${scriptPath}`)
    }
    if (refAudioPath && !fs.existsSync(refAudioPath)) {
      throw new Error(`Voice sample not found: ${refAudioPath}`)
    }
    const textFile = path.join(
      os.tmpdir(),
      `videoai-tts-${Date.now()}.txt`
    )
    await fs.promises.writeFile(textFile, text, 'utf8')
    const outDir = path.dirname(outputPath)
    // mkdir on an existing root (C:\\) throws EPERM on Windows
    // even with recursive:true, so only create what is missing.
    if (!fs.existsSync(outDir)) {
      await fs.promises.mkdir(outDir, { recursive: true })
    }
    LogService.log(
      'tts',
      `start voice=${refAudioPath ? 'clone' : voice} chars=${text.length} -> ${outputPath}`
    )
    try {
      await new Promise<void>((resolve, reject) => {
        const args = [
          scriptPath,
          '--text-file', textFile,
          '--output', outputPath,
          '--voice', voice,
          '--speed', String(speed),
        ]
        if (refAudioPath) args.push('--ref-audio', refAudioPath)
        const child = spawn(pythonPath, args)
        TtsService.activeChild = child
        let stderr = ''
        let buffer = ''
        child.stdout.on('data', (chunk: Buffer) => {
          buffer += chunk.toString()
          const lines = buffer.split('\n')
          buffer = lines.pop() ?? ''
          for (const line of lines) {
            const trimmed = line.trim()
            if (trimmed.startsWith('PROGRESS ')) {
              const pct = parseFloat(trimmed.slice(9))
              if (Number.isFinite(pct)) onProgress?.(pct, 'Reading')
            } else if (trimmed.startsWith('STAGE ')) {
              onProgress?.(-1, trimmed.slice(6))
            }
          }
        })
        child.stderr.on('data', (chunk: Buffer) => {
          stderr = (stderr + chunk.toString()).slice(-800)
        })
        child.on('error', (err) => {
          TtsService.activeChild = null
          reject(
            new Error(
              `Could not start python at "${pythonPath}": ${err.message}. ` +
                'Run tools/setup-vieneu.bat and check the path in Settings.'
            )
          )
        })
        child.on('close', (code) => {
          TtsService.activeChild = null
          if (code === 0) {
            resolve()
          } else {
            const tail = stderr.trim().split('\n').pop() ?? ''
            reject(new Error(`TTS failed (exit ${code}). ${tail}`.trim()))
          }
        })
      })
    } finally {
      fs.promises.unlink(textFile).catch(() => {})
    }
    LogService.log('tts', `done -> ${outputPath}`)
    return outputPath
  }
}
