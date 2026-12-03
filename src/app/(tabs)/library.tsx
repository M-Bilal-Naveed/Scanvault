import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import { PressableScale } from '../../components/PressableScale';
import { useLibrary } from '../../store/library';
import { fmtSize, previewPdf, savePdfToDevice } from '../../services/pdf';
import { useTheme, font, palette, radius } from '../../theme/tokens';

export default function Library() {
  const t = useTheme();
  const { items, load, remove } = useLibrary();
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    void load().catch((error: unknown) => {
      Alert.alert('Library could not be loaded', error instanceof Error ? error.message : String(error));
    });
  }, [load]);

  const perform = async (id: string, action: () => Promise<void>) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await action();
    } catch (error: unknown) {
      Alert.alert('PDF action failed', error instanceof Error ? error.message : String(error));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 24, paddingBottom: 140, gap: 12 }}
        ListHeaderComponent={<Text style={[styles.h, { color: t.text }]}>Library</Text>}
        ListEmptyComponent={
          <View style={[styles.empty, { borderColor: t.line }]}>
            <Ionicons name="folder-open-outline" size={30} color={t.muted} />
            <Text style={{ fontFamily: font.medium, color: t.muted, marginTop: 8, textAlign: 'center' }}>No files yet. Tap the teal scan button to make your first PDF.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.row, { backgroundColor: t.card, borderColor: t.line }]}>
            <PressableScale
              accessibilityRole="button"
              accessibilityLabel={`View ${item.name}`}
              disabled={!!busyId}
              style={styles.details}
              onPress={() => void perform(item.id, () => previewPdf(item.uri, item.name))}
            >
              <View style={styles.icon}><Ionicons name="document-text" size={22} color={palette.ink} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: t.text }]} numberOfLines={1}>{item.name}</Text>
                <Text style={{ fontFamily: font.medium, fontSize: 13, color: t.muted }}>{item.pages} page{item.pages > 1 ? 's' : ''} · {fmtSize(item.size)}</Text>
              </View>
              <Ionicons name="eye-outline" size={18} color={t.muted} />
            </PressableScale>
            <View style={styles.actions}>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Share ${item.name}`}
                disabled={!!busyId}
                style={styles.action}
                onPress={() => void perform(item.id, async () => {
                  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
                  await Sharing.shareAsync(item.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
                })}
              >
                <Ionicons name="share-outline" size={19} color={t.text} />
              </PressableScale>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Save ${item.name} to device`}
                disabled={!!busyId}
                style={styles.action}
                onPress={() => void perform(item.id, async () => {
                  const result = await savePdfToDevice(item.uri, item.name);
                  if (result === 'saved') Alert.alert('PDF saved', 'The PDF was copied to the folder you selected.');
                })}
              >
                <Ionicons name="download-outline" size={19} color={t.text} />
              </PressableScale>
              <PressableScale
                accessibilityRole="button"
                accessibilityLabel={`Delete ${item.name}`}
                disabled={!!busyId}
                style={styles.action}
                onPress={() => Alert.alert('Delete this PDF?', item.name, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => void perform(item.id, () => remove(item.id)) },
                ])}
              >
                <Ionicons name="trash-outline" size={19} color={t.muted} />
              </PressableScale>
            </View>
            {busyId === item.id && <ActivityIndicator size="small" color={palette.teal} />}
          </View>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  h: { fontFamily: font.heavy, fontSize: 32, letterSpacing: -0.5, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: radius.lg, borderWidth: 1 },
  details: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  action: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: palette.teal, alignItems: 'center', justifyContent: 'center' },
  name: { fontFamily: font.bold, fontSize: 16 },
  empty: { borderWidth: 1.5, borderStyle: 'dashed', borderRadius: radius.lg, padding: 32, alignItems: 'center' },
});
