import * as Location from 'expo-location';

let last: { lat: number; lon: number } | null = null;

/** Fast position for lists and the map: the last known fix is used straight away, and a fresh one is fetched in the background. */
export async function quickPosition(): Promise<{ lat: number; lon: number }> {
  if (last) return last;
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Allow location access to see reports near you.');
  const known = await Location.getLastKnownPositionAsync().catch(() => null);
  if (known) {
    last = { lat: known.coords.latitude, lon: known.coords.longitude };
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }).then((p) => { last = { lat: p.coords.latitude, lon: p.coords.longitude }; }).catch(() => {});
    return last;
  }
  const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
  last = { lat: p.coords.latitude, lon: p.coords.longitude };
  return last;
}

/** Smaller copy of a Cloudinary picture, so lists load quickly on mobile data. */
export function thumb(url: string | null | undefined, width = 720): string | undefined {
  if (!url) return undefined;
  return url.includes('res.cloudinary.com') && url.includes('/upload/') && !url.includes('/upload/w_')
    ? url.replace('/upload/', `/upload/w_${width},q_auto,f_auto/`) : url;
}
