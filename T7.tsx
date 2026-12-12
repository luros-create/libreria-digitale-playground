// P000-C00 · T7 Champagne Crystal Material Test (schermata sperimentale, indipendente dall'app).
// Home rappresentativa: ricerca, pannello statistico, card copertina, card serie, navigazione flottante.
// Materiale: blur reale (expo-blur) + tinta propria + bordo ottico + spessore (ombre interne) + riflessi (gradienti).
// Gli sfondi sono temporanei (GitHub, HTTPS) e non vanno nell'app.
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Image, Platform, Pressable, ScrollView, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { BlurTargetView, BlurView } from 'expo-blur';
import { useFonts } from 'expo-font';
import { Inter_400Regular, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { InterTight_600SemiBold, InterTight_800ExtraBold } from '@expo-google-fonts/inter-tight';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';

const REPO = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/assets';
const BG = { light: `${REPO}/bg-light.jpg`, dark: `${REPO}/bg-dark.jpg` };
// Copertina reale da Open Library (HTTPS pubblico); se non arriva si usa la copertina di prova del deposito.
const COVER_REAL = 'https://covers.openlibrary.org/b/isbn/9781569319017-L.jpg?default=false';
const COVER_TEST = `${REPO}/cover.jpg`;

/* ---------- Token sperimentali (non definitivi) ---------- */
const T = {
  light: { bg: '#F5F3EF', surface: '#FFFFFF', tint: '255,255,255', edge: '255,255,255', ink: '#202124', soft: '#5E5E5E', accent: '#947044', accentText: '#7A5B34', onAccent: '#FFFFFF', line: '#DED7CC', shadow: '32,33,36', glow: '255,255,255' },
  dark: { bg: '#111517', surface: '#1C1E22', tint: '28,30,34', edge: '255,255,255', ink: '#F4F4F2', soft: '#A5A5A5', accent: '#D4AE76', accentText: '#D4AE76', onAccent: '#111517', line: '#34363B', shadow: '0,0,0', glow: '212,174,118' },
};
type Theme = typeof T.light;
type Comp = 'panel' | 'card' | 'series' | 'search' | 'nav';
const COMPS: { k: Comp; label: string }[] = [
  { k: 'panel', label: 'Pannello' }, { k: 'card', label: 'Card' }, { k: 'series', label: 'Serie' }, { k: 'search', label: 'Ricerca' }, { k: 'nav', label: 'Nav' },
];
const RADIUS: Record<Comp, number> = { panel: 24, card: 18, series: 20, search: 18, nav: 28 };
type Params = Record<Comp, { blur: number; op: number }>;
// Valori iniziali dell'audit T6 (blur 0–100 come in T6, opacità %).
const START: Params = { panel: { blur: 30, op: 20 }, card: { blur: 20, op: 10 }, series: { blur: 25, op: 15 }, search: { blur: 35, op: 20 }, nav: { blur: 50, op: 25 } };
const START_FX = { reflex: 50, edge: 60, shadows: true, mode: 'reale' as 'reale' | 'opaco', tintMode: 'disaccoppiata' as 'disaccoppiata' | 'nativa', bg: 'foto' as 'foto' | 'gradiente' };
type Fx = typeof START_FX;

/** Tinta nativa di expo-blur su Android: alfa = intensità/100 × 0,78 (light) o 0,69 (dark). */
const nativeTint = (intensity: number, dark: boolean) => (intensity / 100) * (dark ? 0.69 : 0.78);
/**
 * Con tinta "disaccoppiata" il raggio resta identico (raggio = intensità / fattore di riduzione = blur/4)
 * ma l'intensità passata è 1, quindi la tinta nativa scende sotto l'1%: l'opacità la decide solo il cursore.
 */
const blurProps = (blur: number, fx: Fx) =>
  fx.tintMode === 'nativa' || blur === 0 || Platform.OS !== 'android' ? { intensity: blur, blurReductionFactor: 4 } : { intensity: 1, blurReductionFactor: 4 / blur };
const effective = (blur: number, op: number, fx: Fx, dark: boolean) => {
  if (fx.mode === 'opaco') return 100;
  const n = Platform.OS === 'android' ? nativeTint(blurProps(blur, fx).intensity, dark) : 0;
  return Math.round((1 - (1 - n) * (1 - op / 100)) * 100);
};

export default function App() {
  return <SafeAreaProvider><Home /></SafeAreaProvider>;
}

function Home() {
  const [fontsOk, fontErr] = useFonts({ Inter_400Regular, Inter_600SemiBold, InterTight_600SemiBold, InterTight_800ExtraBold });
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const [dark, setDark] = useState(false);
  const [p, setP] = useState<Params>(START);
  const [fx, setFx] = useState<Fx>(START_FX);
  const [sel, setSel] = useState<Comp | 'tutti'>('tutti');
  const [sheet, setSheet] = useState(false);
  const [bgState, setBgState] = useState('in caricamento');
  const [coverState, setCoverState] = useState('in caricamento');
  const [coverUri, setCoverUri] = useState(COVER_REAL);
  const target = useRef<ComponentRef<typeof View>>(null);
  const fps = useFps();
  const t = dark ? T.dark : T.light;
  const f = (name: string, w: '400' | '600' | '800') => (fontsOk ? { fontFamily: name } : { fontWeight: w });
  const api = Platform.OS === 'android' ? Number(Platform.Version) : 0;
  const g = (c: Comp) => ({ comp: c, blur: p[c].blur, op: p[c].op, fx, t, dark, target });

  const cur = sel === 'tutti' ? p.panel : p[sel];
  const setVal = (key: 'blur' | 'op', v: number) =>
    setP(prev => {
      const next = { ...prev };
      for (const c of sel === 'tutti' ? COMPS.map(x => x.k) : [sel]) next[c] = { ...next[c], [key]: v };
      return next;
    });
  const reset = () => { setP(START); setFx(START_FX); setSel('tutti'); };
  useEffect(() => setBgState('in caricamento'), [dark]);

  const navH = 64, navBottom = insets.bottom + 10;
  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      {/* T6-C01: indicatori della barra di stato chiari sul tema scuro e scuri sul tema chiaro. */}
      <StatusBar style={dark ? 'light' : 'dark'} />
      <BlurTargetView ref={target} style={{ position: 'absolute', top: 0, left: 0, width: win.width, height: win.height + insets.top + insets.bottom }}>
        <Background dark={dark} kind={fx.bg} onState={setBgState} />
      </BlurTargetView>

      <ScrollView scrollEventThrottle={16}
        contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: navBottom + navH + 24, paddingHorizontal: 16, gap: 14 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <Text style={[{ fontSize: 32, letterSpacing: -0.6, color: t.ink }, f('InterTight_800ExtraBold', '800')]}>Archivio</Text>
          <Text style={[{ fontSize: 13, color: t.soft, marginBottom: 6 }, f('Inter_400Regular', '400')]}>T7 · materiale</Text>
        </View>

        <Glass {...g('search')} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 50 }}>
          <Text style={{ color: t.soft, fontSize: 16, paddingLeft: 16 }}>⌕</Text>
          <TextInput placeholder="Cerca titolo, autore, codice…" placeholderTextColor={t.soft}
            style={[{ flex: 1, paddingHorizontal: 10, color: t.ink, fontSize: 15, minHeight: 50 }, f('Inter_400Regular', '400')]} />
          <View style={{ width: 1, height: 22, backgroundColor: t.line }} />
          <Text style={{ color: t.accentText, fontSize: 18, paddingHorizontal: 14 }}>▥</Text>
        </Glass>

        <Glass {...g('panel')} style={{ padding: 18 }}>
          <Text style={[{ fontSize: 19, color: t.ink, marginBottom: 12 }, f('InterTight_600SemiBold', '600')]}>La collezione in numeri</Text>
          <View style={{ flexDirection: 'row' }}>
            {[['128', 'Volumi'], ['14', 'Serie'], ['5', 'Complete']].map(([n, l], i) => (
              <View key={l} style={{ flex: 1, borderLeftWidth: i ? 1 : 0, borderColor: t.line, paddingLeft: i ? 12 : 0 }}>
                <Text style={[{ fontSize: 26, letterSpacing: -0.4, color: t.ink }, f('Inter_600SemiBold', '600')]}>{n}</Text>
                <Text style={[{ fontSize: 13, color: t.soft }, f('Inter_400Regular', '400')]}>{l}</Text>
              </View>
            ))}
          </View>
          <View style={{ height: 1, backgroundColor: t.line, marginVertical: 14, opacity: 0.7 }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <Text style={[{ fontSize: 13, color: t.soft }, f('Inter_400Regular', '400')]}>Valore di copertina*</Text>
            <Text style={[{ fontSize: 20, color: t.accentText }, f('Inter_600SemiBold', '600')]}>€ 1.284,60</Text>
          </View>
        </Glass>

        <Text style={[{ fontSize: 19, color: t.ink, marginTop: 4 }, f('InterTight_600SemiBold', '600')]}>Aggiunti di recente</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingRight: 16 }} style={{ marginHorizontal: -16, paddingLeft: 16, overflow: 'visible' }}>
          {[
            { title: 'One Piece', meta: 'Vol. 1 · Manga' },
            { title: 'Un titolo bibliografico originale piuttosto lungo', meta: 'Vol. 3 · Manga' },
            { title: 'Romanzo', meta: 'Libro' },
          ].map((it, i) => (
            <Glass key={i} {...g('card')} style={{ width: 136, padding: 8 }}>
              <Cover uri={i === 0 ? coverUri : COVER_TEST} t={t} w={120} h={180}
                onLoad={i === 0 ? () => setCoverState(coverUri === COVER_REAL ? 'reale (Open Library)' : 'di prova (GitHub)') : undefined}
                onError={i === 0 ? () => { if (coverUri === COVER_REAL) { setCoverUri(COVER_TEST); setCoverState('Open Library non raggiungibile, uso quella di prova'); } else setCoverState('errore'); } : undefined} />
              {/* HOME-C04: titolo del volume su max 2 righe, numero separato; mai il nome della serie al posto del titolo. */}
              <Text numberOfLines={2} style={[{ fontSize: 15, lineHeight: 19, color: t.ink, marginTop: 8, minHeight: 38 }, f('Inter_600SemiBold', '600')]}>{it.title}</Text>
              <Text style={[{ fontSize: 13, color: t.soft, marginTop: 2 }, f('Inter_400Regular', '400')]}>{it.meta}</Text>
            </Glass>
          ))}
        </ScrollView>

        <Text style={[{ fontSize: 19, color: t.ink, marginTop: 4 }, f('InterTight_600SemiBold', '600')]}>Serie in corso</Text>
        {[['One Piece', 7, 12], ['Serie di prova', 3, 10]].map(([name, have, tot]) => (
          <Glass key={String(name)} {...g('series')} style={{ flexDirection: 'row', padding: 12, gap: 14, alignItems: 'center' }}>
            <View style={{ width: 70, height: 84 }}>
              {[2, 1, 0].map(k => (
                <View key={k} style={{ position: 'absolute', left: k * 9, top: k * 3 }}>
                  <Cover uri={COVER_TEST} t={t} w={48} h={72} small />
                </View>
              ))}
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2} style={[{ fontSize: 16, color: t.ink }, f('InterTight_600SemiBold', '600')]}>{name}</Text>
              <Text style={[{ fontSize: 13, color: t.soft, marginTop: 2 }, f('Inter_400Regular', '400')]}>{have} di {tot} volumi · mancano {Number(tot) - Number(have)}</Text>
              <View style={{ height: 5, borderRadius: 3, backgroundColor: `rgba(${t.shadow},0.12)`, marginTop: 10, overflow: 'hidden' }}>
                <View style={{ width: `${(Number(have) / Number(tot)) * 100}%`, height: 5, borderRadius: 3, backgroundColor: t.accent }} />
              </View>
            </View>
          </Glass>
        ))}

        <Diagnostics t={t} rows={[
          ['Sistema', Platform.OS === 'android' ? `Android API ${api}` : `${Platform.OS} ${Platform.Version}`],
          ['Blur reale', Platform.OS === 'android' ? (api >= 31 ? 'disponibile' : 'NO (Android < 12)') : 'nativo'],
          ['Font', fontErr ? `errore: ${fontErr.message}` : fontsOk ? 'Inter e Inter Tight caricati' : 'in caricamento'],
          ['Safe area', `alto ${Math.round(insets.top)} · basso ${Math.round(insets.bottom)} · sx ${Math.round(insets.left)} · dx ${Math.round(insets.right)}`],
          ['Sfondo', bgState],
          ['Copertina', coverState],
          ['FPS (thread JS)', `${fps}`],
        ]} f={f} />
        {[1, 2, 3].map(i => (
          <Glass key={i} {...g('panel')} style={{ padding: 16 }}>
            <Text style={[{ fontSize: 15, color: t.ink }, f('Inter_400Regular', '400')]}>Contenuto {i}: fai scorrere sotto la barra di navigazione per controllare che il blur si aggiorni.</Text>
          </Glass>
        ))}
        <Text style={[{ fontSize: 12, color: t.soft, textAlign: 'center' }, f('Inter_400Regular', '400')]}>Fine del contenuto</Text>
      </ScrollView>

      {/* Navigazione flottante */}
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 14, right: 14, bottom: navBottom }}>
        <Glass {...g('nav')} style={{ flexDirection: 'row', height: navH, alignItems: 'center', paddingHorizontal: 6 }}>
          {['Home', 'Libreria', '+', 'Serie', 'Profilo'].map((l, i) => (
            <View key={l} style={{ flex: 1, alignItems: 'center' }}>
              {l === '+'
                ? <View style={{ width: 50, height: 40, borderRadius: 14, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center', boxShadow: fx.shadows ? `0px 4px 10px rgba(${t.shadow},0.25)` : undefined }}><Text style={{ color: t.onAccent, fontSize: 24, lineHeight: 26 }}>+</Text></View>
                : <><View style={{ width: 18, height: 18, borderRadius: i === 0 ? 5 : 9, borderWidth: 2, borderColor: i === 0 ? t.accentText : t.soft, marginBottom: 3 }} />
                  <Text style={[{ fontSize: 11, color: i === 0 ? t.accentText : t.soft }, f('Inter_600SemiBold', '600')]}>{l}</Text></>}
            </View>
          ))}
        </Glass>
      </View>

      {/* Pulsante dei controlli sperimentali (non fa parte del design) */}
      <Pressable onPress={() => setSheet(s => !s)} style={{ position: 'absolute', right: 16, bottom: navBottom + navH + 12, minHeight: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: t.ink, justifyContent: 'center' }}>
        <Text style={{ color: t.bg, fontWeight: '700' }}>{sheet ? 'Chiudi' : 'Regola'}</Text>
      </Pressable>

      {sheet && (
        <View style={{ position: 'absolute', left: 8, right: 8, top: insets.top + win.height * 0.38, bottom: navBottom + navH + 64, backgroundColor: t.surface, borderRadius: 20, borderWidth: 1, borderColor: t.line, boxShadow: `0px 8px 30px rgba(${t.shadow},0.3)` }}>
          <ScrollView contentContainerStyle={{ padding: 14, gap: 8 }}>
            <Seg t={t} value={dark ? 'Scuro' : 'Chiaro'} options={['Chiaro', 'Scuro']} onChange={v => setDark(v === 'Scuro')} />
            <Seg t={t} value={fx.mode === 'reale' ? 'Vetro' : 'Fallback opaco'} options={['Vetro', 'Fallback opaco']} onChange={v => setFx({ ...fx, mode: v === 'Vetro' ? 'reale' : 'opaco' })} />
            <Text style={{ color: t.soft, fontSize: 12, marginTop: 6 }}>Componente da regolare</Text>
            <Seg t={t} small value={sel === 'tutti' ? 'Tutti' : COMPS.find(c => c.k === sel)!.label} options={['Tutti', ...COMPS.map(c => c.label)]}
              onChange={v => setSel(v === 'Tutti' ? 'tutti' : COMPS.find(c => c.label === v)!.k)} />
            <Slider t={t} label={`Blur: ${cur.blur}`} value={cur.blur} onChange={v => setVal('blur', v)} />
            <Slider t={t} label={`Opacità: ${cur.op}%`} value={cur.op} onChange={v => setVal('op', v)} />
            <Slider t={t} label={`Riflessi: ${fx.reflex}`} value={fx.reflex} onChange={v => setFx({ ...fx, reflex: v })} />
            <Slider t={t} label={`Bordo ottico: ${fx.edge}`} value={fx.edge} onChange={v => setFx({ ...fx, edge: v })} />
            <Seg t={t} value={fx.shadows ? 'Ombre sì' : 'Ombre no'} options={['Ombre sì', 'Ombre no']} onChange={v => setFx({ ...fx, shadows: v === 'Ombre sì' })} />
            <Text style={{ color: t.soft, fontSize: 12, marginTop: 6 }}>Diagnosi T6-C02 / C03</Text>
            <Seg t={t} value={fx.tintMode === 'disaccoppiata' ? 'Tinta disaccoppiata' : 'Tinta nativa'} options={['Tinta disaccoppiata', 'Tinta nativa']} onChange={v => setFx({ ...fx, tintMode: v === 'Tinta nativa' ? 'nativa' : 'disaccoppiata' })} />
            <Seg t={t} value={fx.bg === 'foto' ? 'Sfondo foto' : 'Sfondo gradiente'} options={['Sfondo foto', 'Sfondo gradiente']} onChange={v => setFx({ ...fx, bg: v === 'Sfondo foto' ? 'foto' : 'gradiente' })} />
            <View style={{ backgroundColor: t.bg, borderRadius: 12, padding: 10, marginTop: 4 }}>
              {COMPS.map(c => (
                <Text key={c.k} style={{ color: t.ink, fontSize: 12, fontVariant: ['tabular-nums'] }}>
                  {c.label}: blur {p[c.k].blur} · opacità {p[c.k].op}% · opacità effettiva {effective(p[c.k].blur, p[c.k].op, fx, dark)}%
                </Text>
              ))}
              <Text style={{ color: t.soft, fontSize: 11, marginTop: 4 }}>Riflessi {fx.reflex} · bordo {fx.edge} · ombre {fx.shadows ? 'sì' : 'no'} · tinta {fx.tintMode}</Text>
            </View>
            <Pressable onPress={reset} style={{ minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: t.accent, alignItems: 'center', justifyContent: 'center', marginTop: 4 }}>
              <Text style={{ color: t.accentText, fontWeight: '700' }}>Ripristina valori iniziali</Text>
            </Pressable>
          </ScrollView>
        </View>
      )}
    </View>
  );
}

