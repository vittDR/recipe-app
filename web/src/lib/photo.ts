// Photos people add to a recipe: shrunk on the phone to the seed photos' size
// (900x675, cropped to fill), then sent to the photo-upload function, which
// stores it in the photo bucket under the household. Returns the key to save as
// the recipe's image (web/src/lib/photoUrl.ts).
import { supabase } from './supabase.ts';

const WIDTH = 900;
const HEIGHT = 675;

/** Crops and scales to 900x675; WebP where the browser can write it, else JPEG. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.max(WIDTH / bitmap.width, HEIGHT / bitmap.height);
  const w = WIDTH / scale;
  const h = HEIGHT / scale;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  canvas.getContext('2d')!.drawImage(bitmap, (bitmap.width - w) / 2, (bitmap.height - h) / 2, w, h, 0, 0, WIDTH, HEIGHT);
  bitmap.close();
  const encode = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  const webp = await encode('image/webp', 0.8);
  // Older Safari writes PNG when asked for WebP.
  if (webp && webp.type === 'image/webp') return webp;
  const jpeg = await encode('image/jpeg', 0.82);
  if (!jpeg) throw new Error('photo_encode');
  return jpeg;
}

export async function uploadPhoto(photo: Blob): Promise<string> {
  const { data, error } = await supabase.functions.invoke<{ key: string }>('photo-upload', {
    body: photo,
    headers: { 'Content-Type': photo.type },
  });
  if (error || !data?.key) throw new Error(error?.message ?? 'photo_upload');
  return data.key;
}
