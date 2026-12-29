import { emptyVault, newNote, now, uid } from '../../core/models/vault';
import { MarkdownParserService } from '../../core/services/markdown-parser.service';
import { metrics } from '../../core/services/notes.service';
import { PrompterClock } from './prompter-clock';
import {requestPrompter} from './floating-prompter';

describe('bóveda y lectura',()=>{
  it('prefiere Document PiP y solo cae a popup o modal si falla la adquisición',async()=>{const child={closed:false,opener:{}} as unknown as Window,open=vi.fn<Window['open']>().mockReturnValue(child),requestWindow=vi.fn().mockResolvedValue(child);expect(await requestPrompter({open,documentPictureInPicture:{requestWindow}})).toBe(child);expect(open).not.toHaveBeenCalled();expect(requestWindow).toHaveBeenCalledWith({width:540,height:420});requestWindow.mockRejectedValue(Error('No disponible'));expect(await requestPrompter({open,documentPictureInPicture:{requestWindow}})).toBe(child);expect(child.opener).toBeNull();open.mockReturnValue(null);expect(await requestPrompter({open})).toBeNull();});
  const parser=new MarkdownParserService();
  it('solo indexa enlaces reales y cuenta palabras visibles',()=>{
    const parsed=parser.parse('[[Luz|La luz]] #Sol `[[ejemplo]]` \\[[literal]]\n\n```md\n[[omitido]]\n```');expect(parsed.wikilinks).toEqual([{target:'Luz',label:'La luz'}]);expect(parsed.tags).toEqual(['sol']);expect(parsed.html).toContain('#wiki=Luz');expect(parser.parse('<b>literal</b>').html).not.toContain('<b>');expect(parser.parse('[Una luz](https://example.org/ref)').wordCount).toBe(2);expect(parser.parse('').spokenSeconds).toBe(0);expect(parser.parse('voz '.repeat(280)).spokenSeconds).toBe(120);
  });
  it('resuelve ruta, directorio y alias sin inventar destinos',()=>{
    const first={...newNote('Ideas/Luz.md','Luz'),aliases:['Brillo']},second=newNote('Guiones/Luz.md','Luz'),notes=[first,second];const resolve=(target:string,from:null|'Ideas/Otra.md'=null)=>parser.resolve({target,label:null},from,notes);
    expect(resolve('luz','Ideas/Otra.md')).toEqual({kind:'found',id:first.id});expect(resolve('Guiones/luz')).toEqual({kind:'found',id:second.id});expect(resolve('BRILLO').kind).toBe('found');expect(resolve('Luz').kind).toBe('ambiguous');expect(resolve('../Luz').kind).toBe('invalid');expect(resolve('Nueva').kind).toBe('missing');
  });
  it('deduplica backlinks de nota y pieza y proyecta solo producción y sprints',()=>{
    const vault=emptyVault(),note=newNote('Ideas/Luz.md','Luz'),other=newNote('Ideas/Serie.md','Serie','[[Luz]] [[Luz]]');const time=now();
    const pipeline=(['idea','script','recording','published'] as const).map(stage=>({id:uid<'piece'>(),title:stage,description:stage==='idea'?'[[Luz]]':'',noteId:stage==='idea'?note.id:null,inspirationId:null,checklist:[],stage,position:0,scheduledFor:null,createdAt:time,updatedAt:time}));
    const full={...vault,notes:[note,other],links:[{id:uid<'link'>(),url:'https://example.org',platform:'web' as const,title:'R',adaptationNotes:'',collectionIds:[],favorite:false,createdAt:time,updatedAt:time}],pipeline,pomodoro:{...vault.pomodoro,completedFocusIds:[uid<'interval'>()]}};
    expect(parser.backlinks(note.id,full)).toEqual([{origin:'note',id:other.id},{origin:'pipeline',id:pipeline[0].id}]);expect(metrics(full)).toEqual({notes:2,links:1,production:2,sprints:1});
  });
  it('mueve 120 px en dos segundos a 30 y 120 Hz y cancela el frame al salir',()=>{
    for(const rate of [30,120]){let pending:FrameRequestCallback|undefined,total=0;const clock=new PrompterClock(callback=>{pending=callback;return 1;},()=>{pending=undefined;});
      clock.play(()=>60,step=>{total+=step;return true;},()=>{});for(let frame=0;frame<=rate*2;frame++)pending!(frame*1000/rate);expect(total).toBeCloseTo(120,4);clock.pause();expect(pending).toBeUndefined();}
  });
});