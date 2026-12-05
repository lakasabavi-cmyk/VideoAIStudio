import { FC, useEffect, useRef } from 'react'
import {
  keptVideo,
  keptAudio,
  audioStartAbs,
  type TimelineVideoClip,
  type TimelineAudioClip,
  type LaneOffsets,
  type LaneVolumes,
  type LaneFades,
  type ClipFilter,
} from '@/stores/timelineStore'
import { toFileUrl } from '@/lib/files'

/** CSS preview of a timeline color filter (v0.4.1). A live
 * approximation of the LUT for preview only — the Build
 * Movie render uses the real .cube file. Values lerp
 * toward neutral by strength, so 0% = no visible change. */
export function previewCssFilter(
  filter: ClipFilter | undefined,
  strength: number
): string {
  if (!filter || filter === 'none') return 'none'
  const s = Math.max(0, Math.min(100, strength)) / 100
  const lerp = (from: number, to: number) => from + (to - from) * s
  switch (filter) {
    case 'warm-cinematic':
      return `sepia(${lerp(0, 0.28).toFixed(2)}) saturate(${lerp(1, 1.18).toFixed(2)}) hue-rotate(${lerp(0, -10).toFixed(0)}deg) contrast(${lerp(1, 1.03).toFixed(2)})`
    case 'colorful':
      return `saturate(${lerp(1, 1.4).toFixed(2)}) contrast(${lerp(1, 1.1).toFixed(2)})`
    case 'clean-natural':
      return `saturate(${lerp(1, 1.08).toFixed(2)}) contrast(${lerp(1, 1.03).toFixed(2)}) brightness(${lerp(1, 1.02).toFixed(2)})`
    case 'film-fade':
      return `sepia(${lerp(0, 0.18).toFixed(2)}) contrast(${lerp(1, 0.9).toFixed(2)}) brightness(${lerp(1, 1.06).toFixed(2)}) saturate(${lerp(1, 0.9).toFixed(2)})`
    case 'monochrome':
      return `grayscale(${lerp(0, 1).toFixed(2)})`
    default:
      return 'none'
  }
}

const TRANSITION_SECONDS = 0.5

interface Segment {
  kind: 'clip' | 'gap'
  clip?: TimelineVideoClip
  /** Editor-timeline start of this segment. */
  editorStart: number
  /** Compose-timeline start (transitions overlap by 0.5s). */
  composeStart: number
  length: number
  transition?: string
}

/** Build the compose segment list exactly like the Build
 * Movie render does: clips sorted by offset, gaps as black
 * segments, a clip carrying a transition overlapping the
 * running result by 0.5s when both sides are long enough. */
function buildSegments(clips: TimelineVideoClip[]): {
  segments: Segment[]
  totalCompose: number
} {
  const sorted = [...clips].sort((a, b) => a.offset - b.offset)
  const raw: Segment[] = []
  let cursor = 0
  for (const clip of sorted) {
    const kept = Math.max(0.05, keptVideo(clip))
    if (clip.offset > cursor + 0.001) {
      raw.push({
        kind: 'gap',
        editorStart: cursor,
        composeStart: 0,
        length: clip.offset - cursor,
      })
    }
    raw.push({
      kind: 'clip',
      clip,
      editorStart: clip.offset,
      composeStart: 0,
      length: kept,
      transition: clip.transition,
    })
    cursor = Math.max(cursor, clip.offset + kept)
  }
  let joined = 0
  raw.forEach((seg, i) => {
    const prev = raw[i - 1]
    const canTransition =
      i > 0 &&
      seg.kind === 'clip' &&
      seg.transition !== undefined &&
      seg.transition !== 'none' &&
      joined > TRANSITION_SECONDS + 0.05 &&
      seg.length > TRANSITION_SECONDS + 0.05 &&
      prev !== undefined
    seg.composeStart = canTransition ? joined - TRANSITION_SECONDS : joined
    joined = seg.composeStart + seg.length
  })
  return { segments: raw, totalCompose: joined }
}

function editorToCompose(segments: Segment[], editorT: number): number {
  for (const seg of segments) {
    if (editorT >= seg.editorStart && editorT < seg.editorStart + seg.length) {
      return seg.composeStart + (editorT - seg.editorStart)
    }
  }
  const last = segments[segments.length - 1]
  return last ? last.composeStart + last.length : 0
}

