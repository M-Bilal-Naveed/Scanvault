import { Platform } from 'react-native';

export type Provider = 'ocr' | 'office';

const KEY_NAMES: Record<Provider, string> = {
  ocr: 'scanvault.ocr-space-api-key',
  office: 'scanvault.cloudconvert-api-key',
};

async function getSecureStore() {
  if (Platform.OS === 'web') {
    throw new Error('Secure API key storage is available in the iOS and Android app.');
  }
  return import('expo-secure-store');
}

export async function getProviderKey(provider: Provider) {
  const secureStore = await getSecureStore();
  return secureStore.getItemAsync(KEY_NAMES[provider]);
}

export async function setProviderKey(provider: Provider, value: string) {
  const secureStore = await getSecureStore();
  return secureStore.setItemAsync(KEY_NAMES[provider], value);
}

export async function deleteProviderKey(provider: Provider) {
  const secureStore = await getSecureStore();
  return secureStore.deleteItemAsync(KEY_NAMES[provider]);
}
