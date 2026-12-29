import { computed, inject, Injectable } from '@angular/core';
import { Id, MarkdownPath, newNote, newPiece, Note, pathKey, validPath, VaultSnapshot } from '../models/vault';
import { VaultSyncService } from './vault-sync.service';

export const templates = [
  {label:'Nota en blanco',body:''}, {label:'Guion Short/TikTok',body:'## Hook\n\n\n## Desarrollo\n\n\n## Cierre\n'},
  {label:'Video YouTube',body:'## Apertura\n\n\n## Bloques\n\n\n## CTA\n'}, {label:'Hilo de X',body:'## Apertura\n\n\n## Entradas\n\n1. \n2. \n'},
] as const;
export function metrics(vault:VaultSnapshot){return {notes:vault.notes.length,links:vault.links.length,production:vault.pipeline.filter(item=>item.stage==='script'||item.stage==='recording').length,sprints:new Set(vault.pomodoro.completedFocusIds).size};}
const variants=[['short-1','Short/Reel 1','Abre con la pregunta central del guion y una respuesta en un plano.'],['short-2','Short/Reel 2','Convierte un ejemplo del guion en una demostración breve.'],['short-3','Short/Reel 3','Resume la conclusión y termina con una llamada a la acción.'],['thread','Hilo de X','Divide el argumento en una apertura, tres ideas y un cierre.']] as const;
export function derivePieces(vault:VaultSnapshot,id:Id<'note'>):VaultSnapshot{const note=vault.notes.find(item=>item.id===id);if(!note)throw Error('La nota ya no existe.');const existing=new Set(vault.pipeline.filter(item=>item.noteId===id).map(item=>item.derivedKind));let position=vault.pipeline.filter(item=>item.stage==='idea').length;
  const added=variants.filter(([kind])=>!existing.has(kind)).map(([derivedKind,label,description])=>({...newPiece(`${note.title} · ${label}`,'idea',position++,id),derivedKind,description}));return added.length?{...vault,pipeline:[...vault.pipeline,...added]}:vault;}
@Injectable({providedIn:'root'})
export class NotesService {
  private readonly sync=inject(VaultSyncService);
  readonly metrics=computed(()=>metrics(this.sync.snapshot()));
  async create(title='Sin título',body='',folder='Inbox',exactPath?:MarkdownPath):Promise<Id<'note'>|null>{
    let result:Note|undefined;
    await this.sync.edit(vault=>{
      if(exactPath){const existing=vault.notes.find(note=>pathKey(note.path)===pathKey(exactPath));if(existing){result=existing;return vault;}}
      let stem=title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/^[.]+|[. ]+$/g,'')||'Nota';
      const file=(name:string)=>`${folder?folder+'/':''}${name}.md`;
      if(!validPath(file(stem)))stem='Nota';let path=exactPath??file(stem);let suffix=1;
      const occupied=(candidate:string)=>vault.notes.some(note=>pathKey(note.path)===pathKey(candidate)||pathKey(note.path).startsWith(pathKey(candidate)+'/'))||Object.keys(vault.folderMeta??{}).some(dir=>pathKey(dir)===pathKey(candidate)||pathKey(dir).startsWith(pathKey(candidate)+'/'));
      while(!exactPath&&occupied(path))path=file(`${stem} ${++suffix}`);
      if(!validPath(path))return vault;result=newNote(path,title.trim()||'Sin título',body);return {...vault,notes:[...vault.notes,result]};
    });return result&&this.sync.snapshot().notes.some(note=>note.id===result!.id)?result.id:null;
  }
}