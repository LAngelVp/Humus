import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Preview, SyncCode, SyncResult, VaultSyncService } from '../../core/services/vault-sync.service';
import { githubMessages } from '../../core/models/github-sync';

export const syncMessages: Record<SyncCode,string> = {...githubMessages,cancelled:'Operación cancelada.', 'not-ready':'Bóveda no disponible.',unavailable:'Esta operación necesita una carpeta vinculada y un navegador compatible.', permission:'No hay permiso. Puedes editar en local y volver a vincular la carpeta.',quota:'No hay espacio en el navegador. Exporta una copia del borrador.', 'invalid-data':'El archivo o sus referencias no son válidos.', 'unsupported-version':'Versión de bóveda no compatible.', 'stale-revision':'La bóveda cambió. Actualiza y revisa antes de guardar.',conflict:'Hay versiones distintas. Revisa antes de reemplazar.',io:'No se pudo completar la escritura o lectura.'};

@Component({selector:'cv-sync-panel',changeDetection:ChangeDetectionStrategy.OnPush,template:`
  <h3 id="local-sync-heading" tabindex="-1">Carpeta y respaldo</h3>
  @if(sync.state().backend!=='github'){<p role="status">{{sync.label()}}</p>@if(sync.state().issue; as issue){<p>{{messages[issue.code]}} {{issue.path}}</p>}}
  <div class="actions"><button (click)="choose()" [disabled]="sync.state().permission==='unavailable'">Vincular carpeta</button>
  @if(sync.state().backend==='folder'){<button (click)="result(sync.refresh())">Actualizar carpeta</button><button (click)="disconnect()">Desvincular</button>}
  <button (click)="download()">Exportar respaldo</button><label>Importar JSON<input type="file" accept="application/json,.json" (change)="importFile($event)"></label></div>
  @if(preview(); as item){<div class="review"><strong>{{item.kind==='backup'?'Restaurar respaldo':item.kind==='empty-folder'?'Inicializar carpeta vacía':'Abrir carpeta'}}</strong>
    <p>{{item.counts.notes}} notas · {{item.counts.links}} enlaces · {{item.counts.hooks}} recursos · {{item.counts.pipeline}} piezas · {{item.counts.collections}} colecciones @if(bytes()){ · {{bytes()}} bytes }</p>
    @if(item.kind!=='empty-folder'){<p>Al confirmar se sustituye la vista local. Puedes exportarla antes.</p>}
    <div class="actions"><button (click)="confirm(item)">Confirmar</button><button (click)="cancel()">Cancelar</button></div></div>}
  @if(sync.state().backend!=='github'){@for(conflict of sync.state().conflicts;track conflict.id){<div class="review"><b>{{conflict.path}}</b>
    @if(conflict.kind==='identity'){<p>Identidad ambigua. Corrige la carpeta y actualiza.</p>}@else{@if(sync.moveRequiresReview(conflict.path)){<p>Movimiento pendiente. Conserva la versión local o revisa ambas rutas en la carpeta antes de actualizar.</p>}<div class="actions"><button [disabled]="sync.moveRequiresReview(conflict.path)" (click)="result(sync.resolveConflict(conflict.id,'use-folder'))">Usar carpeta</button><button (click)="result(sync.resolveConflict(conflict.id,'keep-local'))">Conservar local</button></div>}</div>}}
  <p aria-live="polite">{{message()}}</p>`,styles:`h3{font:550 17px var(--font-display)}p{font-size:13px;color:var(--text-secondary);margin:7px 0}.actions{display:flex;flex-wrap:wrap;gap:6px}.actions button,label{border:1px solid var(--line);border-radius:5px;padding:8px;font-size:13px;min-height:44px;display:inline-flex;align-items:center}label{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;width:100%}input{min-width:0;width:100%;max-width:100%}button:disabled{opacity:.55}.review{margin-top:12px;border-left:2px solid var(--accent-secondary);padding-left:12px;overflow-wrap:anywhere}`})
export class SyncPanel {
  protected readonly sync=inject(VaultSyncService);protected readonly preview=signal<Preview|null>(null);protected readonly message=signal('');protected readonly bytes=signal(0);protected readonly messages=syncMessages;
  protected async choose(){this.bytes.set(0);this.show(await this.sync.previewFolder());}
  protected async importFile(event:Event){const input=event.currentTarget as HTMLInputElement,file=input.files?.[0];input.value='';if(file){this.bytes.set(file.size);this.show(await this.sync.previewImport(file));}}
  private show(result:SyncResult<Preview>){this.preview.set(result.ok?result.value:null);this.message.set(result.ok?'':syncMessages[result.error.code]);}
  protected async result(work:Promise<SyncResult>){const result=await work;this.message.set(result.ok?'Operación completada.':syncMessages[result.error.code]);}
  protected confirm(item:Preview){this.preview.set(null);void this.result(item.kind==='backup'?this.sync.confirmImport(item.token):this.sync.connectFolder(item.token,item.kind==='empty-folder'?'seed-empty':'open'));}
  protected cancel(){this.preview.set(null);this.sync.cancelPreview();this.message.set('Operación cancelada.');}
  protected disconnect(){if(!this.sync.state().pendingPaths.length||window.confirm('Quedan archivos pendientes. ¿Desvincular sin eliminarlos?'))void this.result(this.sync.disconnectFolder());}
  download(){const backup=this.sync.exportBackup();if(!backup.ok){this.message.set(syncMessages[backup.error.code]);return;}const url=URL.createObjectURL(backup.value),anchor=document.createElement('a');anchor.href=url;anchor.download='humus-inspiration.json';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}