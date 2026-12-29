import { inject, Injectable } from '@angular/core';
import { addDays,addMonths,addWeeks,eachDayOfInterval,endOfMonth,endOfWeek,format,isValid,parseISO,startOfMonth,startOfWeek } from 'date-fns';
import { Id, newPiece, now, PipelineItem, Stage } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';

export { stageNames } from '../../core/models/vault';
export const civil=(date:Date)=>format(date,'yyyy-MM-dd');
export function validDay(value:string){if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=parseISO(value);return isValid(date)&&civil(date)===value;}
export function daysFor(cursor:string,view:'month'|'week'):string[]{const date=parseISO(cursor),week={weekStartsOn:1 as const};const start=startOfWeek(view==='month'?startOfMonth(date):date,week),end=view==='month'?endOfWeek(endOfMonth(date),week):addDays(start,6);return eachDayOfInterval({start,end}).map(civil);}
export const stepDate=(cursor:string,view:'month'|'week',step:number)=>civil((view==='month'?addMonths:addWeeks)(parseISO(cursor),step));
export function progress(item:PipelineItem){const total=item.checklist.length,done=item.checklist.filter(task=>task.done).length;return {total,done,percent:total?Math.round(done*100/total):0};}
export function movePiece(items:readonly PipelineItem[],id:Id<'piece'>,to:Stage,position:number):readonly PipelineItem[]{
  const source=items.find(item=>item.id===id);if(!source)return items;const ordered=(stage:Stage)=>items.filter(item=>item.stage===stage&&item.id!==id).sort((left,right)=>left.position-right.position);
  const target=ordered(to);target.splice(Math.max(0,Math.min(target.length,position)),0,{...source,stage:to,...(source.stage!=='published'&&to==='published'?{publishedAt:now()}:{})});
  const affected=new Map([...target.map((item,index)=>({...item,position:index})),...(source.stage===to?[]:ordered(source.stage).map((item,index)=>({...item,position:index})))].map(item=>[item.id,item]));
  return items.map(item=>{const result=affected.get(item.id);return result&&(result.stage!==item.stage||result.position!==item.position)?{...result,updatedAt:now()}:item;});
}
@Injectable({ providedIn: 'root' })
export class EditorialService {
  private readonly sync = inject(VaultSyncService);
  async add(title: string) {
    const name = title.trim();
    if (!name) return null;
    const piece = newPiece(name, 'idea', 0);
    const result = await this.sync.edit((v) => ({
      ...v,
      pipeline: [
        ...v.pipeline,
        { ...piece, position: v.pipeline.filter((item) => item.stage === 'idea').length },
      ],
    }));
    return result.ok ? piece.id : null;
  }
  patch(
    id: Id<'piece'>,
    change: Partial<
      Pick<PipelineItem, 'title' | 'description' | 'scheduledFor' | 'noteId' | 'inspirationId' | 'checklist'>
    >,
  ) {
    return this.sync.edit((v) => ({
      ...v,
      pipeline: v.pipeline.map((item) => (item.id === id ? { ...item, ...change, updatedAt: now() } : item)),
    }));
  }
  move(id: Id<'piece'>, stage: Stage, index = Number.MAX_SAFE_INTEGER) {
    return this.sync.edit((v) => ({ ...v, pipeline: movePiece(v.pipeline, id, stage, index) }));
  }
  remove(id:Id<'piece'>){return this.sync.edit(vault=>({...vault,pipeline:withoutPiece(vault.pipeline,id)}));}
}

export function withoutPiece(items: readonly PipelineItem[], id: Id<'piece'>): readonly PipelineItem[] {
  const removed = items.find((item) => item.id === id);
  if (!removed) return items;
  const time = now();
  return items
    .filter((item) => item.id !== id)
    .map((item) =>
      item.stage === removed.stage && item.position > removed.position
        ? { ...item, position: item.position - 1, updatedAt: time }
        : item,
    );
}