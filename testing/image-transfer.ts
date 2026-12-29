import type { Locator } from '@playwright/test';
import { answer } from './confirm-action';
export async function transferPng(surface: Locator, kind: 'paste' | 'drop') {
  const contents = await surface.evaluate(async (element, eventName) => {
    const canvas = document.createElement('canvas');
    canvas.width = 3;
    canvas.height = 2;
    const paint = canvas.getContext('2d')!;
    paint.fillStyle = '#ff4d5a';
    paint.fillRect(0, 0, 3, 2);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), 'image/png'));
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'Cámara norte.png', { type: 'image/png' }));
    element.dispatchEvent(
      eventName === 'paste'
        ? new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true })
        : new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }),
    );
    return canvas.toDataURL('image/png').split(',')[1];
  }, kind);
  await answer(surface.page(), 'Insertar imagen');
  return contents;
}
