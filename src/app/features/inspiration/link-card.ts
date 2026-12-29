import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { InspirationLink } from '../../core/models/vault';
import { ActionProgress } from '../../core/state/action-progress';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { IconComponent } from '../../shared/ui/icon';
import { classify,platforms } from './curation';

@Component({selector:'cv-link-card',imports:[IconComponent,ConfirmAction],changeDetection:ChangeDetectionStrategy.OnPush,template:`<article class="reference-card"><div class="reference-media">@if(playing()&&player();as src){<iframe [src]="src" [title]="'Previsualización de '+link().title" sandbox="allow-scripts allow-same-origin allow-presentation" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen (load)="previewReady()" (error)="previewReady();playing.set(false)"></iframe>}@else{
  @if(preview()?.thumbs?.[quality()];as thumb){<img [src]="thumb" [alt]="'Miniatura de '+link().title" (error)="lower()" (load)="checkThumb($event)">}@else{<span class="media-name">{{platforms[link().platform]}}</span>}
  @if(player()){<button class="secondary play-media" cvConfirm="Cargar reproductor externo" [cvDetail]="link().title" (cvExecute)="play()">Ver previsualización</button>}}</div>
  <div class="reference-body"><small>{{platforms[link().platform]}} · {{preview()?.domain}}</small><h2>{{link().title}}</h2>@if(link().adaptationNotes){<p>{{link().adaptationNotes}}</p>}
  <div class="workbar"><button class="secondary" (click)="edit.emit()">Editar ficha</button><button class="secondary" [attr.aria-pressed]="link().favorite" [cvConfirm]="link().favorite?'Quitar de favoritos':'Añadir a favoritos'" [cvDetail]="link().title" (cvExecute)="favorite.emit()">Favorito</button><a [href]="link().url" target="_blank" rel="noopener noreferrer">Abrir original ↗</a><button type="button" class="icon-btn" title="Eliminar enlace" [attr.aria-label]="'Eliminar enlace: '+link().title" (click)="remove.emit()"><cv-icon name="remove" [size]="17"/></button></div></div></article>`,styles:`:host{display:block;min-width:0}.reference-card{height:100%;border:var(--glass-border);border-radius:8px;overflow:hidden;background:rgba(255,255,255,var(--glass-opacity))}.reference-media{aspect-ratio:16/9;background:var(--bg-surface);position:relative;display:grid;place-items:center}.reference-media img,.reference-media iframe{width:100%;height:100%;object-fit:cover;border:0}.play-media{position:absolute;bottom:8px;left:8px;background:var(--bg-surface)}.media-name{font:600 24px var(--font-display);color:var(--text-secondary)}.reference-body{padding:14px;overflow-wrap:anywhere}.reference-body h2{margin:5px 0}.reference-body small{color:var(--text-secondary)}.reference-body p{white-space:pre-wrap}.workbar{margin-bottom:0;font-size:13px}`})
export class LinkCard {
  private readonly actions = inject(ActionProgress);
  private readonly lifetime = inject(DestroyRef);
  private finishPreview?: () => void;
  protected play() {
    if (this.playing() || !this.player()) return;
    this.finishPreview = this.actions.begin('Cargando previsualización…', this.lifetime);
    this.playing.set(true);
  }
  protected previewReady() {
    this.finishPreview?.();
    this.finishPreview = undefined;
  }
  readonly link=input.required<InspirationLink>();readonly edit=output();readonly favorite=output();readonly remove=output();protected readonly platforms=platforms;
  private readonly sanitizer=inject(DomSanitizer);protected readonly playing=signal(false);protected readonly quality=signal(0);protected readonly preview=computed(()=>classify(this.link().url));
  protected readonly player=computed(()=>{const url=this.preview()?.embed;return url?this.sanitizer.bypassSecurityTrustResourceUrl(url):null;});
  protected lower(){this.quality.update(value=>Math.min(2,value+1));}
  protected checkThumb(event:Event){if(this.quality()===0&&(event.currentTarget as HTMLImageElement).naturalWidth<=120)this.lower();}
}