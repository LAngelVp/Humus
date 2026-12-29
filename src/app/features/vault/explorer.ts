import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { pathKey } from '../../core/models/vault';
import { MarkdownParserService,parentOf } from '../../core/services/markdown-parser.service';
import { NotesService,templates } from '../../core/services/notes.service';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { PageHead } from '../../shared/ui/feature-page';

@Component({imports:[PageHead,RouterLink],changeDetection:ChangeDetectionStrategy.OnPush,template:`<main class="feature-page"><cv-page-head section="Escritura"/><div class="feature-title"><div><small class="eyebrow">BÓVEDA / 01</small><h1>Bóveda de ideas</h1></div><a class="secondary" routerLink="/grafo">Ver grafo</a></div>
  <div class="workbar"><label>Buscar notas<input #search type="search" [value]="query()" (input)="query.set(search.value)"></label><label>Carpeta<select #folders [value]="folder()" (change)="folder.set(folders.value)"><option value="">Todas</option>@for(name of directories();track name){<option [value]="name">{{name || 'Raíz'}}</option>}</select></label><label>Etiqueta<select #tags [value]="tag()" (change)="tag.set(tags.value)"><option value="">Todas</option>@for(name of allTags();track name){<option [value]="name">#{{name}}</option>}</select></label></div>
  <div class="workbar"><strong>Nueva nota</strong>@for(template of templates;track template.label){<button class="secondary" (click)="create(template)">{{template.label}}</button>}</div>
  <ul class="record-list">@for(row of filtered();track row.note.id){<li><a [routerLink]="['/notas',row.note.id]"><strong>{{row.note.title}}</strong><small>{{row.note.path}}</small></a><span>{{row.tags.join(' · ')}}</span></li>}@empty{<li>No hay notas que coincidan.</li>}</ul></main>`})
export class Explorer {
  private readonly sync=inject(VaultSyncService);private readonly notes=inject(NotesService);private readonly parser=inject(MarkdownParserService);private readonly router=inject(Router);
  protected readonly templates=templates;protected readonly query=signal('');protected readonly folder=signal('');protected readonly tag=signal('');
  private readonly rows=computed(()=>this.sync.snapshot().notes.map(note=>({note,folder:parentOf(note.path),tags:[...new Set([...note.tags,...this.parser.parse(note.markdown).tags].map(pathKey))]})));
  protected readonly directories=computed(()=>[...new Set(['Guiones','Ideas','Estrategia','Inbox',...this.rows().map(row=>row.folder).filter(Boolean)])]);
  protected readonly allTags=computed(()=>[...new Set(this.rows().flatMap(row=>row.tags))].sort());
  protected readonly filtered=computed(()=>this.rows().filter(({note,folder,tags})=>(!this.folder()||folder===this.folder())&&(!this.tag()||tags.includes(this.tag()))&&pathKey([note.title,...note.aliases,note.markdown].join(' ')).includes(pathKey(this.query().trim()))));
  protected async create(template:typeof templates[number]){const id=await this.notes.create(template.body?template.label:'Sin título',template.body,this.folder()||'Inbox');if(id)await this.router.navigate(['/notas',id]);}
}