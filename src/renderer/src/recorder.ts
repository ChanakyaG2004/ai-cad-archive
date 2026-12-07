const RATE = 16_000

/** Records the microphone and returns 16 kHz mono 16-bit audio. The microphone is off except between start and stop. */
export class Recorder {
  private chunks: Blob[] = []
  private constructor(private stream: MediaStream, private recorder: MediaRecorder, private meter: AudioContext, private analyser: AnalyserNode) {
    recorder.ondataavailable = (e) => this.chunks.push(e.data)
    recorder.start()
  }

  static async start(): Promise<Recorder> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true }
    })
    const meter = new AudioContext()
    const analyser = meter.createAnalyser()
    analyser.fftSize = 512
    meter.createMediaStreamSource(stream).connect(analyser)
    return new Recorder(stream, new MediaRecorder(stream), meter, analyser)
  }

  /** Current loudness, 0 to 1. */
  level(): number {
    const samples = new Float32Array(this.analyser.fftSize)
    this.analyser.getFloatTimeDomainData(samples)
    return Math.min(1, Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length) * 6)
  }

  private release() {
    this.stream.getTracks().forEach((t) => t.stop())
    void this.meter.close()
  }

  cancel() {
    this.recorder.onstop = null
    if (this.recorder.state !== 'inactive') this.recorder.stop()
    this.release()
  }

  async stop(): Promise<ArrayBuffer> {
    await new Promise<void>((resolve) => {
      this.recorder.onstop = () => resolve()
      if (this.recorder.state === 'inactive') resolve()
      else this.recorder.stop()
    })
    this.release()
    const encoded = await new Blob(this.chunks, { type: this.recorder.mimeType }).arrayBuffer()
    // Decoding in a 16 kHz context also resamples to what Whisper expects.
    const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(encoded)
    const samples = audio.getChannelData(0)
    return Int16Array.from(samples, (x) => Math.max(-1, Math.min(1, x)) * 32767).buffer
  }
}
