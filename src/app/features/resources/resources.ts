import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { HookItem, now,uid } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { PageHead } from '../../shared/ui/feature-page';
import { ClipboardService } from './clipboard.service';

@Component({imports:[PageHead],changeDetection:ChangeDetectionStrategy.OnPush,template:`<main class="feature-page"><cv-page-head section="Recursos"/><div class="feature-title"><div><small class="eyebrow">RECURSOS / 03</small><h1>Banco de hooks y recursos</h1></div></div>
  <div class="segmented">@for(option of categories;track option.key){<button [attr.aria-pressed]="category()===option.key" (click)="category.set(option.key)">{{option.name}}</button>}</div><form class="workbar" (submit)="$event.preventDefault();add(title,body)"><label>Nombre del recurso<input #title required></label><label>Contenido<textarea class="feature-input" #body required></textarea></label><button class="primary">Crear recurso</button></form><p role="status">{{message()}}</p>
  <ul class="record-list">@for(item of items();track item.id){<li><div><strong>{{item.title}}</strong><pre #content>{{item.content}}</pre></div><button class="secondary" (click)="copy(item,content)">Copiar</button></li>}@empty{<li>Sin recursos en esta categoría.</li>}</ul></main>`,styles:`pre{white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.5 var(--font-mono)}.segmented{width:fit-content;flex-wrap:wrap}`})
export class Resources {
  private readonly sync=inject(VaultSyncService);private readonly clipboard=inject(ClipboardService);
  protected readonly categories=[{key:'hook',name:'Hooks'},{key:'cta',name:'CTAs'},{key:'thumbnail',name:'Miniaturas'},{key:'hashtag',name:'Hashtags'}] as const;
  protected readonly category=signal<HookItem['category']>('hook');protected readonly items=computed(()=>this.sync.snapshot().hooks.filter(item=>item.category===this.category()));protected readonly message=signal('');
  protected async add(title:HTMLInputElement,body:HTMLTextAreaElement){if(!title.value.trim()||!body.value.trim())return;const item:HookItem={id:uid<'resource'>(),createdAt:now(),updatedAt:now(),category:this.category(),title:title.value.trim(),content:body.value};const result=await this.sync.edit(v=>({...v,hooks:[...v.hooks,item]}));if(result.ok){title.value='';body.value='';}this.message.set(result.ok?'Recurso creado.':'No guardado.');}
  protected async copy(item:HookItem,element:HTMLElement){if(await this.clipboard.copy(item.content)){this.message.set('Copiado al portapapeles.');return;}const range=document.createRange();range.selectNodeContents(element);const selection=getSelection();selection?.removeAllRanges();selection?.addRange(range);this.message.set('Portapapeles no disponible. Texto seleccionado para copia manual.');}
}