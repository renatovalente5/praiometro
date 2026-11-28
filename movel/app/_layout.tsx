import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useTema } from '../src/marca';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function Raiz() {
  const t = useTema();
  const [prontas] = useFonts({
    'Onest-Medium': require('../assets/fonts/Onest-Medium.ttf'),
    'Onest-SemiBold': require('../assets/fonts/Onest-SemiBold.ttf'),
    'Onest-Bold': require('../assets/fonts/Onest-Bold.ttf'),
    'Onest-ExtraBold': require('../assets/fonts/Onest-ExtraBold.ttf'),
  });
  useEffect(() => {
    if (prontas) SplashScreen.hideAsync().catch(() => {});
  }, [prontas]);
  if (!prontas) return null;
  return (
    <>
      <StatusBar style={t.escuro ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: t.fundo } }} />
    </>
  );
}
