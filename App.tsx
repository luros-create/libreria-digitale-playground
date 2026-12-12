// P000-C00 — Liquid Glass Technical Playground (ambiente sperimentale, separato dall'app).
// Prova: expo-blur (BlurView + BlurTargetView), expo-font (Inter / Inter Tight), safe area,
// boxShadow (anche interne), backgroundImage con gradienti, immagini remote da GitHub.
// Lo sfondo è temporaneo e serve solo a vedere la trasparenza: non va nell'app.
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Animated, Image, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { BlurTargetView, BlurView } from 'expo-blur';
import { useFonts } from 'expo-font';
import { Inter_400Regular, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { InterTight_600SemiBold, InterTight_800ExtraBold } from '@expo-google-fonts/inter-tight';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

const REPO = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/assets';
const BG = { light: `${REPO}/bg-light.jpg`, dark: `${REPO}/bg-dark.jpg` };
const COVER = `${REPO}/cover.jpg`;

type Mode = 'reale' | 'simulato' | 'opaco';
const T = {
  light: { bg: '#F5F3EF', surface: '#FFFFFF', tint: '255,255,255', border: 'rgba(255,255,255,0.75)', ink: '#202124', soft: '#5E5E5E', accent: '#947044', accentText: '#7A5B34', hi: 'rgba(255,255,255,0.9)', shadow: 'rgba(32,33,36,0.16)' },
  dark: { bg: '#111517', surface: '#1C1E22', tint: '28,30,34', border: 'rgba(255,255,255,0.18)', ink: '#F4F4F2', soft: '#A5A5A5', accent: '#D4AE76', accentText: '#D4AE76', hi: 'rgba(212,174,118,0.45)', shadow: 'rgba(0,0,0,0.35)' },
};
type Theme = typeof T.light;

export default function App() {
  return <SafeAreaProvider><Playground /></SafeAreaProvider>;
}

function Playground() {
  const [fontsOk, fontErr] = useFonts({ Inter_400Regular, Inter_600SemiBold, InterTight_600SemiBold, InterTight_800ExtraBold });
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [dark, setDark] = useState(false);
  const [mode, setMode] = useState<Mode>('reale');
  const [blur, setBlur] = useState(40);
  const [opacity, setOpacity] = useState(40);
  const [bgOk, setBgOk] = useState<boolean | null>(null);
  const [coverOk, setCoverOk] = useState<boolean | null>(null);
  const target = useRef<ComponentRef<typeof View>>(null);
  const scrollY = useRef(new Animated.Value(0)).current;
  const scrollNow = useRef(0);
  useEffect(() => { const id = scrollY.addListener(v => { scrollNow.current = v.value; }); return () => scrollY.removeListener(id); }, [scrollY]);
  const fps = useFps();
  const t = dark ? T.dark : T.light;
  const font = (f: string, fallback: 'normal' | '600' | '800') => (fontsOk ? { fontFamily: f } : { fontWeight: fallback });
  const bgUri = dark ? BG.dark : BG.light;
  const glass = { mode, blur, opacity, t, dark, target, bgUri, scrollY, scrollNow, win };
  const api = Platform.OS === 'android' ? Number(Platform.Version) : 0;

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {/* Solo lo sfondo è "bersaglio" del blur: i pannelli stanno fuori, così non sfocano sé stessi. */}
      <BlurTargetView ref={target} style={{ position: 'absolute', top: 0, left: 0, width: win.width, height: win.height + insets.top + insets.bottom }}>
        <Background dark={dark} uri={bgUri} onStatus={setBgOk} />
      </BlurTargetView>

      <Animated.ScrollView
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: true })}
        scrollEventThrottle={16}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 110, paddingHorizontal: 16, gap: 16 }}>
        <Text style={[{ fontSize: 32, color: t.ink, letterSpacing: -0.6 }, font('InterTight_800ExtraBold', '800')]}>Archivio</Text>

        <Glass {...glass} radius={18} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52 }}>
          <TextInput placeholder="Cerca titolo, autore, ISBN…" placeholderTextColor={t.soft} style={[{ flex: 1, paddingHorizontal: 16, color: t.ink, fontSize: 15, minHeight: 52 }, font('Inter_400Regular', 'normal')]} />
          <Text style={{ color: t.accent, paddingHorizontal: 16, fontSize: 18 }}>▥</Text>
        </Glass>

        <Glass {...glass} radius={24} style={{ padding: 16 }}>
          <Text style={[{ fontSize: 19, color: t.ink, marginBottom: 10 }, font('InterTight_600SemiBold', '600')]}>La collezione in numeri</Text>
          <View style={{ flexDirection: 'row' }}>
            {[['13', 'Volumi'], ['2', 'Serie'], ['0', 'Serie complete']].map(([n, l]) => (
              <View key={l} style={{ flex: 1 }}>
                <Text style={[{ fontSize: 26, color: t.ink }, font('Inter_600SemiBold', '600')]}>{n}</Text>
                <Text style={[{ fontSize: 13, color: t.soft }, font('Inter_400Regular', 'normal')]}>{l}</Text>
              </View>
            ))}
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
            <Text style={[{ fontSize: 13, color: t.soft }, font('Inter_400Regular', 'normal')]}>Valore di copertina ⓘ</Text>
            <Text style={[{ fontSize: 19, color: t.accentText }, font('Inter_600SemiBold', '600')]}>€ 369,90</Text>
          </View>
        </Glass>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          {[0, 1].map(i => (
            <Glass key={i} {...glass} radius={18} style={{ padding: 4, width: 128 }}>
              <View style={{ borderRadius: 6, boxShadow: `0px 3px 8px ${t.shadow}` }}>
                <Image source={{ uri: COVER }} onLoad={() => setCoverOk(true)} onError={() => setCoverOk(false)}
                  style={{ width: 120, height: 180, borderRadius: 6, backgroundColor: '#344B63' }} resizeMode="cover" />
              </View>
              <Text numberOfLines={2} style={[{ fontSize: 15, color: t.ink, marginTop: 6, paddingHorizontal: 4 }, font('Inter_600SemiBold', '600')]}>{i ? 'Un titolo bibliografico lungo su due righe' : 'Zombie 100'}</Text>
              <Text style={[{ fontSize: 12, color: t.soft, paddingHorizontal: 4, paddingBottom: 6 }, font('Inter_400Regular', 'normal')]}>Vol. {i + 1} · Manga</Text>
            </Glass>
          ))}
        </View>

        {/* Comandi della prova */}
        <View style={{ backgroundColor: t.surface, borderRadius: 18, padding: 14, gap: 6 }}>
          <Text style={[{ fontSize: 17, color: t.ink }, font('InterTight_600SemiBold', '600')]}>Comandi della prova</Text>
          <Segmented t={t} value={dark ? 'scuro' : 'chiaro'} options={['chiaro', 'scuro']} onChange={v => setDark(v === 'scuro')} />
          <Segmented t={t} value={mode} options={['reale', 'simulato', 'opaco']} onChange={v => setMode(v as Mode)} />
          <Slider t={t} label={`Intensità blur: ${blur}`} value={blur} onChange={setBlur} />
          <Slider t={t} label={`Opacità del vetro: ${opacity}%`} value={opacity} onChange={setOpacity} />
        </View>

        {/* Diagnostica: è quello che mi serve sapere dal telefono */}
        <View style={{ backgroundColor: t.surface, borderRadius: 18, padding: 14 }}>
          <Text style={[{ fontSize: 17, color: t.ink, marginBottom: 6 }, font('InterTight_600SemiBold', '600')]}>Diagnostica</Text>
          {[
            ['Sistema', Platform.OS === 'android' ? `Android, API ${api}` : `${Platform.OS} ${Platform.Version}`],
            ['Blur reale', Platform.OS === 'android' ? (api >= 31 ? 'disponibile (Android 12+)' : 'NO: Android < 12, mostra semitrasparente') : 'nativo'],
            ['Font Inter', fontErr ? `errore: ${fontErr.message}` : fontsOk ? 'caricati' : 'in caricamento…'],
            ['Safe area', `alto ${Math.round(insets.top)} · basso ${Math.round(insets.bottom)}`],
            ['Sfondo da GitHub', bgOk === null ? 'in caricamento…' : bgOk ? 'caricato' : 'non raggiungibile (uso sfondo disegnato)'],
            ['Copertina da GitHub', coverOk === null ? 'in caricamento…' : coverOk ? 'caricata' : 'non raggiungibile'],
            ['Fotogrammi al secondo', `${fps} (scorri per misurare)`],
          ].map(([k, v]) => (
            <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5, gap: 10 }}>
              <Text style={{ color: t.soft, fontSize: 13 }}>{k}</Text><Text style={{ color: t.ink, fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>{v}</Text>
            </View>
          ))}
        </View>
        {['Contenuto per lo scorrimento 1', 'Contenuto per lo scorrimento 2', 'Contenuto per lo scorrimento 3'].map(x => (
          <Glass key={x} {...glass} radius={18} style={{ padding: 16 }}>
            <Text style={[{ color: t.ink, fontSize: 15 }, font('Inter_400Regular', 'normal')]}>{x}: passa sotto la barra per vedere la sfocatura.</Text>
          </Glass>
        ))}
      </Animated.ScrollView>

      {/* Barra di navigazione flottante */}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, bottom: insets.bottom + 10 }}>
        <Glass {...glass} radius={28} fixed style={{ flexDirection: 'row', height: 66, alignItems: 'center' }}>
          {['Home', 'Libreria', '+', 'Serie', 'Profilo'].map((l, i) => (
            <View key={l} style={{ flex: 1, alignItems: 'center' }}>
              {l === '+' ? <View style={{ width: 48, height: 40, borderRadius: 12, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: dark ? '#111517' : '#fff', fontSize: 24 }}>+</Text></View>
                : <Text style={[{ fontSize: 12, color: i === 0 ? t.accentText : t.soft }, font('Inter_600SemiBold', '600')]}>{l}</Text>}
            </View>
          ))}
        </Glass>
      </View>
    </View>
  );
}

