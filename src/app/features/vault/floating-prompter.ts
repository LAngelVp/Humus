import { PrompterClock } from './prompter-clock';

type FloatingHost = Pick<Window, 'open'> & {
  documentPictureInPicture?: { requestWindow(options: { width: number; height: number }): Promise<Window> };
};
export async function requestPrompter(host: FloatingHost): Promise<Window | null> {
  try {
    const child = await host.documentPictureInPicture?.requestWindow({ width: 540, height: 420 });
    if (child && !child.closed) return child;
  } catch {}
  try {
    const child = host.open('about:blank', '_blank', 'popup,width=540,height=420');
    if (child) child.opener = null;
    return child;
  } catch {
    return null;
  }
}

export class FloatingPrompter {
  private readonly clock: PrompterClock;
  private readonly article: HTMLElement;
  private released = false;
  constructor(
    private readonly child: Window,
    private readonly onClose: () => void,
  ) {
    this.clock = new PrompterClock(
      (callback) => child.requestAnimationFrame(callback),
      (id) => child.cancelAnimationFrame(id),
    );
    const doc = child.document;
    doc.documentElement.lang = 'es';
    doc.title = 'Teleprompter · Humus Inspiration';
    const style = doc.createElement('style');
    style.textContent =
      ':root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;padding:12px;display:flex;flex-direction:column;height:100dvh;color:#f5f5f7;background:#0d0d12;font:14px sans-serif}header,section,label{display:flex;align-items:center;flex-wrap:wrap;gap:8px}header{justify-content:space-between}button,input{font:inherit;accent-color:#ff7483}button{min-height:36px;border:1px solid #676773;border-radius:4px;padding:4px 10px;background:#25252b;color:inherit}section{margin:8px 0}input[type=range]{width:64px}main{overflow:auto;flex:1;min-height:0}article{padding:10px 6px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}';
    doc.head.append(style);
    const header = doc.createElement('header'),
      title = doc.createElement('strong');
    title.textContent = 'Teleprompter flotante';
    header.append(title);
    const controls = doc.createElement('section');
    controls.setAttribute('aria-label', 'Ajustes de lectura');
    const button = (parent: HTMLElement, text: string, run: () => void) => {
      const item = doc.createElement('button');
      item.type = 'button';
      item.textContent = text;
      item.onclick = run;
      parent.append(item);
      return item;
    };
    button(header, 'Cerrar', () => this.close());
    const viewport = doc.createElement('main');
    viewport.tabIndex = 0;
    viewport.setAttribute('aria-label', 'Texto del teleprompter');
    this.article = doc.createElement('article');
    viewport.append(this.article);
    let playing = false;
    const pause = () => {
      this.clock.pause();
      playing = false;
      play.textContent = 'Reproducir';
    };
    const play = button(controls, 'Reproducir', () => {
      if (playing) {
        pause();
        return;
      }
      playing = true;
      play.textContent = 'Pausar';
      let position = viewport.scrollTop;
      this.clock.play(
        () => speed.valueAsNumber,
        (delta) => {
          position += delta;
          viewport.scrollTop = position;
          return position < viewport.scrollHeight - viewport.clientHeight - 1;
        },
        pause,
      );
    });
    const range = (label: string, min: number, max: number, value: number) => {
      const field = doc.createElement('label'),
        input = doc.createElement('input');
      input.type = 'range';
      input.min = String(min);
      input.max = String(max);
      input.value = String(value);
      field.append(label, input);
      controls.append(field);
      return input;
    };
    const speed = range('Velocidad', 10, 150, 60),
      size = range('Fuente', 20, 72, 36);
    this.article.style.fontSize = size.value + 'px';
    size.oninput = () => {
      this.article.style.fontSize = size.value + 'px';
    };
    const mirror = doc.createElement('label'),
      check = doc.createElement('input');
    check.type = 'checkbox';
    check.onchange = () => {
      this.article.style.transform = check.checked ? 'scaleX(-1)' : 'none';
    };
    mirror.append(check, 'Espejo');
    controls.append(mirror);
    doc.body.replaceChildren(header, controls, viewport);
    child.addEventListener('pagehide', () => this.release(), { once: true });
    doc.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    });
    play.focus();
  }
  setText(text: string) {
    if (!this.released && this.article.textContent !== text) this.article.textContent = text;
  }
  focus() {
    if (!this.child.closed) this.child.focus();
  }
  close() {
    this.release();
    if (!this.child.closed) this.child.close();
  }
  private release() {
    if (this.released) return;
    this.released = true;
    this.clock.pause();
    this.onClose();
  }
}