function composeToEditor(segments: Segment[], composeT: number): number {
  // During a transition overlap both segments contain t;
  // the incoming segment wins so the playhead moves forward.
  let best: Segment | undefined
  for (const seg of segments) {
    if (composeT >= seg.composeStart && composeT < seg.composeStart + seg.length) {
      best = seg
    }
  }
  if (!best) {
    const last = segments[segments.length - 1]
    return last ? last.editorStart + last.length : 0
  }
  return best.editorStart + (composeT - best.composeStart)
}

export interface TimelinePreviewProps {
  videoClips: TimelineVideoClip[]
  audioClips: TimelineAudioClip[]
  laneOffsets: LaneOffsets
  laneVolumes: LaneVolumes
  laneFades: LaneFades
  originalVolume: number
  videoFadeIn: number
  videoFadeOut: number
  ducking: boolean
  /** Editor-timeline time to start from. */
  startEditorTime: number
  onPlayheadChange: (editorTime: number) => void
  onEnded: () => void
}

/**
 * Live timeline preview (v0.4.6): plays the timeline the
 * way Build Movie will render it — clips in sequence with
 * their 0.5s transitions (fade / dissolve / zoom / slide),
 * the clips' own audio at the track volume with its
 * fades, and the Voice / Music / SFX lanes mixed at their
 * clip x lane volumes with lane fades and ducking.
 * Dissolve is approximated by a crossfade and ducking by
 * a gain dip while the Voice lane is active; everything
 * else mirrors the compose graph's timing and gains.
 */