/* ---------- Vetro: reale (expo-blur), simulato (copia sfocata dello sfondo), opaco ---------- */
function Glass({ mode, blur, opacity, t, dark, target, bgUri, scrollY, scrollNow, win, radius, style, children, fixed }: {
  mode: Mode; blur: number; opacity: number; t: Theme; dark: boolean; target: React.RefObject<ComponentRef<typeof View> | null>; bgUri: string;
  scrollY: Animated.Value; scrollNow: React.RefObject<number>; win: { width: number; height: number }; radius: number; style?: object; children?: React.ReactNode; fixed?: boolean;
}) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [box, setBox] = useState({ x: 0, y: 0 });
  const a = opacity / 100;
  // Posizione della copia sfocata: segue lo scorrimento, così sembra lo sfondo visto attraverso il vetro.
  // Coordinate sullo schermo misurate con measureInWindow; per i pannelli che scorrono si somma lo scorrimento.
  const simY = fixed ? new Animated.Value(-box.y) : Animated.add(scrollY, -box.y);
  const measure = () => ref.current?.measureInWindow((x, y) => setBox({ x, y: fixed ? y : y + (scrollNow.current ?? 0) }));
  return (
    <View ref={ref} onLayout={measure}
      style={[{ borderRadius: radius, boxShadow: `0px 6px 18px ${t.shadow}` }, style]}>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius, overflow: 'hidden' }}>
        {mode === 'reale' && (
          <BlurView blurTarget={target} intensity={blur} tint={dark ? 'dark' : 'light'} blurMethod="dimezisBlurViewSdk31Plus"
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        )}
        {mode === 'simulato' && (
          <Animated.Image source={{ uri: bgUri }} blurRadius={Math.round(blur / 4)}
            style={{ position: 'absolute', top: 0, left: -box.x, width: win.width, height: win.height,
              transform: [{ translateY: simY }] }} resizeMode="cover" />
        )}
        <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: mode === 'opaco' ? t.surface : `rgba(${t.tint},${a})` }} />
        {mode !== 'opaco' && (
          <>
            {/* Spessore ottico: luce interna in alto, ombra interna in basso (boxShadow inset). */}
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius,
              boxShadow: `inset 0px 1px 0px ${t.hi}, inset 0px -1px 0px rgba(0,0,0,${dark ? 0.35 : 0.06})` }} />
            {/* Riflesso solo sul bordo: gradiente diagonale molto lieve. */}
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, height: '45%',
              backgroundImage: `linear-gradient(180deg, ${dark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.35)'} 0%, rgba(255,255,255,0) 100%)` }} />
          </>
        )}
      </View>
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: radius, borderWidth: 1, borderColor: mode === 'opaco' ? (dark ? '#34363B' : '#DED7CC') : t.border }} />
      {children}
    </View>
  );
}