/* ---------- Materiale cristallo ---------- */
function Glass({ comp, blur, op, fx, t, dark, target, style, children }: {
  comp: Comp; blur: number; op: number; fx: Fx; t: Theme; dark: boolean;
  target: React.RefObject<ComponentRef<typeof View> | null>; style?: object; children?: ReactNode;
}) {
  const r = RADIUS[comp];
  const opaque = fx.mode === 'opaco';
  const floating = comp === 'nav';
  const e = fx.edge / 100, rf = fx.reflex / 100;
  const full = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, borderRadius: r };
  // Ombra esterna a due livelli: contatto stretto + diffusione morbida (profondità senza effetto plastica).
  const shadow = !fx.shadows ? undefined
    : `0px ${floating ? 10 : 6}px ${floating ? 28 : 20}px rgba(${t.shadow},${dark ? 0.38 : 0.10}), 0px 1px 3px rgba(${t.shadow},${dark ? 0.30 : 0.06})`;
  return (
    <View style={[{ borderRadius: r, boxShadow: shadow }, style]}>
      <View pointerEvents="none" style={[full, { overflow: 'hidden' }]}>
        {!opaque && blur > 0 && (
          <BlurView blurTarget={target} {...blurProps(blur, fx)} tint={dark ? 'dark' : 'light'} blurMethod="dimezisBlurViewSdk31Plus" style={full} />
        )}
        {/* Tinta propria: l'unico livello governato dal cursore Opacità. */}
        <View style={[full, { backgroundColor: opaque ? t.surface : `rgba(${t.tint},${op / 100})` }]} />
        {!opaque && rf > 0 && (
          <>
            {/* Riflesso diagonale molto lieve sul corpo del vetro. */}
            <View style={[full, { backgroundImage: `linear-gradient(135deg, rgba(${t.glow},${(dark ? 0.10 : 0.22) * rf}) 0%, rgba(${t.glow},0) 42%, rgba(${t.glow},0) 70%, rgba(${t.glow},${(dark ? 0.05 : 0.10) * rf}) 100%)` }]} />
            {/* Filo speculare sul bordo superiore: più intenso al centro, svanisce verso gli angoli. */}
            <View style={{ position: 'absolute', top: 0, left: r * 0.6, right: r * 0.6, height: 1,
              backgroundImage: `linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,${(dark ? 0.55 : 0.95) * rf}) 50%, rgba(255,255,255,0) 100%)` }} />
          </>
        )}
        {!opaque && e > 0 && (
          // Spessore ottico: luce interna in alto, bagliore interno diffuso, ombra interna sul bordo basso.
          <View style={[full, { boxShadow: `inset 0px 1px 0px rgba(${t.edge},${(dark ? 0.22 : 0.70) * e}), inset 0px 0px 14px rgba(${t.glow},${(dark ? 0.06 : 0.16) * e}), inset 0px -1px 0px rgba(0,0,0,${(dark ? 0.40 : 0.07) * e})` }]} />
        )}
      </View>
      {/* Bordo ottico 1 dp */}
      <View pointerEvents="none" style={[full, { borderWidth: 1, borderColor: opaque ? t.line : `rgba(${t.edge},${(dark ? 0.16 : 0.55) * e + 0.04})` }]} />
      {children}
    </View>
  );
}

