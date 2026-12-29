import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { ThemeService } from '../../core/services/theme.service';
import { DiagramRenderer } from './diagram-renderer';
import {VaultSyncService} from '../../core/services/vault-sync.service';

@Component({
  selector: 'article[cvMarkdownPreview]',
  host: { class: 'prose cv-markdown-preview' },
  template: '<div #markup [innerHTML]="html()"></div>',
  styleUrl: './markdown-preview.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
})
export class MarkdownPreview {
  readonly html = input.required<string>({ alias: 'cvMarkdownPreview' });
  private readonly renderer = inject(DiagramRenderer);
  private readonly sync=inject(VaultSyncService);private readonly vault=computed(()=>this.sync.snapshot().vaultId);
  private readonly theme = inject(ThemeService);
  private readonly markup = viewChild.required<ElementRef<HTMLElement>>('markup');

  constructor() {
    afterRenderEffect(onCleanup=>{this.html();this.vault();let active=true;const urls:string[]=[];const images:HTMLImageElement[]=[];const placeholders=this.markup().nativeElement.querySelectorAll<HTMLElement>('.vault-image[title]');for(const element of placeholders){const label=element.textContent||'Imagen';void this.sync.imageBlob(element.title).then(blob=>{if(!active||!blob)return;const image=element.ownerDocument.createElement('img'),url=URL.createObjectURL(blob);urls.push(url);images.push(image);image.alt=label;image.className='vault-raster';image.src=url;element.after(image);element.hidden=true;}).catch(()=>{});}onCleanup(()=>{active=false;for(const image of images)image.remove();for(const element of placeholders)element.hidden=false;for(const url of urls)URL.revokeObjectURL(url);});});
    afterRenderEffect((onCleanup) => {
      this.html();
      const theme = this.theme.theme();
      const blocks = this.markup().nativeElement.querySelectorAll<HTMLElement>(
        'pre > code[class~="language-mermaid" i]',
      );
      if (!blocks.length) return;
      const abort = new AbortController(),
        cleanups: (() => void)[] = [];
      const timer = setTimeout(() => {
        for (const code of blocks) {
          const pre = code.parentElement!,
            doc = pre.ownerDocument,
            figure = doc.createElement('figure');
          const status = doc.createElement('figcaption');
          status.setAttribute('role', 'status');
          status.textContent = 'Dibujando diagrama…';
          figure.className = 'md-diagram';
          figure.append(status);
          pre.before(figure);
          cleanups.push(() => {
            figure.remove();
            pre.hidden = false;
          });
          void this.renderer.render(code.textContent ?? '', theme, abort.signal).then((result) => {
            if (abort.signal.aborted) return;
            if ('error' in result) {
              status.className = 'md-diagram-error';
              status.textContent = `Diagrama Mermaid: ${result.error}`;
              return;
            }
            const image = doc.createElement('img'),
              url = URL.createObjectURL(new Blob([result.svg], { type: 'image/svg+xml' }));
            cleanups.push(() => URL.revokeObjectURL(url));
            image.alt = result.description ? 'Diagrama Mermaid: ' + result.description : 'Diagrama Mermaid';
            image.onload = () => {
              if (!abort.signal.aborted) {
                pre.hidden = true;
                status.textContent = '';
              }
            };
            image.onerror = () => {
              if (!abort.signal.aborted) {
                image.remove();
                pre.hidden = false;
                status.textContent = 'No se pudo mostrar el diagrama Mermaid.';
              }
            };
            figure.append(image);
            image.src = url;
          });
        }
      }, 120);
      onCleanup(() => {
        clearTimeout(timer);
        abort.abort();
        for (const clean of cleanups) clean();
      });
    });
  }
}
