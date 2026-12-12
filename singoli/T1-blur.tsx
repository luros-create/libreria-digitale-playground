// T1 — solo expo-blur (BlurView + BlurTargetView). Nessun'altra dipendenza.
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { BlurTargetView, BlurView, type BlurMethod } from 'expo-blur';

export default function App() {
  const target = useRef<ComponentRef<typeof View>>(null);
  const [intensity, setIntensity] = useState(50);
  const [method, setMethod] = useState<BlurMethod>('dimezisBlurViewSdk31Plus');
  const api = Platform.OS === 'android' ? Number(Platform.Version) : 0;
  return (
    <View style={{ flex: 1, backgroundColor: '#F0ECE6' }}>
      <BlurTargetView ref={target} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        {['#E2C9A1', '#A9B8CF', '#D9AFA6', '#B5CDB9'].map((c, i) => <View key={c} style={{ position: 'absolute', left: (i % 2) * 160 - 40, top: i * 170 + 60, width: 260, height: 260, borderRadius: 130, backgroundColor: c }} />)}
        {Array.from({ length: 12 }, (_, i) => <Text key={i} style={{ position: 'absolute', top: 50 + i * 70, left: 20, fontSize: 28, fontWeight: '800', color: '#2A2A2E' }}>PROVA BLUR 0123</Text>)}
      </BlurTargetView>
      <View style={{ position: 'absolute', top: 220, left: 24, right: 24, height: 220, borderRadius: 24, overflow: 'hidden' }}>
        <BlurView blurTarget={target} intensity={intensity} tint="light" blurMethod={method} style={{ flex: 1, padding: 20 }}>
          <Text style={{ fontSize: 18, fontWeight: '700' }}>T1 · expo-blur</Text>
          <Text>Android API {api || Platform.OS} · metodo {method} · intensità {intensity}</Text>
          <Text style={{ marginTop: 8 }}>Se le scritte dietro questo riquadro sono sfocate, il blur reale funziona.</Text>
        </BlurView>
      </View>
      <View style={{ position: 'absolute', bottom: 40, left: 16, right: 16, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[10, 30, 50, 80, 100].map(v => <Pressable key={v} onPress={() => setIntensity(v)} style={{ flex: 1, padding: 12, borderRadius: 10, backgroundColor: v === intensity ? '#947044' : '#fff' }}><Text style={{ textAlign: 'center', color: v === intensity ? '#fff' : '#202124' }}>{v}</Text></Pressable>)}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['dimezisBlurViewSdk31Plus', 'dimezisBlurView', 'none'] as BlurMethod[]).map(m => <Pressable key={m} onPress={() => setMethod(m)} style={{ flex: 1, padding: 12, borderRadius: 10, backgroundColor: m === method ? '#947044' : '#fff' }}><Text style={{ textAlign: 'center', fontSize: 11, color: m === method ? '#fff' : '#202124' }}>{m}</Text></Pressable>)}
        </View>
      </View>
    </View>
  );
}
