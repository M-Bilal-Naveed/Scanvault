import React, { useEffect, useState, type ComponentProps } from 'react';
import { Alert, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { PressableScale } from '../../components/PressableScale';
import { useLibrary } from '../../store/library';
import { type ThemeMode, useThemePreferences } from '../../store/theme';
import { deleteProviderKey, getProviderKey, setProviderKey, type Provider } from '../../services/provider-keys';
import { fmtSize } from '../../services/pdf';
import { useTheme, font, palette, radius } from '../../theme/tokens';

type IconName = ComponentProps<typeof Ionicons>['name'];
type SettingsRowProps = { icon: IconName; title: string; value: string };

function SettingsRow({ icon, title, value }: SettingsRowProps) {
  const t = useTheme();
  return (
    <View style={[styles.row, { backgroundColor: t.card, borderColor: t.line }]}>
      <Ionicons name={icon} size={22} color={palette.teal} />
      <Text style={{ flex: 1, fontFamily: font.bold, fontSize: 16, color: t.text }}>{title}</Text>
      <Text style={{ fontFamily: font.medium, color: t.muted }}>{value}</Text>
    </View>
  );
}

const THEME_OPTIONS: { mode: ThemeMode; label: string; icon: IconName }[] = [
  { mode: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { mode: 'light', label: 'Light', icon: 'sunny-outline' },
  { mode: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function Settings() {
  const t = useTheme();
  const [apiKeys, setApiKeys] = useState<Record<Provider, string>>({ ocr: '', office: '' });
  const [savedKeys, setSavedKeys] = useState<Record<Provider, boolean>>({ ocr: false, office: false });
  const [keysLoaded, setKeysLoaded] = useState(Platform.OS === 'web');
  const items = useLibrary((s) => s.items);
  const themeMode = useThemePreferences((s) => s.mode);
  const setThemeMode = useThemePreferences((s) => s.setMode);
  const total = items.reduce((a, i) => a + i.size, 0);

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    void Promise.all([getProviderKey('ocr'), getProviderKey('office')])
      .then(([ocr, office]) => {
        setSavedKeys({ ocr: !!ocr, office: !!office });
        setKeysLoaded(true);
      })
      .catch((error: unknown) => {
        Alert.alert('API keys could not be loaded', error instanceof Error ? error.message : String(error));
        setKeysLoaded(true);
      });
  }, []);

  const chooseTheme = async (mode: ThemeMode) => {
    try {
      await setThemeMode(mode);
    } catch (error: unknown) {
      Alert.alert('Theme not saved', error instanceof Error ? error.message : String(error));
    }
  };

  const saveApiKey = async (provider: Provider) => {
    const value = apiKeys[provider].trim();
    if (!value) {
      Alert.alert('API key required', 'Enter an API key before saving.');
      return;
    }
    try {
      await setProviderKey(provider, value);
      setApiKeys((current) => ({ ...current, [provider]: '' }));
      setSavedKeys((current) => ({ ...current, [provider]: true }));
      Alert.alert('API key saved', 'The key is stored securely on this device.');
    } catch (error: unknown) {
      Alert.alert('API key could not be saved', error instanceof Error ? error.message : String(error));
    }
  };

  const removeApiKey = (provider: Provider, label: string) => {
    Alert.alert('Remove API key?', `Remove the saved ${label} key from this device?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void deleteProviderKey(provider)
            .then(() => setSavedKeys((current) => ({ ...current, [provider]: false })))
            .catch((error: unknown) => {
              Alert.alert('API key could not be removed', error instanceof Error ? error.message : String(error));
            });
        },
      },
    ]);
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: 140, gap: 12 }}>
        <Text style={[styles.h, { color: t.text }]}>Settings</Text>
        <SettingsRow icon="albums-outline" title="Saved PDFs" value={`${items.length}`} />
        <SettingsRow icon="save-outline" title="Storage used" value={fmtSize(total)} />
        <SettingsRow icon="image-outline" title="PDF image quality" value="Original" />
        <View style={[styles.themeCard, { backgroundColor: t.card, borderColor: t.line }]}>
          <View style={styles.themeHeading}>
            <Ionicons name="color-palette-outline" size={22} color={palette.teal} />
            <Text style={{ fontFamily: font.bold, fontSize: 16, color: t.text }}>Theme</Text>
          </View>
          <View style={styles.themeOptions}>
            {THEME_OPTIONS.map((option) => {
              const selected = themeMode === option.mode;
              return (
                <PressableScale
                  key={option.mode}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  style={[
                    styles.themeOption,
                    {
                      backgroundColor: selected ? t.accent : t.bg,
                      borderColor: selected ? t.accent : t.line,
                    },
                  ]}
                  onPress={() => void chooseTheme(option.mode)}
                >
                  <Ionicons name={option.icon} size={18} color={selected ? t.onAccent : t.muted} />
                  <Text style={{ fontFamily: font.bold, fontSize: 13, color: selected ? t.onAccent : t.text }}>{option.label}</Text>
                </PressableScale>
              );
            })}
          </View>
        </View>
        <View style={[styles.themeCard, { backgroundColor: t.card, borderColor: t.line }]}>
          <View style={styles.themeHeading}>
            <Ionicons name="cloud-outline" size={22} color={palette.teal} />
            <Text style={{ fontFamily: font.bold, fontSize: 16, color: t.text }}>Online services</Text>
          </View>
          {Platform.OS === 'web' ? (
            <Text style={{ fontFamily: font.medium, color: t.muted, lineHeight: 21 }}>
              Secure API key storage is available in the iOS and Android app.
            </Text>
          ) : (
            <>
              {([
                { provider: 'ocr', label: 'OCR.space', help: 'Free OCR API key' },
                { provider: 'office', label: 'CloudConvert', help: 'Free API key with task.read and task.write scopes' },
              ] as const).map(({ provider, label, help }) => (
                <View key={provider} style={styles.apiKeySection}>
                  <Text style={{ fontFamily: font.bold, color: t.text }}>{label}</Text>
                  <Text style={{ fontFamily: font.medium, color: t.muted, fontSize: 13 }}>{help}</Text>
                  {provider === 'ocr' && (
                    <PressableScale
                      accessibilityRole="link"
                      onPress={() => {
                        void Linking.openURL('https://ocr.space/ocrapi/freekey').catch((error: unknown) => {
                          Alert.alert('Could not open OCR.space', error instanceof Error ? error.message : String(error));
                        });
                      }}
                    >
                      <Text style={{ color: palette.teal, fontFamily: font.bold }}>Get a free OCR.space API key</Text>
                    </PressableScale>
                  )}
                  {provider === 'office' && (
                    <PressableScale
                      accessibilityRole="link"
                      onPress={() => {
                        void Linking.openURL('https://cloudconvert.com/dashboard/api/v2/keys').catch((error: unknown) => {
                          Alert.alert('Could not open CloudConvert', error instanceof Error ? error.message : String(error));
                        });
                      }}
                    >
                      <Text style={{ color: palette.teal, fontFamily: font.bold }}>Get a free CloudConvert API key</Text>
                    </PressableScale>
                  )}
                  <TextInput
                    accessibilityLabel={`${label} API key`}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={(value) => setApiKeys((current) => ({ ...current, [provider]: value }))}
                    placeholder={savedKeys[provider] ? 'Saved key; enter to replace' : 'Enter API key'}
                    placeholderTextColor={t.muted}
                    secureTextEntry
                    style={[styles.apiKeyInput, { color: t.text, borderColor: t.line }]}
                    value={apiKeys[provider]}
                  />
                  <View style={styles.apiKeyActions}>
                    <PressableScale
                      disabled={!keysLoaded}
                      style={[styles.apiKeyButton, { backgroundColor: palette.teal }]}
                      onPress={() => void saveApiKey(provider)}
                    >
                      <Text style={{ color: palette.ink, fontFamily: font.bold }}>Save key</Text>
                    </PressableScale>
                    {savedKeys[provider] && (
                      <PressableScale
                        disabled={!keysLoaded}
                        style={[styles.apiKeyButton, { backgroundColor: t.bg, borderWidth: 1, borderColor: t.line }]}
                        onPress={() => removeApiKey(provider, label)}
                      >
                        <Text style={{ color: t.text, fontFamily: font.bold }}>Remove</Text>
                      </PressableScale>
                    )}
                  </View>
                  <Text style={{ fontFamily: font.medium, color: t.muted, fontSize: 12 }}>
                    {savedKeys[provider] ? 'API key saved on this device.' : 'No API key saved.'}
                  </Text>
                </View>
              ))}
              <Text style={{ fontFamily: font.medium, color: t.muted, lineHeight: 20 }}>
                Files are uploaded to the selected provider only after confirmation. Create free API keys at ocr.space and cloudconvert.com. Keys are encrypted on-device, but are used directly by this app.
              </Text>
            </>
          )}
        </View>
        <View style={[styles.note, { borderColor: t.line }]}>
          <Ionicons name="lock-closed" size={18} color={palette.teal} />
          <Text style={{ flex: 1, fontFamily: font.medium, color: t.muted, lineHeight: 21 }}>Scanning and PDF creation stay on your device. Image-to-text and Office conversion send files to their selected provider only after confirmation.</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  h: { fontFamily: font.heavy, fontSize: 32, letterSpacing: -0.5, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, borderWidth: 1 },
  themeCard: { padding: 16, borderRadius: radius.lg, borderWidth: 1, gap: 14 },
  themeHeading: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  themeOptions: { flexDirection: 'row', gap: 8 },
  themeOption: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radius.md, borderWidth: 1, paddingHorizontal: 6 },
  apiKeySection: { gap: 8 },
  apiKeyInput: { minHeight: 48, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, fontFamily: font.medium },
  apiKeyActions: { flexDirection: 'row', gap: 8 },
  apiKeyButton: { minHeight: 42, borderRadius: radius.md, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  note: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', marginTop: 8 },
});