function Cover({ uri, t, w, h, small, onLoad, onError }: { uri: string; t: Theme; w: number; h: number; small?: boolean; onLoad?: () => void; onError?: () => void }) {
  // Copertina sempre opaca, senza velature: solo un'ombra di appoggio.
  return (
    <View style={{ borderRadius: small ? 4 : 6, boxShadow: `0px ${small ? 2 : 4}px ${small ? 5 : 10}px rgba(${t.shadow},0.28)`, backgroundColor: '#2E3A48' }}>
      <Image source={{ uri }} onLoad={onLoad} onError={onError} resizeMode="cover" style={{ width: w, height: h, borderRadius: small ? 4 : 6 }} />
    </View>
  );
}

/* ---------- Sfondo temporaneo: foto JPEG da GitHub oppure gradiente disegnato (senza compressione) ---------- */
function Background({ dark, kind, onState }: { dark: boolean; kind: 'foto' | 'gradiente'; onState: (s: string) => void }) {
  if (kind === 'gradiente') {
    return (
      <View style={{ flex: 1, backgroundImage: dark
        ? 'linear-gradient(160deg, #2A2418 0%, #141A22 45%, #2B1D1B 75%, #10161A 100%)'
        : 'linear-gradient(160deg, #EBDDC4 0%, #CFD7E4 45%, #E8CFC8 75%, #F4F0E8 100%)' }}>
        {Array.from({ length: 9 }, (_, i) => (
          <Text key={i} style={{ position: 'absolute', top: 70 + i * 100, left: 24, fontSize: 28, fontWeight: '800', color: dark ? '#EDEDE8' : '#2A2A2E', opacity: 0.85 }}>GRADIENTE 0123</Text>
        ))}
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: dark ? '#121619' : '#F0ECE6' }}>
      <Image key={dark ? 'd' : 'l'} source={{ uri: dark ? BG.dark : BG.light }} resizeMode="cover" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        onLoad={() => onState(`${dark ? 'Dark' : 'Light'} caricato`)} onError={ev => onState(`errore: ${ev.nativeEvent.error}`)} />
    </View>
  );
}

