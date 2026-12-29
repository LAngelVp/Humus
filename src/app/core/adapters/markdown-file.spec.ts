import { diskOf, emptyVault, newNote, snapshotSchema } from '../models/vault';
import { fromFiles, readNote, writeNote } from './markdown-file';

describe('formato de bóveda v1', () => {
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