/* ---------- Sfondo temporaneo: immagine da GitHub, altrimenti forme disegnate con testo nitido ---------- */
function Background({ dark, uri, onStatus }: { dark: boolean; uri: string; onStatus: (ok: boolean) => void }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  const cols = dark ? ['#5A4B32', '#2D3C52', '#4A2E2B', '#2B4537'] : ['#E2C9A1', '#A9B8CF', '#D9AFA6', '#B5CDB9'];
  return (
    <View style={{ flex: 1, backgroundColor: dark ? '#121619' : '#F0ECE6' }}>
      {cols.map((c, i) => <View key={c} style={{ position: 'absolute', left: (i % 2) * 180 - 60, top: i * 190 + 40, width: 300, height: 300, borderRadius: 150, backgroundColor: c }} />)}
      {Array.from({ length: 10 }, (_, i) => <Text key={i} style={{ position: 'absolute', top: 60 + i * 90, left: 24, fontSize: 30, fontWeight: '800', color: dark ? '#EDEDE8' : '#2A2A2E' }}>PROVA BLUR 0123</Text>)}
      {!failed && <Image source={{ uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover"
        onLoad={() => onStatus(true)} onError={() => { setFailed(true); onStatus(false); }} />}
    </View>
  );
}

/* ---------- Comandi senza librerie esterne ---------- */
function Slider({ t, label, value, onChange }: { t: Theme; label: string; value: number; onChange: (v: number) => void }) {
  const [w, setW] = useState(1);
  const set = (x: number) => onChange(Math.max(0, Math.min(100, Math.round((x / w) * 100))));
  return (
    <View>
      <Text style={{ color: t.ink, fontSize: 13, marginTop: 6 }}>{label}</Text>
      <View onLayout={e => setW(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false} onResponderGrant={e => set(e.nativeEvent.locationX)} onResponderMove={e => set(e.nativeEvent.locationX)}
        style={{ height: 44, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: t.soft, opacity: 0.4 }} />
        <View pointerEvents="none" style={{ position: 'absolute', height: 4, borderRadius: 2, width: `${value}%`, backgroundColor: t.accent }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: `${value}%`, marginLeft: -12, width: 24, height: 24, borderRadius: 12, backgroundColor: t.accent }} />
      </View>
    </View>
  );
}

function Segmented({ t, value, options, onChange }: { t: Theme; value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
      {options.map(o => (
        <Pressable key={o} onPress={() => onChange(o)} style={{ flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: value === o ? t.accent : t.soft, backgroundColor: value === o ? t.accent : 'transparent' }}>
          <Text style={{ color: value === o ? (t === T.dark ? '#111517' : '#FFFFFF') : t.ink, fontWeight: '600', fontSize: 14 }}>{o === 'reale' ? 'Blur reale' : o === 'simulato' ? 'Simulato' : o === 'opaco' ? 'Opaco' : o === 'chiaro' ? 'Chiaro' : 'Scuro'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Fotogrammi al secondo del thread JavaScript, aggiornati ogni secondo. */
function useFps() {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let frames = 0, last = Date.now(), raf = 0;
    const loop = () => { frames++; const now = Date.now(); if (now - last >= 1000) { setFps(frames); frames = 0; last = now; } raf = requestAnimationFrame(loop); };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return fps;
}
