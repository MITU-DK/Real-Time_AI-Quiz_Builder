import { request } from './api';

// Pictures are made smaller in the browser before they are sent. Drawing them again also drops hidden data such as the place
// a phone photo was taken, which would otherwise reach every player.
const LONGEST_SIDE = 1280;

async function shrink(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('That file is not a picture this browser can open.'); }
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('That picture could not be prepared. Try another one.');
  pen.fillStyle = '#fff'; // JPEG has no transparency; without this a see-through picture would turn black
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  if (!blob) throw new Error('That picture could not be prepared. Try another one.');
  return blob;
}

export async function uploadImage(file: File): Promise<string> {
  const form = new FormData();
  form.append('image', await shrink(file), 'picture');
  return (await request<{ id: string }>('/images', { method: 'POST', body: form })).id;
}