function Diagnostics({ t, rows, f }: { t: Theme; rows: string[][]; f: (n: string, w: '400' | '600' | '800') => object }) {
  return (
    <View style={{ backgroundColor: t.surface, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: t.line }}>
      <Text style={[{ fontSize: 16, color: t.ink, marginBottom: 6 }, f('InterTight_600SemiBold', '600')]}>Diagnostica</Text>
      {rows.map(([k, v]) => (
        <View key={k} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: 10 }}>
          <Text style={{ color: t.soft, fontSize: 13 }}>{k}</Text>
          <Text style={{ color: t.ink, fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

/* ---------- Comandi senza librerie esterne ---------- */
function Slider({ t, label, value, onChange }: { t: Theme; label: string; value: number; onChange: (v: number) => void }) {
  const [w, setW] = useState(1);
  const set = (x: number) => onChange(Math.max(0, Math.min(100, Math.round((x / w) * 100))));
  return (
    <View>
      <Text style={{ color: t.ink, fontSize: 13, fontVariant: ['tabular-nums'] }}>{label}</Text>
      <View onLayout={ev => setW(ev.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false} onResponderGrant={ev => set(ev.nativeEvent.locationX)} onResponderMove={ev => set(ev.nativeEvent.locationX)}
        style={{ height: 40, justifyContent: 'center' }}>
        <View pointerEvents="none" style={{ height: 4, borderRadius: 2, backgroundColor: t.line }} />
        <View pointerEvents="none" style={{ position: 'absolute', height: 4, borderRadius: 2, width: `${value}%`, backgroundColor: t.accent }} />
        <View pointerEvents="none" style={{ position: 'absolute', left: `${value}%`, marginLeft: -11, width: 22, height: 22, borderRadius: 11, backgroundColor: t.accent }} />
      </View>
    </View>
  );
}

function Seg({ t, value, options, onChange, small }: { t: Theme; value: string; options: string[]; onChange: (v: string) => void; small?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {options.map(o => {
        const on = value === o;
        return (
          <Pressable key={o} onPress={() => onChange(o)} style={{ flexGrow: 1, minHeight: 40, paddingHorizontal: small ? 8 : 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: on ? t.accent : t.line, backgroundColor: on ? t.accent : 'transparent' }}>
            <Text style={{ color: on ? t.onAccent : t.ink, fontWeight: '600', fontSize: small ? 12 : 13 }}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Fotogrammi al secondo del thread JavaScript (indicativo: il blur gira sul thread grafico). */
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
