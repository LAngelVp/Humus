import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Id, Note, now } from '../../core/models/vault';
import { Backlink, duration, MarkdownParserService, parentOf, wikiFilePath } from '../../core/services/markdown-parser.service';
import { NotesService,templates } from '../../core/services/notes.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { PageHead } from '../../shared/ui/feature-page';
import { Reader } from './reader';

@Component({imports:[PageHead,RouterLink,Reader],changeDetection:ChangeDetectionStrategy.OnPush,templateUrl:'./editor.html'})
export class Editor {
  protected readonly sync=inject(VaultSyncService);private readonly route=inject(ActivatedRoute);private readonly router=inject(Router);private readonly notes=inject(NotesService);private readonly parser=inject(MarkdownParserService);
  private readonly params=toSignal(this.route.paramMap,{requireSync:true});protected readonly note=computed(()=>this.sync.snapshot().notes.find(item=>item.id===this.params().get('id')));
  protected readonly body=signal('');protected readonly title=signal('');protected readonly tags=signal('');protected readonly dirty=signal(false);protected readonly message=signal('');protected readonly choices=signal<readonly Id<'note'>[]>([]);
  protected readonly mode=computed(()=>this.sync.snapshot().config.editorView);protected readonly views=[['editor','Editor'],['split','Dividido'],['preview','Vista Previa']] as const;protected readonly templates=templates;
  protected readonly parsed=computed(()=>this.parser.parse(this.body()));protected readonly time=duration;protected readonly backlinks=computed(()=>{const note=this.note();return note?this.parser.backlinks(note.id,this.sync.snapshot()):[];});
  protected readonly folderOf=parentOf;
  protected readonly reader=viewChild.required(Reader);private original?:Note;private revision=0;private timer?:ReturnType<typeof setTimeout>;private saving?:Promise<boolean>;
  constructor(){effect(()=>{const note=this.note(),rev=this.sync.state().revision;untracked(()=>{if(note&&(!this.dirty()||this.original?.id!==note.id))this.load(note,rev);});});inject(DestroyRef).onDestroy(()=>clearTimeout(this.timer));}
  private load(note:Note,rev:number){this.original=note;this.revision=rev;this.body.set(note.markdown);this.title.set(note.title);this.tags.set(note.tags.join(', '));this.dirty.set(false);}
  protected change(field:'body'|'title'|'tags',value:string){this[field].set(value);this.dirty.set(true);this.message.set('');clearTimeout(this.timer);this.timer=setTimeout(()=>void this.flush(),500);}
  async flush():Promise<boolean>{clearTimeout(this.timer);if(this.saving){if(!await this.saving)return false;return this.flush();}const original=this.original;if(!this.dirty()||!original)return true;
    const body=this.body(),title=this.title().trim(),tags=this.tags();if(!title){this.message.set('El título no puede estar vacío.');return false;}
    const current=this.sync.snapshot(),revision=this.revision;const persisted={...original,title,markdown:body,tags:[...new Set(tags.split(/[,\s]+/).map(tag=>tag.replace(/^#/, '')).filter(Boolean))],aliases:title!==original.title?[...new Set([...original.aliases,original.title])]:original.aliases,updatedAt:now()};
    this.saving=(async()=>{const result=await this.sync.save({...current,notes:current.notes.map(item=>item.id===original.id?persisted:item)},revision);
      if(!result.ok){this.message.set(result.error.code==='stale-revision'?'La nota cambió. Revisa antes de reemplazar.':'No se pudo guardar; se conserva el borrador.');return false;}
      this.original=this.sync.snapshot().notes.find(item=>item.id===original.id);this.revision=this.sync.state().revision;
      if(this.body()===body&&this.title().trim()===title&&this.tags()===tags)this.dirty.set(false);return true;})();try{return await this.saving;}finally{this.saving=undefined;}}
  protected async rebase(){await this.sync.refresh();const note=this.note();if(note&&window.confirm('¿Mantener el borrador y reemplazar la versión actual?')){this.original=note;this.revision=this.sync.state().revision;await this.flush();}}
  protected async setView(editorView:'editor'|'split'|'preview'){if(!await this.flush())return;await this.sync.edit(v=>({...v,config:{...v.config,editorView}}));}
  protected applyTemplate(body:string){if(!this.body()||window.confirm('¿Reemplazar el contenido actual por la plantilla?'))this.change('body',body);}
  protected async wiki(event:MouseEvent){const anchor=(event.target as Element).closest('a');const href=anchor?.getAttribute('href');if(!href?.startsWith('#wiki='))return;event.preventDefault();if(!await this.flush())return;
    const target=decodeURIComponent(href.slice(6)),result=this.parser.resolve({target,label:null},this.note()?.path??null,this.sync.snapshot().notes);this.choices.set([]);
    if(result.kind==='found')await this.open(result.id);else if(result.kind==='ambiguous')this.choices.set(result.candidates);else if(result.kind==='missing'){const path=wikiFilePath(target.includes('/')?target:`Inbox/${target}`,this.note()?.path??null);if(path){const id=await this.notes.create(target.split('/').at(-1)!.replace(/\.md$/i,''),'','Inbox',path);if(id)await this.open(id);}}else this.message.set('Destino de nota no válido.');}
  protected async open(id:Id<'note'>){if(await this.flush()){this.choices.set([]);await this.router.navigate(['/notas',id]);}}
  protected name(id:string){return this.sync.snapshot().notes.find(note=>note.id===id)?.title??this.sync.snapshot().pipeline.find(piece=>piece.id===id)?.title??'Sin título';}
  protected pathFor(id:Id<'note'>){return this.sync.snapshot().notes.find(note=>note.id===id)?.path;}
  protected async follow(link:Backlink){if(link.origin==='note')await this.open(link.id);else if(await this.flush())await this.router.navigate(['/pipeline'],{queryParams:{pieza:link.id}});}
}