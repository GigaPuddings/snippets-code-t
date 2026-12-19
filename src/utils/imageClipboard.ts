import { invoke } from '@tauri-apps/api/core';
import { networkImageUrl } from '@/utils/url';

/** Copy the original image pixels, independent of the editor's display scale. */
export async function copyImageToClipboard(src: string): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined')
    throw new Error('Image clipboard unavailable');
  // Start the clipboard operation during the menu click's user activation.
  return navigator.clipboard.write([
    new ClipboardItem({ 'image/png': imagePng(src) })
  ]);
}

export async function imagePng(src: string): Promise<Blob> {
  if (!src) throw new Error('Missing image source');
  const remote = networkImageUrl(src);
  const objectUrl = remote
    ? URL.createObjectURL(await fetchRemoteAttachmentImage(remote))
    : null;
  try {
    return await encodePng(objectUrl ?? src, !!remote);
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function fetchRemoteAttachmentImage(url: string): Promise<Blob> {
  const { base64, mimeType } = await invoke<{
    base64: string;
    mimeType: string;
  }>('fetch_remote_attachment_image', { url });
  const bytes = Uint8Array.from(atob(base64), (character) =>
    character.charCodeAt(0)
  );
  return new Blob([bytes], { type: mimeType });
}

async function encodePng(src: string, remote: boolean): Promise<Blob> {
  const image = new Image();
  // Tauri asset URLs still need anonymous CORS to remain readable by canvas.
  if (!src.startsWith('blob:')) image.crossOrigin = 'anonymous';
  image.src = src;
  await image.decode();
  const pixels = image.naturalWidth * image.naturalHeight;
  if (!pixels || (remote && pixels > 40_000_000))
    throw new Error('Unsupported image dimensions');
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Image canvas unavailable');
  context.drawImage(image, 0, 0);
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('Image encoding failed')),
      'image/png'
    );
  });
}
