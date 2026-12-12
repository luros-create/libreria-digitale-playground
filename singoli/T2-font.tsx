// T2 — solo expo-font con Inter e Inter Tight (@expo-google-fonts).
import { Text, View } from 'react-native';
import { useFonts } from 'expo-font';
import { Inter_400Regular, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { InterTight_600SemiBold, InterTight_800ExtraBold } from '@expo-google-fonts/inter-tight';

export default function App() {
  const [ok, err] = useFonts({ Inter_400Regular, Inter_600SemiBold, InterTight_600SemiBold, InterTight_800ExtraBold });
  const row = (label: string, family?: string) => (
    <View style={{ marginTop: 14 }}>
      <Text style={{ fontSize: 12, color: '#727272' }}>{label}</Text>
      <Text style={{ fontSize: 26, fontFamily: family, color: '#202124' }}>Archivio 0123 · Àèìòù</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, padding: 24, paddingTop: 70, backgroundColor: '#F5F3EF' }}>
      <Text style={{ fontSize: 18, fontWeight: '700' }}>T2 · expo-font</Text>
      <Text>Stato: {err ? `errore: ${err.message}` : ok ? 'font caricati' : 'in caricamento…'}</Text>
      {row('Sistema (confronto)')}
      {ok ? <>
        {row('Inter Tight 800 (brand)', 'InterTight_800ExtraBold')}
        {row('Inter Tight 600 (sezioni)', 'InterTight_600SemiBold')}
        {row('Inter 600 (numeri, titoli volume)', 'Inter_600SemiBold')}
        {row('Inter 400 (corpo)', 'Inter_400Regular')}
      </> : null}
    </View>
  );
}
