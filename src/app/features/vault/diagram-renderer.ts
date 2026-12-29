import { DestroyRef, DOCUMENT, inject, Injectable } from '@angular/core';
import DOMPurify from 'dompurify';
import { ThemeId } from '../../core/models/shell';

export type DiagramResult =
  { readonly svg: string; readonly description: string } | { readonly error: string };
const cancelled: DiagramResult = { error: 'Renderizado cancelado.' };

function staticScriptUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(Error('No se pudo leer Mermaid.'));
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(Error('Recurso de Mermaid no válido.'));
    reader.readAsDataURL(blob);
  });
}

@Injectable()
export class DiagramRenderer {
  private readonly doc = inject(DOCUMENT);
  private readonly lifetime = new AbortController();
  private readonly cache = new Map<string, DiagramResult>();
  private tail: Promise<unknown> = Promise.resolve();
  private frame?: HTMLIFrameElement;
  private frameUrl?: string;
  private port?: MessagePort;
  private sequence = 0;
  private destroyed = false;
  private cancelActive?: () => void;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.lifetime.abort();
      this.cancelActive?.();
      this.disconnect();
      this.cache.clear();
    });
  }

  render(source: string, theme: ThemeId, signal: AbortSignal): Promise<DiagramResult> {
    const run = this.tail
      .then(async () => {
        if (signal.aborted || this.destroyed) return cancelled;
        if (source.length > 24000) return { error: 'El diagrama supera el límite de 24 000 caracteres.' };
        const key = `${theme}\n${source}`;
        const hit = this.cache.get(key);
        if (hit) return hit;
        const result = await this.request(source, theme);
        if ('svg' in result && !this.destroyed) {
          if (this.cache.size >= 12) this.cache.delete(this.cache.keys().next().value!);
          this.cache.set(key, result);
        }
        return result;
      })
      .catch((): DiagramResult => ({ error: 'No se pudo preparar la vista local del diagrama.' }));
    this.tail = run;
    return run;
  }

  private async connection(): Promise<MessagePort> {
    if (this.port) return this.port;
    const options: RequestInit = {
      mode: 'same-origin',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(15000)]),
    };
    const asset = async (name: string, type: RegExp) => {
      const response = await fetch(new URL('diagramas/' + name, this.doc.baseURI), options);
      if (!response.ok || !type.test(response.headers.get('content-type') ?? ''))
        throw Error('Recurso de Mermaid no disponible.');
      return response;
    };
    const [page, engine] = await Promise.all([
      asset('frame.html', /text\/html/i).then((r) => r.text()),
      asset('mermaid.min.js', /javascript/i)
        .then((r) => r.blob())
        .then(staticScriptUrl),
    ]);
    if (this.destroyed) throw Error('Vista cerrada.');
    const channel = new MessageChannel(),
      frame = this.doc.createElement('iframe');
    frame.title = 'Motor de diagramas';
    frame.tabIndex = -1;
    frame.inert = true;
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.referrerPolicy = 'no-referrer';
    frame.style.cssText =
      'position:fixed;left:-12000px;top:0;width:900px;height:600px;pointer-events:none;border:0';
    frame.addEventListener(
      'load',
      () => {
        if (this.frame === frame)
          frame.contentWindow?.postMessage({ type: 'cv-diagram-port' }, '*', [channel.port2]);
        else channel.port2.close();
      },
      { once: true },
    );
    const documentSource = page
      .replaceAll('{{CV_NONCE}}', crypto.randomUUID().replaceAll('-', ''))
      .replace('{{CV_ENGINE_URL}}', engine);
    this.frameUrl = URL.createObjectURL(new Blob([documentSource], { type: 'text/html' }));
    frame.src = this.frameUrl;
    this.frame = frame;
    this.port = channel.port1;
    this.doc.body.append(frame);
    return channel.port1;
  }

  private async request(source: string, theme: ThemeId): Promise<DiagramResult> {
    const port = await this.connection(),
      id = ++this.sequence;
    return new Promise((resolve) => {
      const finish = (result: DiagramResult) => {
        clearTimeout(timeout);
        port.onmessage = null;
        this.cancelActive = undefined;
        resolve(result);
      };
      const timeout = setTimeout(() => {
        this.disconnect();
        finish({
          error:
            'Mermaid no respondió. Comprueba el tamaño del diagrama o la disponibilidad del motor local.',
        });
      }, 15000);
      this.cancelActive = () => finish(cancelled);
      port.onmessage = ({ data }) => {
        if (data?.id !== id) return;
        if (typeof data.error === 'string') {
          finish({ error: data.error.slice(0, 360) });
          return;
        }
        if (typeof data.svg !== 'string') {
          finish({ error: 'El motor no devolvió un gráfico.' });
          return;
        }
        try {
          const svg = DOMPurify.sanitize(data.svg, {
            USE_PROFILES: { svg: true, svgFilters: true },
            FORBID_TAGS: [
              'script',
              'foreignObject',
              'image',
              'a',
              'animate',
              'animateMotion',
              'animateTransform',
              'set',
            ],
          });
          const description = typeof data.description === 'string' ? data.description.slice(0, 220) : '';
          finish(
            svg.startsWith('<svg')
              ? { svg, description }
              : { error: 'El gráfico no contiene un SVG válido.' },
          );
        } catch {
          finish({ error: 'No se pudo leer el gráfico.' });
        }
      };
      port.postMessage({ id, source, theme });
    });
  }

  private disconnect(): void {
    this.port?.close();
    this.port = undefined;
    this.frame?.remove();
    this.frame = undefined;
    if (this.frameUrl) URL.revokeObjectURL(this.frameUrl);
    this.frameUrl = undefined;
  }
}
