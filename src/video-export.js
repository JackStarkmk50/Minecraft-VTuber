// Recorded video upload -> deterministic frame-by-frame tracking -> GPU WebCodecs 720p / 1080p export.
// Two-pass design:
//   Pass 1 (offline): seek the uploaded video frame-by-frame (t = i / fps), run MediaPipe
//     with strictly monotonic timestamps, and record a timeline of smoothed poses.
//   Pass 2 (faster-than-real-time GPU): render each pose at exact 1280×720 or 1920×1080,
//     encode via WebCodecs VideoEncoder (hardware-preferred, 1-second keyframes) + AudioEncoder,
//     and mux with mp4-muxer / webm-muxer for instant seeking in VLC & all players.
//     Falls back to MediaRecorder if WebCodecs is unavailable.
import * as THREE from 'three';
import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4Target } from 'mp4-muxer';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmTarget } from 'webm-muxer';
import { PoseFilter } from './tracking.js';
import { ArmFilter } from './arms.js';
import { FaceMouthGate } from './audio.js';

export const EXPORT_RESOLUTIONS = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
};

export function supportedExportFormats(withAudio = true) {
  const hasWebCodecs = typeof VideoEncoder !== 'undefined';
  const mp4Candidates = withAudio
    ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.4d401f,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4']
    : ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1.4d401f', 'video/mp4;codecs=avc1', 'video/mp4'];
  const webmCandidates = withAudio
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const find = (list) => list.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
  return {
    mp4: hasWebCodecs ? 'webcodecs' : find(mp4Candidates),
    webm: hasWebCodecs ? 'webcodecs' : find(webmCandidates),
  };
}

export function pickMimeType(format, withAudio) {
  const sup = supportedExportFormats(withAudio);
  if (format === 'mp4') {
    if (sup.mp4 && sup.mp4 !== 'webcodecs') return { format: 'mp4', mimeType: sup.mp4 };
    if (sup.webm && sup.webm !== 'webcodecs') return { format: 'webm', mimeType: sup.webm };
    return { format: 'mp4', mimeType: '' };
  }
  return { format: 'webm', mimeType: sup.webm !== 'webcodecs' ? sup.webm : '' };
}

async function fixWebmDuration(blob, durationMs) {
  try {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const dv = new DataView(buf.buffer);
    const findBytes = (pat, start = 0, limit = Math.min(buf.length, 65536)) => {
      outer: for (let i = start; i <= limit - pat.length; i++) {
        for (let j = 0; j < pat.length; j++) if (buf[i + j] !== pat[j]) continue outer;
        return i;
      }
      return -1;
    };
    const infoIdx = findBytes([0x15, 0x49, 0xa9, 0x66], 0, Math.min(buf.length, 65536));
    if (infoIdx < 0) return blob;
    const durIdx = findBytes([0x44, 0x89], infoIdx, Math.min(buf.length, infoIdx + 4096));
    if (durIdx < 0 || durIdx + 3 >= buf.length) return blob;
    const sizeByte = buf[durIdx + 2];
    const dataOffset = durIdx + 3;
    if (sizeByte === 0x84 && dataOffset + 4 <= buf.length) {
      dv.setFloat32(dataOffset, durationMs, false);
      return new Blob([buf], { type: blob.type });
    }
    if (sizeByte === 0x88 && dataOffset + 8 <= buf.length) {
      dv.setFloat64(dataOffset, durationMs, false);
      return new Blob([buf], { type: blob.type });
    }
    return blob;
  } catch {
    return blob;
  }
}

function cloneArm(a) {
  if (!a) return null;
  return { q: a.q.clone(), qe: a.qe.clone(), w: a.w, seen: a.seen };
}

function clonePose(p) {
  return {
    headYaw: p.headYaw, headPitch: p.headPitch, headRoll: p.headRoll, lean: p.lean,
    blinkL: p.blinkL, blinkR: p.blinkR, mouthLevel: p.mouthLevel, talk: p.talk,
    t: p.t, lost: p.lost, expr: { ...p.expr },
    arms: p.arms ? { left: cloneArm(p.arms.left), right: cloneArm(p.arms.right) } : undefined,
  };
}

