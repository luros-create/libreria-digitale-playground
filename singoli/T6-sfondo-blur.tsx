// T6: sfondi Light/Dark via HTTPS + BlurView sovrapposto
import { useRef, useState, type ComponentRef } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurTargetView, BlurView } from 'expo-blur';

const R = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/assets/bg-';
const STEPS = [0, 20, 40, 60, 80, 100];

export default function App() {
  const [dark, setDark] = useState(false);
  const [blur, setBlur] = useState(40);
  const [op, setOp] = useState(40);
  const [st, setSt] = useState<Record<string, string>>({ light: 'attesa', dark: 'attesa' });
  const ref = useRef<ComponentRef<typeof View>>(null);
  const ink = dark ? '#F2EEE8' : '#16130F';
  const mark = (k: string, v: string) => setSt(s => ({ ...s, [k]: v }));
  const Row = ({ label, val, set }: { label: string; val: number; set: (n: number) => void }) => (
    <View style={{ marginTop: 10 }}>
      <Text style={{ color: ink }}>{label}: {val}</Text>
      <View style={s.row}>
        {STEPS.map(n => (
          <Pressable key={n} onPress={() => set(n)} style={[s.chip, n === val && s.on]}>
            <Text style={{ color: n === val ? '#fff' : ink }}>{n}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: dark ? '#111' : '#eee' }}>
      <BlurTargetView ref={ref} style={StyleSheet.absoluteFill}>
        {(['light', 'dark'] as const).map(k => (
          <Image key={k} source={{ uri: `${R}${k}.jpg` }} resizeMode="cover"
            onLoad={() => mark(k, 'caricata')} onError={e => mark(k, 'errore: ' + e.nativeEvent.error)}
            style={[StyleSheet.absoluteFill, { opacity: (k === 'dark') === dark ? 1 : 0 }]} />
        ))}
      </BlurTargetView>
      <View style={[s.panel, { top: 90 }]}>
        <BlurView blurTarget={ref} intensity={blur} tint={dark ? 'dark' : 'light'}
          blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? `rgba(28,30,34,${op / 100})` : `rgba(255,255,255,${op / 100})` }]} />
        <View style={{ padding: 16 }}>
          <Text style={{ color: ink, fontSize: 20, fontWeight: '800' }}>T6 sfondo + blur</Text>
          <Text style={{ color: ink, marginTop: 6 }}>Light: {st.light}</Text>
          <Text style={{ color: ink }}>Dark: {st.dark}</Text>
          <View style={s.row}>
            {['Chiaro', 'Scuro'].map((t, i) => (
              <Pressable key={t} onPress={() => setDark(i === 1)} style={[s.chip, dark === (i === 1) && s.on]}>
                <Text style={{ color: dark === (i === 1) ? '#fff' : ink }}>{t}</Text>
              </Pressable>
            ))}
          </View>
          <Row label="Intensità blur" val={blur} set={setBlur} />
          <Row label="Opacità vetro %" val={op} set={setOp} />
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  panel: { position: 'absolute', left: 16, right: 16, borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.4)' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: 'rgba(127,127,127,0.25)' },
  on: { backgroundColor: '#8A6A3F' },
});
