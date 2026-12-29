import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { NotesService } from '../../core/services/notes.service';
import { ActionProgress } from '../../core/state/action-progress';
import { ActionFeedback } from '../../core/state/action-feedback';
import { ConfirmAction } from '../../shared/directives/confirm-action';
import { PageHead } from '../../shared/ui/feature-page';
import { classify, CurationService, platforms } from './curation';

export function parseShare(params:{get(key:string):string|null}) {
  const title=(params.get('title')??'').trim().slice(0,200), text=(params.get('text')??'').trim().slice(0,8000);
  const explicit=params.get('url')?.trim(),candidate=explicit||text.match(/https?:\/\/[^\s<>"\u0000-\u001f]+/i)?.[0]?.replace(/[.,;!]+$/,'');
  if(!candidate||candidate.length>4096||!/^https?:\/\//i.test(candidate)||/[\s<>\\]/.test(candidate))return null;
  const preview=classify(candidate);return preview?{url:preview.url,title:title||preview.domain,text:text.replace(candidate,'').trim(),platform:platforms[preview.platform]}:null;
}
@Component({imports:[PageHead,RouterLink,ConfirmAction],changeDetection:ChangeDetectionStrategy.OnPush,template:`<main class="feature-page"><cv-page-head section="Captura"/><div class="feature-title"><h1>Enlace compartido</h1></div>@if(payload();as item){<h2>{{item.title}}</h2><p class="muted">{{item.platform}}</p><p style="overflow-wrap:anywhere">{{item.url}}</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">{{item.text}}</p>@if(!saved()){<div class="workbar"><button class="primary" [disabled]="busy()" cvConfirm="Guardar en Inspiración" [cvDetail]="item.title" (cvExecute)="save('hub')">Guardar en Inspiración</button><button class="secondary" [disabled]="busy()" cvConfirm="Guardar en Inbox" [cvDetail]="item.title" (cvExecute)="save('inbox')">Guardar en Inbox</button></div>}@if(error()){<p role="alert">{{error()}}</p>}}@else{<p role="status">No se recibió un enlace HTTP o HTTPS válido.</p>}<a class="secondary" routerLink="/">Volver al centro</a></main>`})
export class SharePage {
  private readonly feedback=inject(ActionFeedback);
  private readonly actions=inject(ActionProgress);
  private readonly params=toSignal(inject(ActivatedRoute).queryParamMap,{requireSync:true});private readonly notes=inject(NotesService);private readonly curation=inject(CurationService);
  protected readonly payload=computed(()=>parseShare(this.params()));protected readonly saved=linkedSignal(()=>{this.payload();return '';});protected readonly error=linkedSignal(()=>{this.payload();return '';});protected readonly busy=signal(false);
  protected async save(target:'hub'|'inbox'){const item=this.payload();if(!item||this.busy()||this.saved())return;this.busy.set(true);this.error.set('');const finish=this.actions.begin(target==='hub'?'Guardando enlace…':'Creando nota en Inbox…');try{
    let message='';if(target==='hub'){const result=await this.curation.add(item.url,item);if(result)message=result.duplicate?'El enlace ya está en Inspiración.':'Enlace guardado en Inspiración.';}
    else {const text=item.text.replace(/[\\`*_{}\[\]<>#!|~]/g,'\\$&');if(await this.notes.create(item.title,[`<${item.url}>`,text].filter(Boolean).join('\n\n'),'Inbox'))message='Nota guardada en Inbox.';}
    if(item===this.payload()){this.saved.set(message);if(message)this.feedback.notify(message);else this.error.set('No se pudo guardar.');}
  }finally{this.busy.set(false);finish();}}
}