function waitEvent(el, event, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => { cleanup(); reject(new DOMException('Export cancelled', 'AbortError')); };
    const onOk = () => { cleanup(); resolve(); };
    const onErr = () => { cleanup(); reject(new Error(`Video ${event} failed`)); };
    const cleanup = () => {
      el.removeEventListener(event, onOk);
      el.removeEventListener('error', onErr);
      signal?.removeEventListener('abort', onAbort);
    };
    if (signal?.aborted) return onAbort();
    el.addEventListener(event, onOk, { once: true });
    el.addEventListener('error', onErr, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function seekTo(video, time, signal) {
  const target = Math.max(0, Math.min(Math.max(0, video.duration - 0.001), time));
  if (Math.abs(video.currentTime - target) < 0.0005 && video.readyState >= 2) return;
  const p = waitEvent(video, 'seeked', signal);
  video.currentTime = target;
  await p;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function baseName(name) {
  return (name || 'video').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || 'video';
}

function drawBackground(ctx, w, h, settings) {
  const sc = settings.scene;
  if (sc.background === 'green') {
    ctx.fillStyle = '#00ff00';
    ctx.fillRect(0, 0, w, h);
  } else if (sc.background === 'color') {
    ctx.fillStyle = sc.bgColor || '#1e1e2e';
    ctx.fillRect(0, 0, w, h);
  } else if (sc.background === 'transparent') {
    ctx.clearRect(0, 0, w, h);
  } else {
    ctx.fillStyle = sc.bgColor || '#1e1e2e';
    ctx.fillRect(0, 0, w, h);
  }
}

async function pickWebCodecsVideoConfig(format, width, height, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined') return null;
  const codecs = format === 'mp4'
    ? [
        { webcodec: 'avc1.640028', muxer: 'avc' },
        { webcodec: 'avc1.4d4028', muxer: 'avc' },
        { webcodec: 'avc1.42001f', muxer: 'avc' },
      ]
    : [
        { webcodec: 'vp09.00.10.08', muxer: 'V_VP9' },
        { webcodec: 'vp8', muxer: 'V_VP8' },
      ];
  for (const hw of ['prefer-hardware', 'no-preference']) {
    for (const c of codecs) {
      const cfg = { codec: c.webcodec, width, height, bitrate, framerate: fps, hardwareAcceleration: hw };
      try {
        const res = await VideoEncoder.isConfigSupported(cfg);
        if (res.supported) return { ...cfg, muxerCodec: c.muxer };
      } catch {}
    }
  }
  return null;
}

async function decodeSourceAudio(file) {
  let ctx = null;
  try {
    const ab = await file.arrayBuffer();
    ctx = new AudioContext();
    return await ctx.decodeAudioData(ab);
  } catch {
    return null;
  } finally {
    await ctx?.close().catch(() => {});
  }
}

async function pickWebCodecsAudioConfig(format, audioBuffer) {
  if (!audioBuffer || typeof AudioEncoder === 'undefined') return null;
  const channels = Math.min(2, audioBuffer.numberOfChannels || 1);
  const sampleRate = audioBuffer.sampleRate;
  const candidates = format === 'mp4'
    ? [{ codec: 'mp4a.40.2', muxer: 'aac', bitrate: 128_000 }]
    : [{ codec: 'opus', muxer: 'A_OPUS', bitrate: 128_000 }];
  for (const c of candidates) {
    const cfg = { codec: c.codec, numberOfChannels: channels, sampleRate, bitrate: c.bitrate };
    try {
      const res = await AudioEncoder.isConfigSupported(cfg);
      if (res.supported) return { ...cfg, muxerCodec: c.muxer };
    } catch {}
  }
  return null;
}

async function encodeWithWebCodecs({
  format, outW, outH, fps, poses, drawPoseFrame, compCanvas,
  audioBuffer, videoCfg, audioCfg, onProgress, signal,
}) {
  const target = format === 'mp4' ? new Mp4Target() : new WebmTarget();
  const muxer = format === 'mp4'
    ? new Mp4Muxer({
        target,
        fastStart: 'in-memory',
        video: { codec: videoCfg.muxerCodec, width: outW, height: outH },
        ...(audioCfg ? { audio: { codec: audioCfg.muxerCodec, numberOfChannels: audioCfg.numberOfChannels, sampleRate: audioCfg.sampleRate } } : {}),
      })
    : new WebmMuxer({
        target,
        video: { codec: videoCfg.muxerCodec, width: outW, height: outH, frameRate: fps },
        ...(audioCfg ? { audio: { codec: audioCfg.muxerCodec, numberOfChannels: audioCfg.numberOfChannels, sampleRate: audioCfg.sampleRate } } : {}),
      });

  let encodeError = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encodeError = e; },
  });
  videoEncoder.configure(videoCfg);

  let audioEncoder = null;
  if (audioCfg) {
    audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => { encodeError = e; },
    });
    audioEncoder.configure(audioCfg);
  }

  try {
    const frameDurUs = Math.round(1_000_000 / fps);
    for (let i = 0; i < poses.length; i++) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (encodeError) throw encodeError;

      drawPoseFrame(i);
      const vf = new VideoFrame(compCanvas, { timestamp: i * frameDurUs, duration: frameDurUs });
      videoEncoder.encode(vf, { keyFrame: i % fps === 0 });
      vf.close();

      while (videoEncoder.encodeQueueSize > 8) {
        if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
        await new Promise((r) => setTimeout(r, 4));
      }

      if (i % 4 === 0 || i === poses.length - 1) {
        const pct = Math.round(((i + 1) / poses.length) * (audioEncoder ? 90 : 100));
        onProgress({ phase: 'render', pct, text: `GPU encoding ${format.toUpperCase()}… ${pct}% (${i + 1} / ${poses.length})` });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    await videoEncoder.flush();
    if (encodeError) throw encodeError;

    if (audioEncoder && audioBuffer) {
      onProgress({ phase: 'render', pct: 95, text: 'Encoding audio track…' });
      const chCount = audioCfg.numberOfChannels;
      const sr = audioBuffer.sampleRate;
      const totalSamples = audioBuffer.length;
      const chunkSamples = 1024;
      const channels = Array.from({ length: chCount }, (_, ch) => audioBuffer.getChannelData(ch));
      for (let off = 0; off < totalSamples; off += chunkSamples) {
        if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
        if (encodeError) throw encodeError;
        const n = Math.min(chunkSamples, totalSamples - off);
        const data = new Float32Array(n * chCount);
        for (let ch = 0; ch < chCount; ch++) data.set(channels[ch].subarray(off, off + n), ch * n);
        const ad = new AudioData({
          format: 'f32-planar',
          sampleRate: sr,
          numberOfFrames: n,
          numberOfChannels: chCount,
          timestamp: Math.round((off / sr) * 1_000_000),
          data,
        });
        audioEncoder.encode(ad);
        ad.close();
      }
      await audioEncoder.flush();
      if (encodeError) throw encodeError;
    }

    muxer.finalize();
    const mime = format === 'mp4' ? 'video/mp4' : 'video/webm';
    return { blob: new Blob([target.buffer], { type: mime }), hasAudio: !!audioEncoder };
  } finally {
    if (videoEncoder.state !== 'closed') videoEncoder.close();
    if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
  }
}

