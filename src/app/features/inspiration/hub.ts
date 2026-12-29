import { ChangeDetectionStrategy,Component,computed,effect,inject,signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { Id, InspirationLink,Platform } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';
import { PageHead } from '../../shared/ui/feature-page';
import { classify,CurationService,platforms } from './curation';
import { LinkCard } from './link-card';

@Component({imports:[PageHead,LinkCard],changeDetection:ChangeDetectionStrategy.OnPush,templateUrl:'./hub.html',styles:`.link-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(245px,100%),1fr));gap:14px}.link-carousel{display:grid;grid-auto-flow:column;grid-auto-columns:min(340px,88%);gap:14px;overflow-x:auto;scroll-snap-type:x proximity;padding-bottom:8px}.link-carousel cv-link-card{scroll-snap-align:start}.selection{margin:22px 0;padding:16px 0;border-block:1px solid var(--line)}.collections{display:flex;gap:14px;flex-wrap:wrap}.collections label{min-height:44px;display:inline-flex;gap:6px;align-items:center}`})
export class Hub {
  protected readonly sync=inject(VaultSyncService);protected readonly service=inject(CurationService);private readonly route=inject(ActivatedRoute);
  protected readonly raw=signal('');protected readonly detected=computed(()=>classify(this.raw()));protected readonly platform=signal('');protected readonly collection=signal('');protected readonly favorites=signal(false);protected readonly message=signal('');
  protected readonly names=platforms;protected readonly platforms=Object.keys(platforms) as Platform[];protected readonly selectedId=signal<string|null>(this.route.snapshot.queryParamMap.get('enlace'));
  private readonly params=toSignal(this.route.queryParamMap,{requireSync:true});
  constructor(){effect(()=>{const id=this.params().get('enlace');if(id)this.selectedId.set(id);});}
  protected readonly selected=computed(()=>this.sync.snapshot().links.filter(item=>item.id===this.selectedId()));protected readonly view=computed(()=>this.sync.snapshot().config.inspirationView);
  protected readonly filtered=computed(()=>this.sync.snapshot().links.filter(item=>(!this.platform()||item.platform===this.platform())&&(!this.collection()||item.collectionIds.some(id=>id===this.collection()))&&(!this.favorites()||item.favorite)));
  protected async add(){const result=await this.service.add(this.raw());if(!result){this.message.set('No se pudo guardar la URL.');return;}this.selectedId.set(result.id);this.raw.set('');this.message.set(result.duplicate?'Ya existe. Ficha abierta.':'Enlace guardado.');}
  protected setView(inspirationView:'bento'|'carousel'){void this.sync.edit(v=>({...v,config:{...v.config,inspirationView}}));}
  protected membership(item:InspirationLink,id:Id<'collection'>){void this.service.update(item.id,{collectionIds:item.collectionIds.includes(id)?item.collectionIds.filter(key=>key!==id):[...item.collectionIds,id]});}
  protected async save(item:InspirationLink,title:string,adaptationNotes:string){if(!title.trim())return;const result=await this.service.update(item.id,{title:title.trim(),adaptationNotes});this.message.set(result.ok?'Ficha guardada.':'No guardado.');}
  protected async remove(item:InspirationLink){if(window.confirm('¿Eliminar este enlace y desvincularlo de sus piezas?')){await this.service.remove(item.id);this.selectedId.set(null);}}
  protected step(container:HTMLElement,delta:number){container.scrollBy({left:delta*container.clientWidth*.8,behavior:'instant'});}
}