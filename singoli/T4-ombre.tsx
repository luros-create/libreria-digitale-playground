// T4 — nessuna dipendenza: boxShadow (esterne e interne) e backgroundImage con gradienti di React Native.
import { Platform, ScrollView, Text, View } from 'react-native';

const Box = ({ label, style }: { label: string; style: object }) => (
  <View style={[{ height: 90, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.55)', justifyContent: 'center', padding: 16, marginTop: 18 }, style]}>
    <Text style={{ fontWeight: '600' }}>{label}</Text>
  </View>
);
export default function App() {
  return (
    <ScrollView style={{ backgroundColor: '#E8E1D6' }} contentContainerStyle={{ padding: 24, paddingTop: 70 }}>
      <Text style={{ fontSize: 18, fontWeight: '700' }}>T4 · ombre e gradienti</Text>
      <Text>{Platform.OS} {String(Platform.Version)}</Text>
      <Box label="1. Ombra esterna morbida" style={{ boxShadow: '0px 6px 18px rgba(32,33,36,0.20)' }} />
      <Box label="2. Ombra interna (luce in alto, scuro in basso)" style={{ boxShadow: 'inset 0px 2px 0px rgba(255,255,255,0.95), inset 0px -2px 0px rgba(0,0,0,0.12)' }} />
      <Box label="3. Gradiente lineare" style={{ backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.9) 0%, rgba(255,255,255,0.1) 100%)' }} />
      <Box label="4. Gradiente radiale" style={{ backgroundImage: 'radial-gradient(circle at 20% 0%, rgba(212,174,118,0.6) 0%, rgba(255,255,255,0) 70%)' }} />
      <Box label="5. Tutto insieme" style={{ boxShadow: '0px 6px 18px rgba(32,33,36,0.18), inset 0px 1px 0px rgba(255,255,255,0.95)', backgroundImage: 'linear-gradient(180deg, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 60%)' }} />
      <Text style={{ marginTop: 18 }}>Se un riquadro appare piatto, quella proprietà non è supportata su questo telefono.</Text>
    </ScrollView>
  );
}
