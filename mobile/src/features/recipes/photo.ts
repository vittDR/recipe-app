// Photos people add to a recipe, as on the web (web/src/lib/photo.ts): taken
// with the camera or picked from the phone's library, cropped and shrunk on the phone to the seed
// photos' size (900x675, cropped to fill), then uploaded to the recipe-photos
// bucket under the household's folder. Returns the public URL to save as the
// recipe's image.
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '@platform/supabase';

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

const randomId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;

export async function uploadPhoto(householdId: string, photo: PickedPhoto): Promise<string> {
  const ext = photo.type === 'image/webp' ? 'webp' : 'jpg';
  const path = `${householdId}/${randomId()}.${ext}`;
  const body = await (await fetch(photo.uri)).arrayBuffer();
  const { error } = await supabase.storage.from('recipe-photos').upload(path, body, { contentType: photo.type, cacheControl: '31536000' });
  if (error) throw new Error(error.message);
  return supabase.storage.from('recipe-photos').getPublicUrl(path).data.publicUrl;
}
