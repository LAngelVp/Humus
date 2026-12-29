import { vi } from 'vitest';
import { newPiece, now, PipelineItem,uid } from '../../core/models/vault';
import {classify} from '../inspiration/curation';
import {parseShare} from '../inspiration/share';
import { ClipboardService } from '../resources/clipboard.service';
import {daysFor,movePiece,progress,stepDate,validDay,withoutPiece} from './editorial.service';

describe('curación y editorial',()=>{
  it('interpreta title/text/url y rechaza destinos inválidos o con credenciales',()=>{
    expect(parseShare(new URLSearchParams({text:'Ver https://x.com/estudio/status/7',title:'Guion'}))).toMatchObject({title:'Guion',text:'Ver',platform:'X / Twitter'});
    for(const url of ['javascript:alert(1)','https://user@example.com','/notas','https://foo bar'])expect(parseShare(new URLSearchParams({url,text:'https://example.org'}))).toBeNull();
    for(const url of ['https://youtu.be/123','https://www.tiktok.com/video/1','https://www.instagram.com/p/1'])expect(parseShare(new URLSearchParams({url}))?.url).toBe(url);
  });
  it('elimina una pieza y cierra únicamente el hueco de su columna', () => {
    const head = newPiece('Primera', 'idea', 0),
      middle = newPiece('Segunda', 'idea', 1),
      tail = newPiece('Tercera', 'idea', 2),
      other = newPiece('En guion', 'script', 0);
    const next = withoutPiece([tail, other, head, middle], middle.id);
    expect(next.map((item) => [item.id, item.position])).toEqual([
      [tail.id, 1],
      [other.id, 0],
      [head.id, 0],
    ]);
    expect(next[1]).toBe(other);
    expect(next[2]).toBe(head);
  });
  it('detecta hosts reales, conserva parámetros de contenido y deduplica las variantes de vídeo',()=>{
    const video='dQw4w9WgXcQ',refs=[`https://youtube.com/watch?v=${video}`,`https://youtu.be/${video}?si=test`,`https://www.youtube.com/shorts/${video}`];for(const url of refs){const link=classify(url)!;expect(link.key).toBe('youtube:'+video);expect(link.thumbs).toHaveLength(2);expect(link.embed).toBe('https://www.youtube-nocookie.com/embed/'+video);}
    for(const [url,platform]of [['https://www.tiktok.com/@studio/video/123','tiktok'],['https://x.com/studio/status/123','x'],['https://twitter.com/studio/status/123','x'],['https://www.facebook.com/studio/posts/123','facebook'],['https://www.instagram.com/p/cv123/','instagram'],['https://example.org/youtube.com','web']])expect(classify(url)?.platform).toBe(platform);
    expect(classify('https://example.org/ref?id=42&utm_source=feed#paso')?.url).toBe('https://example.org/ref?id=42#paso');expect(classify('https://user@example.org')).toBeNull();expect(classify('nota sin URL')).toBeNull();expect(classify('https://vm.tiktok.com/corto')?.embed).toBeNull();
  });
  it('reordena solo las columnas implicadas, conserva vínculos y no publica por completar',()=>{
    const make=(position:number):PipelineItem=>({id:uid<'piece'>(),stage:'idea',title:'Pieza',description:'',position,scheduledFor:'2027-03-31',noteId:uid<'note'>(),inspirationId:uid<'link'>(),createdAt:now(),updatedAt:now(),checklist:[]});const first=make(0),second=make(1);const result=movePiece([first,second],first.id,'script',0);expect(result[0]).toMatchObject({stage:'script',id:first.id,noteId:first.noteId,inspirationId:first.inspirationId,position:0});expect(result[1].position).toBe(0);expect(movePiece([first,second],second.id,'idea',0)[0].position).toBe(1);expect(progress(first).percent).toBe(0);expect(progress({...first,checklist:[true,true,false].map(done=>({id:uid<'check'>(),text:'Revisar',done}))}).percent).toBe(67);
  });
  it('calcula semanas de lunes a domingo y cruces de mes como fechas civiles',()=>{expect(validDay('2027-02-29')).toBe(false);expect(daysFor('2027-04-01','week')).toEqual(['2027-03-29','2027-03-30','2027-03-31','2027-04-01','2027-04-02','2027-04-03','2027-04-04']);expect(daysFor('2027-04-01','month')).toContain('2027-03-31');expect(stepDate('2027-03-31','month',1)).toBe('2027-04-30');});
  it('copia el contenido exacto y no anuncia éxito ante denegación',async()=>{const copy=vi.fn().mockResolvedValue(undefined);vi.stubGlobal('navigator',{clipboard:{writeText:copy}});try{const service=new ClipboardService();expect(await service.copy('A\nB')).toBe(true);expect(copy).toHaveBeenCalledWith('A\nB');copy.mockRejectedValue(Error());expect(await service.copy('A')).toBe(false);}finally{vi.unstubAllGlobals();}});
});