export const TimelinePreview: FC<TimelinePreviewProps> = (props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const videoElsRef = useRef(new Map<string, HTMLVideoElement>())
  const audioElsRef = useRef(new Map<string, HTMLAudioElement>())
  const propsRef = useRef(props)
  propsRef.current = props
  const duckRef = useRef(1)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const p = propsRef.current
    const { segments, totalCompose } = buildSegments(p.videoClips)
    if (segments.length === 0 || totalCompose <= 0) {
      p.onEnded()
      return
    }
    const W = canvas.width
    const H = canvas.height

    // Media elements, created once per clip for this session.
    const videoEls = new Map<string, HTMLVideoElement>()
    for (const seg of segments) {
      if (seg.kind !== 'clip' || !seg.clip) continue
      const el = document.createElement('video')
      el.src = toFileUrl(seg.clip.path)
      el.preload = 'auto'
      el.playsInline = true
      videoEls.set(seg.clip.id, el)
    }
    videoElsRef.current = videoEls
    const audioEls = new Map<string, HTMLAudioElement>()
    for (const clip of p.audioClips) {
      const el = document.createElement('audio')
      el.src = toFileUrl(clip.path)
      el.preload = 'auto'
      audioEls.set(clip.id, el)
    }
    audioElsRef.current = audioEls

    // Lane spans for fades (same span rule as compose).
    const laneSpans = new Map<string, { start: number; end: number }>()
    for (const clip of p.audioClips) {
      const start = audioStartAbs(clip, p.audioClips, p.laneOffsets)
      const end = start + keptAudio(clip)
      const span = laneSpans.get(clip.kind)
      if (span) {
        span.start = Math.min(span.start, start)
        span.end = Math.max(span.end, end)
      } else {
        laneSpans.set(clip.kind, { start, end })
      }
    }

    const startCompose = editorToCompose(segments, p.startEditorTime)
    const startStamp = performance.now()
    let raf = 0
    let stopped = false

    const drawCover = (
      el: HTMLVideoElement,
      alpha: number,
      scale: number,
      dx: number
    ) => {
      if (el.readyState < 2 || el.videoWidth === 0) return
      const s = Math.max(W / el.videoWidth, H / el.videoHeight) * scale
      const w = el.videoWidth * s
      const h = el.videoHeight * s
      ctx.globalAlpha = Math.max(0, Math.min(1, alpha))
      ctx.drawImage(el, (W - w) / 2 + dx, (H - h) / 2, w, h)
      ctx.globalAlpha = 1
    }

    const syncMedia = (
      el: HTMLMediaElement,
      active: boolean,
      local: number
    ) => {
      if (!active) {
        if (!el.paused) el.pause()
        return
      }
      if (el.paused) {
        el.currentTime = local
        void el.play().catch(() => undefined)
      } else if (Math.abs(el.currentTime - local) > 0.3) {
        el.currentTime = local
      }
    }

    const tick = () => {
      if (stopped) return
      const t = startCompose + (performance.now() - startStamp) / 1000
      if (t >= totalCompose) {
        for (const el of videoEls.values()) el.pause()
        for (const el of audioEls.values()) el.pause()
        propsRef.current.onPlayheadChange(composeToEditor(segments, totalCompose))
        propsRef.current.onEnded()
        return
      }
      propsRef.current.onPlayheadChange(composeToEditor(segments, t))

      // Active segments (two during a transition overlap).
      const active = segments.filter(
        (s) => t >= s.composeStart && t < s.composeStart + s.length
      )
      const incoming = active.length > 1 ? active[active.length - 1] : undefined
      const outgoing = active.length > 1 ? active[0] : undefined
      const transP = incoming
        ? Math.max(0, Math.min(1, (t - incoming.composeStart) / TRANSITION_SECONDS))
        : 0

      // Video elements + clip audio gains.
      const vIn = Math.min(p.videoFadeIn, totalCompose / 2)
      const vOut = Math.min(p.videoFadeOut, totalCompose / 2)
      let videoFadeGain = 1
      if (vIn > 0.01 && t < vIn) videoFadeGain = t / vIn
      if (vOut > 0.01 && t > totalCompose - vOut) {
        videoFadeGain = Math.min(videoFadeGain, (totalCompose - t) / vOut)
      }
      for (const seg of segments) {
        if (seg.kind !== 'clip' || !seg.clip) continue
        const el = videoEls.get(seg.clip.id)
        if (!el) continue
        const isActive = active.includes(seg)
        const dropAdj = seg.clip.dropFirstFrame ? 1 / (seg.clip.fps || 24) : 0
        const local = seg.clip.trimStart + dropAdj + (t - seg.composeStart)
        syncMedia(el, isActive, Math.max(0, local))
        let gain = (p.originalVolume / 100) * videoFadeGain
        if (incoming && seg === outgoing) gain *= 1 - transP
        if (incoming && seg === incoming) gain *= transP
        el.volume = Math.max(0, Math.min(1, gain))
      }

      // Draw.
      ctx.filter = 'none'
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
      const drawSeg = (seg: Segment, alpha: number, scale: number, dx: number) => {
        if (seg.kind !== 'clip' || !seg.clip) return
        const el = videoEls.get(seg.clip.id)
        if (!el) return
        ctx.filter = previewCssFilter(seg.clip.filter, seg.clip.filterStrength ?? 70)
        drawCover(el, alpha, scale, dx)
        ctx.filter = 'none'
      }
      if (incoming && outgoing) {
        drawSeg(outgoing, 1, 1, 0)
        switch (incoming.transition) {
          case 'zoom':
            drawSeg(incoming, transP, 1.35 - 0.35 * transP, 0)
            break
          case 'slide':
            drawSeg(incoming, 1, 1, (1 - transP) * W)
            break
          default:
            drawSeg(incoming, transP, 1, 0)
        }
      } else if (active[0]) {
        drawSeg(active[0], 1, 1, 0)
      }

      // Audio lanes.
      const voiceActive = p.audioClips.some((c) => {
        if (c.kind !== 'voice') return false
        const s = audioStartAbs(c, p.audioClips, p.laneOffsets)
        return t >= s && t < s + keptAudio(c)
      })
      const duckTarget = p.ducking && voiceActive ? 0.25 : 1
      duckRef.current +=
        (duckTarget - duckRef.current) * (duckTarget < duckRef.current ? 0.25 : 0.05)
      for (const clip of p.audioClips) {
        const el = audioEls.get(clip.id)
        if (!el) continue
        const start = audioStartAbs(clip, p.audioClips, p.laneOffsets)
        const kept = keptAudio(clip)
        const isActive = t >= start && t < start + kept
        syncMedia(el, isActive, clip.trimStart + (t - start))
        let gain =
          (clip.volume / 100) * ((p.laneVolumes[clip.kind] ?? 100) / 100)
        const span = laneSpans.get(clip.kind)
        const fades = p.laneFades[clip.kind]
        if (span && fades) {
          const spanLen = Math.max(0, span.end - span.start)
          const fi = Math.min(fades.fadeIn, spanLen / 2)
          const fo = Math.min(fades.fadeOut, spanLen / 2)
          if (fi > 0.01 && t < span.start + fi) gain *= (t - span.start) / fi
          if (fo > 0.01 && t > span.end - fo) gain *= (span.end - t) / fo
        }
        if (clip.kind === 'music') gain *= duckRef.current
        el.volume = Math.max(0, Math.min(1, gain))
      }

      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      stopped = true
      cancelAnimationFrame(raf)
      for (const el of videoEls.values()) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
      for (const el of audioEls.values()) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
    }
    // Transport is captured once per mount (play session).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <canvas
      ref={canvasRef}
      width={1280}
      height={720}
      className="w-full h-[190px] object-contain bg-black"
    />
  )
}
