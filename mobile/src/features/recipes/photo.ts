// Photos people add to a recipe: taken with the camera or picked from the
// phone's library, cropped and shrunk on the phone to the seed photos' size
// (900x675, cropped to fill), then sent to the photo-upload function, which
// stores it in the photo bucket under the household. Returns the key to save as
// the recipe's image (shared/lib/photoUrl.ts).
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '@platform/supabase';
import { functionErrorCode } from '@shared/lib/api.ts';

const WIDTH = 900;
const HEIGHT = 675;

export interface PickedPhoto {
  /** The shrunk file on the phone (also its preview). */
  uri: string;
  type: 'image/webp' | 'image/jpeg';
}

/** Crops to fill 4:3 and scales to 900x675, as WebP. */
async function shrinkPhoto(uri: string): Promise<PickedPhoto> {
  // Rendered once first, so width and height are the upright image's.
  const source = await ImageManipulator.manipulate(uri).renderAsync();
  const scale = Math.max(WIDTH / source.width, HEIGHT / source.height);
  const w = Math.round(WIDTH / scale);
  const h = Math.round(HEIGHT / scale);
  const image = await ImageManipulator.manipulate(source)
    .crop({ originX: Math.round((source.width - w) / 2), originY: Math.round((source.height - h) / 2), width: w, height: h })
    .resize({ width: WIDTH, height: HEIGHT })
    .renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.WEBP, compress: 0.8 });
  return { uri: saved.uri, type: 'image/webp' };
}

export type PhotoSource = 'camera' | 'library';

/** Thrown when the camera isn't allowed: the person can allow it in Settings. */
export class CameraDenied extends Error {}

/** Opens the camera or the photo library; null when the person cancels. */
export async function pickPhoto(source: PhotoSource = 'library'): Promise<PickedPhoto | null> {
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new CameraDenied();
    result = await ImagePicker.launchCameraAsync({ mediaTypes: 'images', quality: 1 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 1 });
  }
  if (result.canceled || !result.assets[0]) return null;
  return shrinkPhoto(result.assets[0].uri);
}

export async function uploadPhoto(photo: PickedPhoto): Promise<string> {
  const body = await (await fetch(photo.uri)).arrayBuffer();
  const { data, error } = await supabase.functions.invoke<{ key: string }>('photo-upload', {
    body,
    headers: { 'Content-Type': photo.type },
  });
  if (error) throw new Error(await functionErrorCode(error));
  if (!data?.key) throw new Error('photo_upload');
  return data.key;
}
