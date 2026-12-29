export const maxImageBytes = 8 * 1024 * 1024;
const extensions = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' } as const;
type Raster = keyof typeof extensions;
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const imagePattern = `(?:\\.\\.?/)*assets/[a-z0-9][a-z0-9-]{0,47}-${uuid}\\.(?:png|jpg|webp)`;
const managed = new RegExp(`^${imagePattern}$`);
export function imageKey(href: string) {
  return managed.test(href) ? href.slice(href.indexOf('assets/')) : null;
}
export function imageHref(path: string, owner: string) {
  if (imageKey(path) !== path) throw Error('Ruta de imagen no válida.');
  return '../'.repeat(owner.split('/').length - 1) + path;
}
export const imageType = (path: string): Raster =>
  path.endsWith('.png') ? 'image/png' : path.endsWith('.jpg') ? 'image/jpeg' : 'image/webp';
export function imageName(name: string, mime: string, id: string) {
  if (!Object.hasOwn(extensions, mime)) throw Error('Usa PNG, JPEG o WebP.');
  const stem =
    (name.split(/[\\/]/).at(-1) ?? '')
      .replace(/\.[^.]*$/, '')
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'imagen';
  const path = `assets/${stem}-${id}.${extensions[mime as Raster]}`;
  if (imageKey(path) !== path) throw Error('Identidad de imagen no válida.');
  return { path, label: stem.replace(/-/g, ' ') };
}
export async function checkImage(blob: Blob, mime: string) {
  if (!Object.hasOwn(extensions, mime) || !blob.size || blob.size > maxImageBytes)
    throw Error('Imagen no admitida (PNG, JPEG o WebP, máximo 8 MiB).');
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer()),
    header = Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
  const ok =
    mime === 'image/png'
      ? header.startsWith('\x89PNG\r\n\x1a\n')
      : mime === 'image/jpeg'
        ? header.startsWith('\xff\xd8\xff')
        : header.startsWith('RIFF') && header.slice(8) === 'WEBP';
  if (!ok) throw Error('El archivo no coincide con su tipo de imagen.');
}
export async function equalImage(left: Blob, right: Blob) {
  if (left.size !== right.size) return false;
  const [first, second] = await Promise.all([left.arrayBuffer(), right.arrayBuffer()]);
  const bytes = new Uint8Array(second);
  return new Uint8Array(first).every((byte, index) => byte === bytes[index]);
}
