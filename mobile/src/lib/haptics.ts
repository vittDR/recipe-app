// The app's haptics, one call each. They're a nicety: a device without them
// (the web, an old phone) or a failed call is ignored.
import * as Haptics from 'expo-haptics';

const quiet = () => undefined;

/** A selection changed: a tap on a chip, a star, a day. */
export const tick = () => void Haptics.selectionAsync().catch(quiet);

/** Something went through: saved, matched, a must. */
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(quiet);

/** A physical bump: a card thrown away (light) or kept (medium). */
export const impact = (strength: 'light' | 'medium') =>
  void Haptics.impactAsync(strength === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(quiet);
