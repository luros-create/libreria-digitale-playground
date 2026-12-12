// T3 — solo react-native-safe-area-context.
import { Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

function Screen() {
  const i = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: '#F5F3EF' }}>
      <View style={{ height: i.top, backgroundColor: '#D4AE76' }} />
      <View style={{ flex: 1, padding: 24, justifyContent: 'center' }}>
        <Text style={{ fontSize: 18, fontWeight: '700' }}>T3 · safe area</Text>
        <Text>alto {Math.round(i.top)} · basso {Math.round(i.bottom)} · sinistra {Math.round(i.left)} · destra {Math.round(i.right)}</Text>
        <Text style={{ marginTop: 8 }}>Le fasce oro devono coprire esattamente barra di stato e barra di navigazione, senza spazi né sovrapposizioni.</Text>
      </View>
      <View style={{ height: i.bottom, backgroundColor: '#D4AE76' }} />
    </View>
  );
}
export default function App() { return <SafeAreaProvider><Screen /></SafeAreaProvider>; }
