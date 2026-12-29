import { Injectable } from '@angular/core';
import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import { Id, MarkdownPath, Note, pathKey, validPath, VaultSnapshot } from '../models/vault';

export interface WikiRef { readonly target:string; readonly label:string|null; }
export type WikiResolution = {kind:'found';id:Id<'note'>}|{kind:'ambiguous';candidates:Id<'note'>[]}|{kind:'missing'|'invalid'};
export type Backlink = {origin:'note';id:Id<'note'>}|{origin:'pipeline';id:Id<'piece'>};
export interface ParsedMarkdown {html:string;wikilinks:readonly WikiRef[];tags:readonly string[];wordCount:number;spokenSeconds:number;}
export const parentOf = (path:string) => path.slice(0,Math.max(0,path.lastIndexOf('/')));
export const asPath = (name:string) => name.endsWith('.md')?name:`${name}.md`;
export const duration = (seconds:number) => `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;

@Injectable({providedIn:'root'})
export class MarkdownParserService {
  private readonly md=new MarkdownIt({html:false,linkify:false});
  private readonly words=new Intl.Segmenter('es',{granularity:'word'});
  constructor(){
    this.md.inline.ruler.before('link','cv_wiki',(state,silent)=>{
      if(!state.src.startsWith('[[',state.pos))return false;
      const end=state.src.indexOf(']]',state.pos+2);if(end<0||end+2>state.posMax)return false;
      const inside=state.src.slice(state.pos+2,end);if(/[\r\n\[\]]/.test(inside))return false;
      const separator=inside.indexOf('|'),target=(separator<0?inside:inside.slice(0,separator)).trim();if(!target)return false;
      if(!silent){const token=state.push('cv_wiki','',0);token.attrSet('target',target);token.content=separator<0?'':inside.slice(separator+1).trim();}
      state.pos=end+2;return true;
    });
    this.md.renderer.rules['cv_wiki']=(tokens,index)=>{const token=tokens[index],target=String(token.attrGet('target'));return `<a class="wikilink" href="#wiki=${encodeURIComponent(target)}">${this.md.utils.escapeHtml(token.content||target)}</a>`;};
  }
  parse(source:string):ParsedMarkdown {
    const tokens=this.md.parse(source,{}),wikilinks:WikiRef[]=[],tags=new Set<string>(),segments:string[]=[];
    for(const block of tokens){if(block.type!=='inline')continue;
      for(const token of block.children??[]){
        if(token.type==='cv_wiki'){const target=String(token.attrGet('target'));wikilinks.push({target,label:token.content||null});segments.push(token.content||target);}
        else if(token.type==='text'){segments.push(token.content);for(const match of token.content.matchAll(/(?:^|[^\p{L}\p{N}_/])#([\p{L}\p{N}_-]+)/gu))tags.add(pathKey(match[1]));}
        else if(token.type==='code_inline'||token.type==='image')segments.push(token.content);
      }
    }
    const wordCount=[...this.words.segment(segments.join(' '))].filter(word=>word.isWordLike).length;
    return {html:DOMPurify.sanitize(this.md.renderer.render(tokens,this.md.options,{}),{USE_PROFILES:{html:true}}),wikilinks,tags:[...tags],wordCount,spokenSeconds:Math.ceil(wordCount*60/140)};
  }
  resolve(ref:WikiRef,from:MarkdownPath|null,notes:readonly Note[]):WikiResolution {
    const target=ref.target.trim(),path=asPath(target);if(!validPath(path))return {kind:'invalid'};
    const key=pathKey(target.replace(/\.md$/i,''));
    const named=notes.filter(note=>[note.path.split('/').at(-1)!.slice(0,-3),note.title,...note.aliases].some(value=>pathKey(value)===key));
    const nearby=from?named.filter(note=>pathKey(parentOf(note.path))===pathKey(parentOf(from))):[];
    const choices=target.includes('/')?notes.filter(note=>pathKey(note.path)===pathKey(path)):nearby.length?nearby:named;
    return choices.length===1?{kind:'found',id:choices[0].id}:choices.length?{kind:'ambiguous',candidates:choices.map(note=>note.id)}:{kind:'missing'};
  }
  backlinks(noteId:Id<'note'>,vault:VaultSnapshot):Backlink[]{
    const mentions=(text:string,path:MarkdownPath|null)=>this.parse(text).wikilinks.some(ref=>{const dest=this.resolve(ref,path,vault.notes);return dest.kind==='found'&&dest.id===noteId;});
    return [...vault.notes.filter(note=>note.id!==noteId&&mentions(note.markdown,note.path)).map(note=>({origin:'note' as const,id:note.id})),...vault.pipeline.filter(item=>item.noteId===noteId||mentions(item.title+'\n'+item.description,null)).map(item=>({origin:'pipeline' as const,id:item.id}))];
  }
}