import { inject, Injectable } from '@angular/core';
import { Id, InspirationLink, isWebUrl, now, Platform, uid } from '../../core/models/vault';
import { VaultSyncService } from '../../core/services/vault-sync.service';

export const platforms:Record<Platform,string>={youtube:'YouTube',tiktok:'TikTok',x:'X / Twitter',facebook:'Facebook',instagram:'Instagram',web:'Web'};
export interface LinkPreview {url:string;key:string;domain:string;platform:Platform;embed:string|null;thumbs:string[];}
const hosts:Record<Exclude<Platform,'web'>,readonly string[]>={youtube:['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com','youtu.be'],tiktok:['tiktok.com','www.tiktok.com','m.tiktok.com','vm.tiktok.com','vt.tiktok.com'],x:['x.com','www.x.com','twitter.com','www.twitter.com','mobile.twitter.com'],facebook:['facebook.com','www.facebook.com','m.facebook.com','fb.watch'],instagram:['instagram.com','www.instagram.com']};
export function classify(input:string):LinkPreview|null {
  if(!isWebUrl(input.trim()))return null;const url=new URL(input.trim()),host=url.hostname.toLowerCase();
  const platform=(Object.keys(hosts) as (keyof typeof hosts)[]).find(key=>hosts[key].includes(host))??'web';
  for(const key of [...url.searchParams.keys()])if(/^utm_/i.test(key)||['gclid','fbclid'].includes(key)||(platform==='youtube'&&key==='si'))url.searchParams.delete(key);
  const preview:LinkPreview={url:url.href,key:url.href,domain:host,platform,embed:null,thumbs:[]};let match:RegExpMatchArray|null;
  if(platform==='youtube'){const video=host==='youtu.be'?url.pathname.split('/')[1]:url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)\/?$/)?.[1];
    if(video&&/^[\w-]{11}$/.test(video)){preview.key='youtube:'+video;preview.embed=`https://www.youtube-nocookie.com/embed/${video}`;preview.thumbs=['maxresdefault','hqdefault'].map(res=>`https://i.ytimg.com/vi/${video}/${res}.jpg`);}}
  if(platform==='tiktok'&&(match=url.pathname.match(/^\/@[^/]+\/video\/(\d+)\/?$/)))preview.embed=`https://www.tiktok.com/player/v1/${match[1]}`;
  if(platform==='instagram'&&(match=url.pathname.match(/^\/(p|reel)\/([\w-]+)\/?$/)))preview.embed=`https://www.instagram.com/${match[1]}/${match[2]}/embed/`;
  if(platform==='facebook'&&/^\/[^/]+\/(?:posts|videos)\/[\w-]+\/?$/.test(url.pathname))preview.embed=`https://www.facebook.com/plugins/${url.pathname.includes('/videos/')?'video':'post'}.php?href=${encodeURIComponent(url.href)}`;
  return preview;
}
@Injectable({ providedIn: 'root' })
export class CurationService {
  private readonly sync = inject(VaultSyncService);
  async add(raw: string, shared?: {title:string;text:string}) {
    const preview = classify(raw);
    if (!preview) return null;
    let id: Id<'link'> | null = null,
      duplicate = false;
    const result = await this.sync.edit((v) => {
      const found = v.links.find((item) => classify(item.url)?.key === preview.key);
      if (found) {
        id = found.id;
        duplicate = true;
        return v;
      }
      const time = now();
      id = uid<'link'>();
      return {
        ...v,
        links: [
          ...v.links,
          {
            id,
            createdAt: time,
            updatedAt: time,
            url: preview.url,
            platform: preview.platform,
            title: shared?.title || preview.domain,
            adaptationNotes: shared?.text ?? '',
            collectionIds: [],
            favorite: false,
          },
        ],
      };
    });
    return result.ok && id ? { id: id as Id<'link'>, duplicate } : null;
  }
  update(
    id: Id<'link'>,
    change: Partial<Pick<InspirationLink, 'title' | 'adaptationNotes' | 'favorite' | 'collectionIds'>>,
  ) {
    return this.sync.edit((v) => ({
      ...v,
      links: v.links.map((item) => (item.id === id ? { ...item, ...change, updatedAt: now() } : item)),
    }));
  }
  collection(name: string) {
    const title = name.trim();
    return this.sync.edit((v) =>
      !title || v.collections.some((group) => group.name.toLowerCase() === title.toLowerCase())
        ? v
        : {
            ...v,
            collections: [
              ...v.collections,
              { id: uid<'collection'>(), name: title, createdAt: now(), updatedAt: now() },
            ],
          },
    );
  }
  async renameCollection(id: Id<'collection'>, input: string) {
    const name = input.trim();
    if (!name) return false;
    let found = false;
    const result = await this.sync.edit((vault) => {
      if (
        !vault.collections.some((group) => group.id === id) ||
        vault.collections.some((group) => group.id !== id && group.name.toLowerCase() === name.toLowerCase())
      )
        return vault;
      found = true;
      return {
        ...vault,
        collections: vault.collections.map((group) =>
          group.id === id && group.name !== name ? { ...group, name, updatedAt: now() } : group,
        ),
      };
    });
    return found && result.ok;
  }
  removeCollection(id: Id<'collection'>) {
    return this.sync.edit((vault) => ({
      ...vault,
      collections: vault.collections.filter((group) => group.id !== id),
      links: vault.links.map((link) =>
        link.collectionIds.includes(id)
          ? { ...link, collectionIds: link.collectionIds.filter((key) => key !== id), updatedAt: now() }
          : link,
      ),
    }));
  }
  remove(id: Id<'link'>) {
    return this.sync.edit((v) => ({
      ...v,
      links: v.links.filter((item) => item.id !== id),
      pipeline: v.pipeline.map((item) =>
        item.inspirationId === id ? { ...item, inspirationId: null, updatedAt: now() } : item,
      ),
    }));
  }
}