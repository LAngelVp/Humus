import { diskOf, emptyVault, newNote, snapshotSchema,uid } from '../models/vault';
import { fromFiles, readNote, writeNote,readShots,withShots } from './markdown-file';

describe('formato de bóveda v1', () => {
  it('mantiene tomas en el YAML, conserva el cuerpo y rechaza modificar estructuras ajenas',()=>{const note=readNote('Ideas/A.md','---\nexterno: azul # conservar\n---\nGuion\r\n'),shot={id:uid<'shot'>(),text:'Plano general',done:true};expect(readShots(note)).toEqual([]);const raw=writeNote(withShots(note,[shot])),loaded=readNote(note.path,raw);expect(raw).toContain('externo: azul # conservar');expect(loaded.markdown).toBe(note.markdown);expect(loaded.id).toBe(note.id);expect(readShots(loaded)).toEqual([shot]);expect(writeNote(withShots(loaded,[]))).not.toContain('cv-b-roll');const foreign=readNote(note.path,'---\ncv-b-roll: externo\n---\nTexto');expect(readShots(foreign)).toBeNull();expect(()=>withShots(foreign,[shot])).toThrow();});
  it('conserva YAML desconocido, comentarios, cuerpo y el ID del índice', () => {
    const source = '---\r\ncolor: azul # extensión\r\ntags: [luz]\r\n---\r\n## [[Foco]]\r\n';
    const note = readNote('Inbox/Luz.md',source), modified = writeNote({...note,markdown:'Nuevo texto'});
    expect(modified).toContain('color: azul # extensión'); expect(readNote(note.path,modified).id).toBe(note.id);
    expect(note.markdown).toBe('## [[Foco]]\r\n');
    const vault = {...emptyVault(),notes:[note]};
    expect(fromFiles(new Map([[note.path,source],['hub-config.json',JSON.stringify(diskOf(vault))]]),emptyVault()).notes[0].id).toBe(note.id);
  });
  it('rechaza rutas peligrosas, colisiones y fechas imposibles', () => {
    const vault = emptyVault(), note = newNote('Ideas/Luz.md','Luz');
    for (const path of ['../Luz.md','Ideas/CON.md','C:/Luz.md','.obsidian/Luz.md']) expect(snapshotSchema.safeParse({...vault,notes:[{...note,path}]}).success).toBe(false);
    expect(snapshotSchema.safeParse({...vault,notes:[note,{...note,path:'ideas/luz.md'}]}).success).toBe(false);
    expect(snapshotSchema.safeParse({...vault,notes:[{...note,createdAt:'sin fecha'}]}).success).toBe(false);
  });
});