import { Tabs } from 'expo-router';
import { Capsula } from '../../src/componentes/Capsula';
import { useTema } from '../../src/marca';

export default function Separadores() {
  const t = useTema();
  return (
    <Tabs tabBar={(p) => <Capsula {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.fundo } }}>
      <Tabs.Screen name="index" options={{ title: 'Hoje' }} />
      <Tabs.Screen name="regioes" options={{ title: 'Regiões' }} />
      <Tabs.Screen name="procurar" options={{ title: 'Procurar' }} />
    </Tabs>
  );
}
