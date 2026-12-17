// The price check's two camera steps, dark and full screen (handoff screens
// 11 and 16): scanning a packaged product's barcode, and the photo of the
// shelf tag, which every check needs (no receipts: they can carry a name or
// a card number). The photo is published on Open Food Facts, which the screen
// says; the flow keeps it only if a price can be read on it.
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeType } from 'expo-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@platform/i18n';
import { Button, Icon, Press, T } from '@/components/ui.tsx';
import { radius, space } from '@/theme/index.tsx';

const BARCODES: BarcodeType[] = ['ean13', 'ean8', 'upc_a', 'upc_e'];
/** Light on the dark camera, whatever the theme. */
const LIGHT = '#ffffff';
const DIM = 'rgba(255,255,255,0.72)';
const DARK = '#141311';

export function CameraStep({ mode, onBarcode, onPhoto, onSkip, onBack }: {
  mode: 'scan' | 'photo';
  onBarcode?: (code: string) => void;
  /** The photo taken, as a file on the phone; the shutter waits while it's checked. */
  onPhoto?: (uri: string) => Promise<void>;
  /** Scanner only: "No barcode? Switch to loose". */
  onSkip?: () => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  // One scan is enough: the camera keeps reporting the same code.
  const scanned = useRef(false);

  const shoot = async () => {
    if (!camera.current || !ready || busy) return;
    setBusy(true);
    try {
      const picture = await camera.current.takePictureAsync({ quality: 0.9 });
      if (picture?.uri) await onPhoto?.(picture.uri);
    } finally {
      setBusy(false);
    }
  };

  const header = (
    <View style={[styles.header, { paddingTop: insets.top + space(3) }]}>
      <Press onPress={onBack} accessibilityLabel={t('sighting.back')} hitSlop={8} style={styles.round}>
        <Icon name="back" size={20} color={LIGHT} />
      </Press>
      <T weight="600" color={LIGHT} style={{ fontSize: 16 }}>{t(mode === 'scan' ? 'sighting.scanTitle' : 'sighting.cameraTitle')}</T>
      <View style={styles.round} />
    </View>
  );

  if (!permission) return <View style={[styles.fill, { backgroundColor: DARK }]}>{header}</View>;
  if (!permission.granted) {
    return (
      <View style={[styles.fill, { backgroundColor: DARK }]}>
        {header}
        <View style={styles.center}>
          <Icon name="camera" size={32} color={DIM} />
          <T color={LIGHT} center>{t('sighting.cameraDenied')}</T>
          {permission.canAskAgain
            ? <Button onPress={() => void requestPermission()}>{t('sighting.photo')}</Button>
            : <Button onPress={() => void Linking.openSettings()}>{t('sighting.openSettings')}</Button>}
          {mode === 'scan' && onSkip && <Button variant="text" onPress={onSkip}>{t('sighting.scanSkip')}</Button>}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.fill, { backgroundColor: DARK }]}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" onCameraReady={() => setReady(true)}
        barcodeScannerSettings={mode === 'scan' ? { barcodeTypes: BARCODES } : undefined}
        onBarcodeScanned={mode === 'scan' ? ({ data }) => {
          if (scanned.current || !/^[0-9]{8,14}$/.test(data)) return;
          scanned.current = true;
          onBarcode?.(data);
        } : undefined} />
      {header}
      <View style={styles.center} pointerEvents="none">
        <T color={LIGHT} center weight="600">{t(mode === 'scan' ? 'sighting.scanHint' : 'sighting.cameraHint')}</T>
        <View style={[styles.frame, mode === 'scan' ? { height: 150 } : { height: 260 }]}>
          {mode === 'scan' && <View style={styles.scanLine} />}
        </View>
        {mode === 'photo' && <T v="footnote" color={DIM} center>{t('sighting.cameraPublic')}</T>}
      </View>
      <View style={[styles.bottom, { paddingBottom: insets.bottom + space(6) }]}>
        {mode === 'scan' ? (
          onSkip && <Button variant="text" onPress={onSkip}><T weight="600" color={LIGHT}>{t('sighting.scanSkip')}</T></Button>
        ) : (
          <>
            <Press onPress={() => void shoot()} disabled={!ready || busy} accessibilityLabel={t('sighting.shutter')} style={styles.shutter}>
              {busy ? <ActivityIndicator color={DARK} /> : <View style={styles.shutterInner} />}
            </Press>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space(5) },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space(5), paddingHorizontal: space(8) },
  frame: { alignSelf: 'stretch', marginHorizontal: space(2), borderRadius: radius.lg, borderWidth: 2, borderColor: LIGHT, justifyContent: 'center' },
  scanLine: { height: 2, marginHorizontal: space(4), backgroundColor: '#e2694a' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: space(3) },
  shutter: { width: 72, height: 72, borderRadius: 36, borderWidth: 4, borderColor: LIGHT, alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: LIGHT },
});