async function encodeWithMediaRecorder({
  video, duration, resolution, reqFormat, outW, outH, fps, includeAudio,
  poses, drawPoseFrame, compCanvas, onProgress, signal,
}) {
  let audioCtx = null;
  let recorder = null;
  let stream = null;
  let rafId = 0;
  try {
    stream = compCanvas.captureStream(fps);
    let hasAudio = false;
    if (includeAudio) {
      try {
        audioCtx = new AudioContext();
        const src = audioCtx.createMediaElementSource(video);
        const dest = audioCtx.createMediaStreamDestination();
        src.connect(dest);
        const audioTracks = dest.stream.getAudioTracks();
        if (audioTracks.length) {
          for (const t of audioTracks) stream.addTrack(t);
          hasAudio = true;
        }
        await audioCtx.resume();
      } catch (e) {
        console.warn('Could not attach audio track to export; exporting video only.', e);
      }
    }

    const picked = pickMimeType(reqFormat, hasAudio);
    const actualFormat = picked.format;
    const mimeType = picked.mimeType;
    const chunks = [];
    recorder = new MediaRecorder(stream, {
      ...(mimeType ? { mimeType } : {}),
      videoBitsPerSecond: resolution === '1080p' ? 8_000_000 : 4_500_000,
    });
    const stopped = new Promise((resolve) => { recorder.onstop = () => resolve(); });
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    await seekTo(video, 0, signal);
    drawPoseFrame(0);
    recorder.start();
    video.muted = false;
    await video.play();

    await new Promise((resolve, reject) => {
      const onAbort = () => {
        cancelAnimationFrame(rafId);
        video.pause();
        reject(new DOMException('Export cancelled', 'AbortError'));
      };
      if (signal?.aborted) return onAbort();
      signal?.addEventListener('abort', onAbort, { once: true });

      const tick = () => {
        if (signal?.aborted) return;
        const idx = Math.min(poses.length - 1, Math.floor(video.currentTime * fps));
        drawPoseFrame(idx);
        const pct = Math.min(100, Math.round((video.currentTime / duration) * 100));
        onProgress({ phase: 'render', pct, text: `Exporting ${resolution}… ${pct}% (${video.currentTime.toFixed(1)}s / ${duration.toFixed(1)}s)` });
        if (video.ended || video.currentTime >= duration - 0.005) {
          signal?.removeEventListener('abort', onAbort);
          resolve();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    });

    recorder.stop();
    await stopped;

    let blob = new Blob(chunks, { type: mimeType || (actualFormat === 'mp4' ? 'video/mp4' : 'video/webm') });
    if (actualFormat === 'webm') blob = await fixWebmDuration(blob, duration * 1000);
    return { blob, actualFormat, hasAudio };
  } finally {
    cancelAnimationFrame(rafId);
    video.pause();
    if (recorder && recorder.state !== 'inactive') { try { recorder.stop(); } catch {} }
    if (stream) { for (const t of stream.getTracks()) t.stop(); }
    await audioCtx?.close().catch(() => {});
  }
}

export async function exportTrackedVideo(app, file, opts = {}) {
  const resolution = opts.resolution === '720p' ? '720p' : '1080p';
  const reqFormat = opts.format === 'mp4' ? 'mp4' : 'webm';
  const [outW, outH] = EXPORT_RESOLUTIONS[resolution];
  const fps = opts.fps || 30;
  const includeAudio = opts.includeAudio !== false;
  const onProgress = opts.onProgress || (() => {});
  const signal = opts.signal;

  if (!app.tracker.landmarker) {
    onProgress({ phase: 'init', pct: 0, text: 'Loading tracking model…' });
    await app.tracker.init();
  }
  if (app.settings.arms.enabled && !app.tracker.pose) {
    await app.tracker.setPose(app.settings.arms.quality || 'lite');
  }

  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.src = url;
  video.playsInline = true;
  video.crossOrigin = 'anonymous';
  video.preload = 'auto';

  const frameCanvas = document.createElement('canvas');
  const compCanvas = document.createElement('canvas');
  compCanvas.width = outW;
  compCanvas.height = outH;
  const compCtx = compCanvas.getContext('2d');

  // Snapshot live renderer / camera state so we always restore cleanly.
  const renderer = app.stage.renderer;
  const camera = app.stage.camera;
  const prevPixelRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevAspect = camera.aspect;
  const prevBg = app.stage.scene.background;

  try {
    onProgress({ phase: 'load', pct: 0, text: 'Reading video metadata…' });
    await waitEvent(video, 'loadedmetadata', signal);

    const duration = video.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
      throw new Error('Could not read the duration of this video file.');
    }

    frameCanvas.width = video.videoWidth || 640;
    frameCanvas.height = video.videoHeight || 480;
    const frameCtx = frameCanvas.getContext('2d', { alpha: false });

    const totalFrames = Math.max(1, Math.round(duration * fps));
    const dt = 1 / fps;
    const poses = new Array(totalFrames);

    // Fresh filters so live webcam pose never bleeds into the exported clip.
    const poseFilter = new PoseFilter();
    const armFilter = new ArmFilter();
    const faceGate = new FaceMouthGate();
    const settings = app.settings;

    // ---- Pass 1: Deterministic frame-by-frame tracking ----
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      await seekTo(video, i * dt, signal);
      frameCtx.drawImage(video, 0, 0, frameCanvas.width, frameCanvas.height);

      const det = app.tracker.detectCanvas(frameCanvas, Math.round(i * dt * 1000), true);
      const ts = det.ts;
      const pose = poseFilter.update(det.raw, settings, dt, ts, i + 1);
      pose.arms = armFilter.update(det.poseImage, det.poseWorld, settings, dt);

      if (!settings.audio.mouthOff) {
        const jaw = det.raw ? det.raw.jaw : 0;
        pose.mouthLevel = faceGate.update(jaw, settings.audio, ts, dt);
        pose.talk = faceGate.talk;
      } else {
        pose.mouthLevel = 0;
        pose.talk = 0;
      }

      poses[i] = clonePose(pose);

      if (i % 2 === 0 || i === totalFrames - 1) {
        const pct = Math.round(((i + 1) / totalFrames) * 100);
        onProgress({ phase: 'track', pct, text: `Tracking frame ${i + 1} / ${totalFrames} (${pct}%)` });
      }
    }

    if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');

    // ---- Pass 2: Render at exact 720p / 1080p & encode ----
    onProgress({ phase: 'render', pct: 0, text: `Preparing ${resolution} ${reqFormat.toUpperCase()} export…` });
    app.stage.scene.background = null;
    renderer.setPixelRatio(1);
    renderer.setSize(outW, outH, false);
    camera.aspect = outW / outH;
    camera.updateProjectionMatrix();

    const drawPoseFrame = (idx) => {
      const p = poses[Math.max(0, Math.min(poses.length - 1, idx))];
      app.avatar.update(p, settings);
      app.followCamera(p);
      app.avatar.updateNametag(camera, settings);
      app.stage.render();
      drawBackground(compCtx, outW, outH, settings);
      compCtx.drawImage(renderer.domElement, 0, 0, outW, outH);
    };

    const bitrate = resolution === '1080p' ? 8_000_000 : 4_500_000;
    const videoCfg = await pickWebCodecsVideoConfig(reqFormat, outW, outH, fps, bitrate);

    let result;
    let actualFormat = reqFormat;
    if (videoCfg) {
      const audioBuffer = includeAudio ? await decodeSourceAudio(file) : null;
      const audioCfg = audioBuffer ? await pickWebCodecsAudioConfig(reqFormat, audioBuffer) : null;
      result = await encodeWithWebCodecs({
        format: reqFormat, outW, outH, fps, poses, drawPoseFrame, compCanvas,
        audioBuffer, videoCfg, audioCfg, onProgress, signal,
      });
    } else {
      const mr = await encodeWithMediaRecorder({
        video, duration, resolution, reqFormat, outW, outH, fps, includeAudio,
        poses, drawPoseFrame, compCanvas, onProgress, signal,
      });
      result = mr;
      actualFormat = mr.actualFormat;
    }

    const outName = `${baseName(file.name)}-vtuber-${resolution}.${actualFormat}`;
    downloadBlob(result.blob, outName);
    onProgress({ phase: 'done', pct: 100, text: `Exported ${outName}` });
    return { filename: outName, format: actualFormat, width: outW, height: outH, duration, frames: totalFrames, hasAudio: result.hasAudio };
  } finally {
    video.pause();
    video.src = '';
    URL.revokeObjectURL(url);

    // Always restore live viewport cleanly.
    app.stage.scene.background = prevBg;
    renderer.setPixelRatio(prevPixelRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
  }
}
