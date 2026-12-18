const TARGET_SAMPLE_RATE = 16000;

function writeAsciiString(view: DataView, offset: number, str: string) {
  for (let i = 0; i < str.length; i += 1) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

function mergeFloatBuffers(chunks: Float32Array[]): Float32Array {
  let totalLength = 0;
  for (const chunk of chunks) {
    totalLength += chunk.length;
  }
  const merged = new Float32Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

export function resampleLinear(
  samples: Float32Array,
  fromRate: number,
  toRate: number
): Float32Array {
  if (fromRate === toRate || samples.length === 0) {
    return samples;
  }
  const ratio = fromRate / toRate;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outputLength);

  for (let i = 0; i < outputLength; i += 1) {
    const srcPos = i * ratio;
    const idx = Math.floor(srcPos);
    const frac = srcPos - idx;
    const s0 = samples[idx] ?? 0;
    const s1 = samples[Math.min(idx + 1, samples.length - 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

export function encodeWav16kMono(
  samples: Float32Array,
  inputSampleRate: number
): Blob {
  const resampled = resampleLinear(samples, inputSampleRate, TARGET_SAMPLE_RATE);
  const dataBytes = resampled.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  // RIFF Header
  writeAsciiString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeAsciiString(view, 8, 'WAVE');

  // fmt sub-chunk
  writeAsciiString(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, TARGET_SAMPLE_RATE, true);
  view.setUint32(28, TARGET_SAMPLE_RATE * 2, true); // ByteRate = SampleRate * 1 * 16/8
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample

  // data sub-chunk
  writeAsciiString(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < resampled.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(
      offset,
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff),
      true
    );
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export interface ActiveMicRecorder {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

export async function startWavRecorder({
  onLevel,
  onElapsedSec,
}: {
  onLevel?: (level: number) => void;
  onElapsedSec?: (seconds: number) => void;
}): Promise<ActiveMicRecorder> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    throw new Error('Microphone capture is not supported in this browser.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
    },
  });

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 256;

  // ScriptProcessor works consistently inside WKWebView and Chrome without external worklets
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  const chunks: Float32Array[] = [];
  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(input));
  };

  source.connect(analyser);
  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  const freqData = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;
  const startedAt = performance.now();

  const updateLevelAndTimer = () => {
    if (stopped) return;
    analyser.getByteTimeDomainData(freqData);
    let sumSq = 0;
    for (let i = 0; i < freqData.length; i += 1) {
      const norm = (freqData[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / freqData.length);
    const scaled = Math.min(1, rms * 4.5);
    onLevel?.(scaled);
    onElapsedSec?.(Math.floor((performance.now() - startedAt) / 1000));
    rafId = window.requestAnimationFrame(updateLevelAndTimer);
  };
  rafId = window.requestAnimationFrame(updateLevelAndTimer);

  const releaseAll = async () => {
    if (stopped) return;
    stopped = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
    }
    try {
      processor.disconnect();
      source.disconnect();
      analyser.disconnect();
      silentGain.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    stream.getTracks().forEach((track) => {
      try {
        track.stop();
      } catch {
        // Ignore track stop errors
      }
    });
    if (audioCtx.state !== 'closed') {
      try {
        await audioCtx.close();
      } catch {
        // Ignore close errors
      }
    }
  };

  return {
    stop: async () => {
      const rate = audioCtx.sampleRate || 48000;
      await releaseAll();
      const merged = mergeFloatBuffers(chunks);
      return encodeWav16kMono(merged, rate);
    },
    cancel: () => {
      void releaseAll();
    },
  };
}
