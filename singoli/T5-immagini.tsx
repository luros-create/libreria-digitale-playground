// T5 — immagini da GitHub: caricamento remoto (uri) e come asset della Snack (require).
import { useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';

const REPO = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/assets';
export default function App() {
  const [st, setSt] = useState<Record<string, string>>({});
  const mark = (k: string, v: string) => setSt(p => ({ ...p, [k]: v }));
  const show = (k: string, source: object) => (
    <View style={{ marginTop: 16 }}>
      <Text style={{ fontWeight: '600' }}>{k}: {st[k] ?? 'in caricamento…'}</Text>
      <Image source={source} style={{ width: 150, height: 325, borderRadius: 12, marginTop: 6, backgroundColor: '#ccc' }} resizeMode="cover"
        onLoad={() => mark(k, 'caricata')} onError={e => mark(k, `errore: ${e.nativeEvent.error ?? ''}`)} />
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 24, paddingTop: 70 }}>
      <Text style={{ fontSize: 18, fontWeight: '700' }}>T5 · immagini</Text>
      {show('Remota da GitHub (chiara)', { uri: `${REPO}/bg-light.jpg` })}
      {show('Asset della Snack (scura)', require('./assets/bg-dark.jpg'))}
    </ScrollView>
  );
}
