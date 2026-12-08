import { DeepgramClient } from "@deepgram/sdk";
import type { FinalTranscriptInfo } from "./types.js";

type ListenSocket = Awaited<ReturnType<DeepgramClient["listen"]["v1"]["connect"]>>;
type ListenConnectArgs = Parameters<DeepgramClient["listen"]["v1"]["connect"]>[0];
const WS_OPEN = 1;

export type { FinalTranscriptInfo };

export interface DeepgramStreamingSTTOptions {
  language?: string;
  sampleRate?: number;
  endpointingMs?: number;
  utteranceEndMs?: number;
}

export interface DeepgramReconfigureOptions {
  sampleRate?: number;
  language?: string;
}

interface DeepgramTranscriptEvent {
  channel?: { alternatives?: Array<{ transcript?: string }> };
  is_final?: boolean;
  speech_final?: boolean;
  from_finalize?: boolean;
  start?: number;
  duration?: number;
}

export class DeepgramStreamingSTT {
  private readonly client: DeepgramClient;
  private language: string;
  sampleRate: number;
  private readonly endpointingMs: number;
  private readonly utteranceEndMs: number;
  private live: ListenSocket | null = null;
  private sentBytes = 0;
  private processedSeconds = 0;
  private readonly seenResults = new Set<string>();
  private readonly seenSegments = new Set<string>();

  get audioSecondsSent(): number { return this.sentBytes / (this.sampleRate * 2); }
  get finalAudioSeconds(): number { return this.processedSeconds; }

  onInterim: (text: string) => void = () => {};
  onFinal: (text: string, speechFinal: boolean, info: FinalTranscriptInfo) => void = () => {};
  onUtteranceEnd: () => void = () => {};
  onError: (err: Error) => void = () => {};

  constructor(
    apiKey: string | undefined | null,
    {
      language = "fr",
      sampleRate = 48000,
      endpointingMs = 300,
      utteranceEndMs = 1000,
    }: DeepgramStreamingSTTOptions = {},
  ) {
    if (!apiKey) throw new Error("DeepgramStreamingSTT: missing apiKey");
    this.client = new DeepgramClient({ apiKey });
    this.language = language;
    this.sampleRate = sampleRate;
    this.endpointingMs = endpointingMs;
    this.utteranceEndMs = Math.max(1000, utteranceEndMs);
  }

  async start(): Promise<void> {
    this.sentBytes = 0;
    this.processedSeconds = 0;
    this.seenResults.clear();
    this.seenSegments.clear();
    const liveOptions: ListenConnectArgs = {
      model: "nova-3",
      language: this.language,
      encoding: "linear16",
      sample_rate: this.sampleRate,
      channels: 1,
      smart_format: "true",
      interim_results: "true",
      endpointing: this.endpointingMs,
      utterance_end_ms: this.utteranceEndMs,
      reconnectAttempts: 0,
    };
    const live = await this.client.listen.v1.connect(liveOptions);
    this.live = live;
    let opened = false;

    live.on("error", (err) => {
      if (this.live !== live || !opened) return;
      console.error("[deepgram error]", err);
      this.onError(err);
    });

    live.on("message", (message) => {
      if (this.live !== live) return;
      if (message.type === "UtteranceEnd") { this.onUtteranceEnd(); return; }
      if (message.type !== "Results") return;
      const event = message as DeepgramTranscriptEvent;
      let text = event?.channel?.alternatives?.[0]?.transcript ?? "";
      if (event.is_final) {
        // Empty final results still carry completion of the audio stream.
        // Keep boundaries separate from words, and don't append replayed segments.
        if (Number.isFinite(event.start) && Number.isFinite(event.duration)) {
          const key = JSON.stringify([event.start, event.duration, text]);
          const resultKey = JSON.stringify([key, !!event.speech_final, !!event.from_finalize]);
          if (this.seenResults.has(resultKey)) return;
          this.seenResults.add(resultKey);
          if (this.seenSegments.has(key)) text = "";
          this.seenSegments.add(key);
          this.processedSeconds = Math.max(this.processedSeconds, event.start! + event.duration!);
          for (const set of [this.seenResults, this.seenSegments]) {
            if (set.size > 256) set.delete(set.values().next().value!);
          }
        }
        const end = Number.isFinite(event.start) && Number.isFinite(event.duration)
          ? event.start! + event.duration! : null;
        this.onFinal(text, !!event.speech_final, { fromFinalize: !!event.from_finalize, end });
      } else if (text) {
        this.onInterim(text);
      }
    });

    live.connect();
    let to: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        live.waitForOpen(),
        new Promise<never>((_, reject) => {
          to = setTimeout(() => reject(new Error("deepgram open timeout")), 8000);
        }),
      ]);
      opened = true;
    } catch (err) {
      if (this.live === live) this.live = null;
      live.close();
      throw err;
    } finally {
      clearTimeout(to);
    }
  }

  sendAudio(pcm16Buffer: Buffer): void {
    if (!this.live || this.live.readyState !== WS_OPEN) return;
    this.live.sendMedia(pcm16Buffer);
    this.sentBytes += pcm16Buffer.length;
  }

  finalize(): boolean {
    if (!this.live || this.live.readyState !== WS_OPEN) return false;
    try {
      this.live.sendFinalize({ type: "Finalize" });
      return true;
    } catch { return false; }
  }

  keepAlive(): void {
    if (!this.live) return;
    try {
      this.live.sendKeepAlive({ type: "KeepAlive" });
    } catch { /* ignore */ }
  }

  close(): void {
    if (!this.live) return;
    try {
      if (this.live.readyState === WS_OPEN) this.live.sendCloseStream({ type: "CloseStream" });
      this.live.close();
    } catch { /* ignore */ }
    this.live = null;
  }

  async reconfigure({ sampleRate, language }: DeepgramReconfigureOptions = {}): Promise<void> {
    if (typeof sampleRate === "number" && sampleRate > 0) {
      this.sampleRate = sampleRate;
    }
    if (typeof language === "string" && language.length > 0) {
      this.language = language;
    }
    this.close();
    await this.start();
  }
}
