import { useLocalSearchParams } from 'expo-router';
import React from 'react';

// The in-app browser. Routing only: the screen is required here so a binary without the native
// module never loads it at boot.
export default function BrowserRoute() {
  const params = useLocalSearchParams<{
    url?: string;
    publicationName?: string;
    sourceLanguage?: string;
    translate?: string;
    purpose?: string;
    requestId?: string;
  }>();
  if (!params.url) return null;
  const BrowserScreen = (require('@/components/custom/browser/BrowserScreen') as typeof import('@/components/custom/browser/BrowserScreen')).default;
  return <BrowserScreen {...params} url={params.url} />;
}
