import { DestroyRef, inject, Injectable, InjectionToken, signal } from '@angular/core';

export type SpeechStatus = 'unsupported' | 'idle' | 'requesting' | 'listening' | 'denied' | 'error';
type StartResult = 'listening' | 'unsupported' | 'denied' | 'busy' | 'cancelled' | 'failed';
interface Alternative {
  transcript: string;
}
interface SpeechResult extends ArrayLike<Alternative> {
  isFinal: boolean;
}
export interface Recognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { resultIndex: number; results: ArrayLike<SpeechResult> }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export const SPEECH_FACTORY = new InjectionToken<(() => Recognizer) | null>('speech recognition', {
  providedIn: 'root',
  factory: () => {
    const win = window as Window & {
      SpeechRecognition?: new () => Recognizer;
      webkitSpeechRecognition?: new () => Recognizer;
    };
    const Recognition = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    return Recognition && win.isSecureContext ? () => new Recognition() : null;
  },
});
export function appendSpeech(manual: string, spoken: string) {
  return manual + (manual && !/\s$/.test(manual) && spoken ? ' ' : '') + spoken;
}
@Injectable({ providedIn: 'root' })
export class SpeechCaptureService {
  private readonly factory = inject(SPEECH_FACTORY);
  private readonly phase = signal<SpeechStatus>(this.factory ? 'idle' : 'unsupported');
  readonly status = this.phase.asReadonly();
  private readonly interim = signal('');
  readonly interimText = this.interim.asReadonly();
  private readonly final = signal('');
  readonly finalText = this.final.asReadonly();
  private recognizer?: Recognizer;
  private generation = 0;
  private settle?: (result: StartResult) => void;
  constructor() {
    inject(DestroyRef).onDestroy(() => this.cancel());
  }
  async start(locale: string): Promise<StartResult> {
    if (!this.factory) return 'unsupported';
    if (this.recognizer) return 'busy';
    const generation = ++this.generation;
    this.final.set('');
    this.interim.set('');
    this.phase.set('requesting');
    let active: Recognizer;
    try {
      active = this.factory();
    } catch {
      this.phase.set('error');
      return 'failed';
    }
    this.recognizer = active;
    const finals = new Map<number, string>();
    return new Promise((resolve) => {
      this.settle = resolve;
      const live = () => generation === this.generation && this.recognizer === active;
      const finish = (result: StartResult) => {
        this.settle?.(result);
        this.settle = undefined;
      };
      active.lang = locale;
      active.continuous = true;
      active.interimResults = true;
      active.onstart = () => {
        if (live()) {
          this.phase.set('listening');
          finish('listening');
        }
      };
      active.onresult = (event) => {
        if (!live()) return;
        const interim: string[] = [];
        for (let index = 0; index < event.results.length; index++) {
          const part = event.results[index],
            text = part[0]?.transcript.trim();
          if (!text) continue;
          if (part.isFinal) {
            if (!finals.has(index)) finals.set(index, text);
          } else interim.push(text);
        }
        this.final.set(
          [...finals.entries()]
            .sort(([left], [right]) => left - right)
            .map(([, text]) => text)
            .join(' '),
        );
        this.interim.set(interim.join(' '));
      };
      active.onerror = (event) => {
        if (!live()) return;
        const denied = ['not-allowed', 'service-not-allowed'].includes(event.error);
        this.phase.set(denied ? 'denied' : 'error');
        finish(denied ? 'denied' : 'failed');
        this.recognizer = undefined;
        this.interim.set('');
        try {
          active.abort();
        } catch {}
      };
      active.onend = () => {
        if (!live()) return;
        this.recognizer = undefined;
        this.interim.set('');
        this.phase.set('idle');
        finish('cancelled');
      };
      try {
        active.start();
      } catch {
        this.recognizer = undefined;
        this.phase.set('error');
        finish('failed');
      }
    });
  }
  stop(): void {
    try {
      this.recognizer?.stop();
    } catch {
      this.cancel();
    }
  }
  async finish(): Promise<void> {
    const active = this.recognizer;
    if (!active) return;
    await new Promise<void>((resolve) => {
      const end = active.onend,
        error = active.onerror;
      const timeout = setTimeout(resolve, 1500);
      const done = () => {
        clearTimeout(timeout);
        resolve();
      };
      active.onend = () => {
        end?.();
        done();
      };
      active.onerror = (event) => {
        error?.(event);
        done();
      };
      this.stop();
    });
  }
  cancel(): void {
    this.generation++;
    const active = this.recognizer;
    this.recognizer = undefined;
    this.settle?.('cancelled');
    this.settle = undefined;
    if (active) {
      active.onstart = active.onend = active.onerror = active.onresult = null;
      try {
        active.abort();
      } catch {}
    }
    this.interim.set('');
    this.final.set('');
    this.phase.set(this.factory ? 'idle' : 'unsupported');
  }
}
