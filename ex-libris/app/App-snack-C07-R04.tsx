// Libreria Digitale - versione in un solo file per Expo Snack (generata da tools/bundle.py)
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { type ComponentRef, type RefObject, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, AppState, BackHandler, Easing, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Share, type StyleProp, StyleSheet, Switch, Text, TextInput, type TextStyle, View, type ViewStyle, useColorScheme, useWindowDimensions } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Inter_400Regular } from '@expo-google-fonts/inter';
import { Inter_600SemiBold } from '@expo-google-fonts/inter';
import { InterTight_600SemiBold } from '@expo-google-fonts/inter-tight';
import { InterTight_800ExtraBold } from '@expo-google-fonts/inter-tight';
import { BlurTargetView, BlurView } from 'expo-blur';
import { StatusBar } from 'expo-status-bar';
import { type BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera';

/* ===== src/codes.ts ===== */
// Riconoscimento e classificazione dei codici stampati su libri, manga, fumetti e albi spillati.
// Modulo puro (niente React Native) per poterlo testare con Jest.

type ItemKind =
  | 'libro' | 'manga' | 'comics' | 'fumetto' | 'spillato' | 'graphic_novel' | 'light_novel' | 'artbook'
  | 'rivista' | 'manuale' | 'omnibus' | 'altro';

type CodeCategory =
  | 'STANDARD_ISBN' // 978/979: libri, manga e fumetti da libreria
  | 'JP_MANGA_JAN' // 9784...: libri giapponesi (quasi sempre tankobon)
  | 'JP_MAGAZINE' // 491...: riviste giapponesi
  | 'IT_NEWSSTAND_ISSN' // 977...: periodici da edicola (spillati, manga da edicola)
  | 'USA_COMIC_UPC' // UPC-A a 12 cifre: comic book americani
  | 'ISBN10' // vecchi ISBN a 10 caratteri digitati a mano
  | 'QR'
  | 'GENERIC_EAN'
  | 'INVALID';

interface ParsedCode {
  raw: string;
  category: CodeCategory;
  /** Codice principale normalizzato (EAN-13, UPC-A o testo QR). */
  main: string;
  /** Supplemento a 2 o 5 cifre (numero dell'uscita), se noto. */
  addon?: string;
  isbn13?: string;
  isbn10?: string;
  issn?: string;
  /** Per i 977: cifre 11-12 (variante di prezzo/edizione). */
  issnVariant?: string;
  /** Numero dell'albo ricavato dal supplemento, se presente. */
  issueNumber?: number;
  /** Tipo ipotizzato prima di cercare i dati. */
  guessedKind: ItemKind;
  checksumOk: boolean;
  /** Spiegazione breve in italiano da mostrare all'utente. */
  note: string;
}

const onlyDigits = (s: string) => s.replace(/[^0-9]/g, '');

function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

function isValidEan13(code: string): boolean {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === Number(code[12]);
}

function isValidUpcA(code: string): boolean {
  return /^\d{12}$/.test(code) && isValidEan13('0' + code);
}

function isbn10CheckChar(first9: string): string {
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(first9[i]) * (10 - i);
  const c = (11 - (sum % 11)) % 11;
  return c === 10 ? 'X' : String(c);
}

function isValidIsbn10(code: string): boolean {
  const c = code.toUpperCase();
  return /^\d{9}[\dX]$/.test(c) && isbn10CheckChar(c.slice(0, 9)) === c[9];
}

function isbn10To13(isbn10: string): string {
  const base = '978' + isbn10.slice(0, 9);
  return base + ean13CheckDigit(base);
}

function isbn13To10(isbn13: string): string | undefined {
  if (!isbn13.startsWith('978')) return undefined; // i 979 non hanno ISBN-10
  const core = isbn13.slice(3, 12);
  return core + isbn10CheckChar(core);
}

function issnCheckChar(first7: string): string {
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(first7[i]) * (8 - i);
  const c = (11 - (sum % 11)) % 11;
  return c === 10 ? 'X' : String(c);
}

/** Da EAN-13 977 ricava l'ISSN (formato 1234-5678). */
function issnFromEan(ean: string): string {
  const core = ean.slice(3, 10);
  const full = core + issnCheckChar(core);
  return `${full.slice(0, 4)}-${full.slice(4)}`;
}

/**
 * Analizza un codice letto dalla fotocamera o digitato.
 * `addon` è il supplemento EAN-2/EAN-5 (le fotocamere del telefono non lo leggono:
 * l'utente lo digita o lo legge l'AI dalla foto).
 */
function parseCode(input: string, opts: { addon?: string; isQr?: boolean } = {}): ParsedCode {
  const raw = input.trim();
  const addon = opts.addon ? onlyDigits(opts.addon) || undefined : undefined;
  const base = { raw, addon };

  // Codice EAN con supplemento attaccato (es. "9771121580006 01" o 15/18 cifre).
  const digitsAll = onlyDigits(raw);
  if (!opts.isQr && !addon && (digitsAll.length === 15 || digitsAll.length === 18) && /^[\d\s-]+$/.test(raw)) {
    return parseCode(digitsAll.slice(0, 13), { addon: digitsAll.slice(13) });
  }

  const compact = raw.replace(/[\s-]/g, '').toUpperCase();

  if (opts.isQr || !/^[\dX]+$/.test(compact)) {
    // Un QR può contenere comunque un ISBN.
    const m = raw.match(/97[89]\d{10}/);
    if (m && isValidEan13(m[0])) return parseCode(m[0], { addon });
    return { ...base, category: 'QR', main: raw, guessedKind: 'altro', checksumOk: true, note: 'QR code: contenuto testuale, nessun database standard.' };
  }

  if (compact.length === 10 && isValidIsbn10(compact)) {
    const isbn13 = isbn10To13(compact);
    return { ...parseCode(isbn13, { addon }), raw, category: 'ISBN10', isbn10: compact, note: 'ISBN-10 convertito in ISBN-13.' };
  }

  let code = compact;
  if (code.length === 12) {
    if (!isValidUpcA(code)) return invalid(raw, 'UPC-A con cifra di controllo errata.');
    const issue = addon && addon.length === 5 ? Number(addon.slice(0, 3)) : undefined;
    return {
      ...base, category: 'USA_COMIC_UPC', main: code, issueNumber: issue, guessedKind: 'comics', checksumOk: true,
      note: addon
        ? `UPC americano: albo n. ${issue ?? '?'}${addon.length === 5 ? `, copertina ${addon[3]}, stampa ${addon[4]}` : ''}.`
        : 'UPC americano: digita le 5 cifre piccole a destra per sapere numero, variant e ristampa.',
    };
  }
  if (code.length === 8) {
    return { ...base, category: 'GENERIC_EAN', main: code, guessedKind: 'altro', checksumOk: true, note: 'EAN-8: codice prodotto breve, raro sui libri.' };
  }
  if (code.length !== 13) return invalid(raw, `Lunghezza non riconosciuta (${code.length} cifre).`);
  if (!isValidEan13(code)) return invalid(raw, 'EAN-13 con cifra di controllo errata: riprova la scansione.');

  if (code.startsWith('978') || code.startsWith('979')) {
    const jp = code.startsWith('9784');
    const it = code.startsWith('97888') || code.startsWith('97912');
    return {
      ...base, category: jp ? 'JP_MANGA_JAN' : 'STANDARD_ISBN', main: code, isbn13: code, isbn10: isbn13To10(code),
      guessedKind: jp ? 'manga' : 'libro', checksumOk: true,
      note: jp ? 'ISBN giapponese: probabilmente un manga in edizione originale.' : it ? 'ISBN italiano.' : 'ISBN.',
    };
  }
  if (code.startsWith('977')) {
    const issn = issnFromEan(code);
    return {
      ...base, category: 'IT_NEWSSTAND_ISSN', main: code, issn, issnVariant: code.slice(10, 12),
      issueNumber: addon ? Number(addon) : undefined, guessedKind: 'spillato', checksumOk: true,
      note: `Periodico da edicola, ISSN ${issn}.` + (addon ? ` Uscita n. ${Number(addon)}.` : ' Digita il numero piccolo a destra del codice (n. uscita).'),
    };
  }
  if (code.startsWith('491')) {
    return { ...base, category: 'JP_MAGAZINE', main: code, guessedKind: 'rivista', checksumOk: true, note: 'Rivista giapponese.' };
  }
  if (code.startsWith('0')) {
    return parseCode(code.slice(1), { addon }); // UPC-A letto come EAN-13
  }
  return { ...base, category: 'GENERIC_EAN', main: code, guessedKind: 'altro', checksumOk: true, note: 'EAN-13 generico (non ISBN/ISSN).' };
}

function invalid(raw: string, note: string): ParsedCode {
  return { raw, category: 'INVALID', main: raw, guessedKind: 'altro', checksumOk: false, note };
}

const MANGA_PUBLISHERS = [
  'star comics', 'planet manga', 'j-pop', 'jpop', 'edizioni bd', 'goen', 'dynit', 'flashbook', 'hikari', 'magic press',
  'kodansha', 'shueisha', 'shogakukan', 'kadokawa', 'square enix', 'hakusensha', 'viz', 'yen press', 'seven seas', 'kana', 'glénat manga',
  '講談社', '集英社', '小学館', 'kappa', 'toshokan', 'coconino manga', 'oblomov',
];
const COMIC_PUBLISHERS = [
  'bonelli', 'panini comics', 'marvel', 'dc comics', 'bao publishing', 'tunué', 'tunue', 'saldapress', 'image comics',
  'dark horse', 'idw', 'boom', 'disney', 'astorina', 'cosmo', 'edizioni npe', 'coconino', 'rw edizioni', 'lion',
];

/** Tipi generici: "libro" è solo la stima di un ISBN 978/979, "altro" è sconosciuto. */
const GENERIC_KINDS: ItemKind[] = ['libro', 'altro'];

/**
 * Sceglie la tipologia: quella dichiarata (archivio comune, AI) vince se è specifica;
 * se è solo generica ("libro") e l'editore o le categorie indicano altro (es. J-POP → manga), vince la correzione.
 */
function bestKind(declared: ItemKind | null | undefined, refined: ItemKind): ItemKind {
  if (declared && !GENERIC_KINDS.includes(declared)) return declared;
  if (!GENERIC_KINDS.includes(refined)) return refined;
  return declared ?? refined;
}

/** Raffina il tipo con i dati trovati online (editore, categorie, titolo). */
function refineKind(parsed: ParsedCode, meta: { publisher?: string; categories?: string[]; title?: string }): ItemKind {
  const text = [meta.publisher, ...(meta.categories ?? []), meta.title].filter(Boolean).join(' ').toLowerCase();
  if (/manga|manhwa|manhua|tankobon/.test(text) || MANGA_PUBLISHERS.some(p => text.includes(p))) return 'manga';
  if (parsed.category === 'IT_NEWSSTAND_ISSN') return 'spillato';
  if (/light novel/.test(text)) return 'light_novel';
  if (/artbook|art book|illustrations/.test(text)) return 'artbook';
  if (/omnibus/.test(text)) return 'omnibus';
  if (/graphic novel|bande dessin/.test(text)) return 'graphic_novel';
  if (parsed.category === 'USA_COMIC_UPC' || /marvel|dc comics|image comics|dark horse|idw|boom/.test(text)) return 'comics';
  if (/comic|fumett/.test(text) || COMIC_PUBLISHERS.some(p => text.includes(p))) return 'fumetto';
  return parsed.guessedKind;
}

/* ===== src/types.ts ===== */
type PhotoSlot = 'copertina' | 'retro' | 'crediti';
interface VolumePhotos { copertina?: string; copertinaOriginale?: string; retro?: string; crediti?: string }

/** Ruoli delle persone che hanno lavorato all'opera. */
type Role =
  | 'autore' | 'sceneggiatore' | 'disegnatore' | 'illustratore' | 'copertinista' | 'colorista'
  | 'letterista' | 'traduttore' | 'curatore' | 'autore_originale' | 'altro';

const ROLES: { k: Role; label: string }[] = [
  { k: 'autore', label: 'Autore' }, { k: 'sceneggiatore', label: 'Sceneggiatore' }, { k: 'disegnatore', label: 'Disegnatore' },
  { k: 'illustratore', label: 'Illustratore' }, { k: 'copertinista', label: 'Copertinista' }, { k: 'colorista', label: 'Colorista' },
  { k: 'letterista', label: 'Letterista' }, { k: 'traduttore', label: 'Traduttore' }, { k: 'curatore', label: 'Curatore' },
  { k: 'autore_originale', label: 'Opera originale' }, { k: 'altro', label: 'Altro' },
];

interface Contributor { name: string; role: Role }

/** Canale di vendita dell'edizione. */
type Channel = 'libreria' | 'fumetteria' | 'edicola' | 'digitale' | 'altro';
type Binding = 'brossura' | 'cartonato' | 'spillato' | 'tankobon' | 'deluxe' | 'tascabile' | 'altro';
type Condition = 'nuovo' | 'ottimo' | 'buono' | 'discreto' | 'rovinato';
type ReadStatus = 'da_leggere' | 'in_lettura' | 'letto';

type Source = 'archivio_comune' | 'google_books' | 'open_library' | 'openbd' | 'serie_memorizzata' | 'ai_copertina' | 'ai_colophon' | 'manuale';

/**
 * Scheda "DNA": tutto quello che descrive l'opera, questa edizione e la tua copia.
 * Tutti i campi tranne id/kind/title/source/addedAt sono facoltativi: si riempiono dai database,
 * dall'AI (copertina o pagina dei crediti) oppure a mano.
 */
interface LibraryItem {
  id: string;
  kind: ItemKind;

  // --- Opera ---
  title: string;
  subtitle?: string;
  originalTitle?: string;
  series?: string;
  issueNumber?: number; // numero dell'albo / volume
  totalInSeries?: number; // es. "volume 3 di 12"
  contributors?: Contributor[];
  /** @deprecated v1: sostituito da contributors (convertito al caricamento). */
  authors?: string[];
  plot?: string;
  genres?: string[];
  demographic?: string; // shonen, seinen, young adult...
  originalLanguage?: string;
  countryOfOrigin?: string;

  // --- Date ---
  writtenYear?: string; // anno di stesura / copyright originale
  firstPublishedDate?: string; // prima pubblicazione assoluta dell'opera
  publishedDate?: string; // uscita di QUESTA edizione
  printedDate?: string; // "finito di stampare"
  coverDate?: string; // data di copertina (albi da edicola)
  /** @deprecated v1: anno di pubblicazione, convertito in publishedDate. */
  year?: string;

  // --- Questa edizione ---
  publisher?: string;
  imprint?: string; // collana / etichetta (es. Planet Manga)
  edition?: string; // es. "Prima edizione", "Nuova edizione", "Deluxe"
  isFirstEdition?: boolean;
  printing?: number; // 1 = prima stampa, 2 = prima ristampa...
  isVariant?: boolean;
  variantDescription?: string;
  channel?: Channel;
  binding?: Binding;
  color?: 'colori' | 'bianco_e_nero' | 'misto';
  pages?: number;
  dimensions?: string;
  price?: string; // prezzo di copertina, testo libero (es. "4,90 €")
  language?: string;

  // --- Codici ---
  code?: string;
  addon?: string;
  category?: CodeCategory;
  isbn13?: string;
  isbn10?: string;
  issn?: string;

  // --- La mia copia ---
  coverUrl?: string;
  /** Fotografie personali del volume (file sul telefono): copertina ritagliata, originale, retro, crediti. */
  photos?: VolumePhotos;
  condition?: Condition;
  readStatus?: ReadStatus;
  rating?: number; // 1-5
  purchaseDate?: string;
  purchaseSource?: string; // dove è stato comprato (negozio, fiera, online…)
  purchasePrice?: string;
  estimatedValue?: string; // stima del valore attuale, in euro
  location?: string; // dove si trova (scaffale, scatola...)
  notes?: string;

  // --- Provenienza dei dati ---
  source: Source;
  sources?: Source[];
  addedAt: string;
  updatedAt?: string;

  /** C07-R04: id del desiderio da cui nasce questa copia, scritto solo dopo la verifica dell'identità finale.
   *  Solo locale: non fa parte dei dati condivisi (sharedPart) e da solo non prova la corrispondenza (R04-D1). */
  fromWishId?: string;
}

/* ---------------- C07-R04 · Wishlist ---------------- */

/** Variant: 'standard' o 'variant'. Assente = non verificata (dati legacy o non indicati). */
type VariantKind = 'standard' | 'variant';

/** Da dove nasce un desiderio. */
type WishSource = 'scansione' | 'manuale' | 'ricerca' | 'mancanti';

/**
 * Desiderio della Wishlist (chiave locale separata libreria.wishlist.v1).
 * Solo dati che identificano opera, edizione e variant: niente condizioni, lettura, prezzi, valore,
 * foto personali, priorità, prezzo massimo o note (specifica R04 §3).
 */
interface WishlistItem {
  id: string;
  kind: ItemKind;
  title: string;
  subtitle?: string;
  series?: string;
  issueNumber?: number;
  totalInSeries?: number;
  contributors?: Contributor[];
  publisher?: string;
  imprint?: string;
  language?: string;
  edition?: string;
  printing?: number;
  variantKind?: VariantKind;
  variantLabel?: string;
  code?: string;
  addon?: string;
  category?: CodeCategory;
  /** Vero solo se il codice è stato letto o digitato e ha superato il controllo (non per i risultati di una ricerca testuale). */
  codeVerified?: boolean;
  isbn13?: string;
  isbn10?: string;
  issn?: string;
  /** Solo copertine editoriali ammesse da coverPolicy. */
  coverUrl?: string;
  source: WishSource;
  /** Fonte dei dati bibliografici, se arrivano da un servizio (Google Books, Open Library…). */
  dataSource?: Source;
  addedAt: string;
  updatedAt?: string;
}

/** Dati trovati da una fonte esterna: stessi campi della scheda, tutti facoltativi. */
type LookupResult = Partial<Omit<LibraryItem, 'id' | 'addedAt' | 'source' | 'sources'>> & {
  categories?: string[];
  source: Source;
};

/** Converte le schede salvate dalla prima versione dell'app. */
function migrateItem(i: LibraryItem): LibraryItem {
  const out = { ...i };
  if (!out.contributors && out.authors?.length) out.contributors = out.authors.map(name => ({ name, role: 'autore' as Role }));
  if (!out.publishedDate && out.year) out.publishedDate = out.year;
  delete out.authors;
  delete out.year;
  return out;
}

/** Riempie solo i campi ancora vuoti, senza sovrascrivere quelli già compilati. */
function fillEmpty(item: LibraryItem, data: LookupResult): LibraryItem {
  const out: LibraryItem = { ...item };
  const rec = out as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(data)) {
    if (k === 'source' || k === 'categories' || v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    const cur = rec[k];
    if (k === 'contributors' && Array.isArray(cur)) {
      const merged = [...(cur as Contributor[])];
      for (const c of v as Contributor[]) {
        const same = merged.find(m => m.name.toLowerCase() === c.name.toLowerCase());
        if (!same) merged.push(c);
        else if (same.role === 'autore' && c.role !== 'autore') same.role = c.role; // ruolo più preciso
      }
      rec[k] = merged;
      continue;
    }
    if (cur === undefined || cur === null || cur === '' || (Array.isArray(cur) && cur.length === 0)) rec[k] = v;
  }
  if (data.categories?.length && !out.genres?.length) out.genres = data.categories.slice(0, 6);
  out.sources = Array.from(new Set([...(out.sources ?? [out.source]), data.source]));
  return out;
}

const authorNames = (i: LibraryItem) => (i.contributors ?? []).map(c => c.name);

/* ===== src/coverPolicy.ts ===== */
// P000-C07-R02 · Protezione delle fotografie personali.
// Le foto scattate con il telefono (anche ritagliate) restano sul telefono: non sono copertine editoriali.
// All'archivio comune può arrivare solo l'indirizzo di una copertina editoriale presa da una fonte
// autorizzata e identificabile; senza di essa si condividono soltanto i dati bibliografici.

/** Fonti editoriali ammesse: le stesse da cui l'app ricava già i dati bibliografici (lookup.ts). */
const EDITORIAL_COVER_SOURCES = [
  { host: 'covers.openlibrary.org', source: 'Open Library' },
  { host: 'books.google.com', source: 'Google Books' },
  { host: 'books.googleusercontent.com', source: 'Google Books' },
  { host: 'cover.openbd.jp', source: 'openBD' },
] as const;

/** Nome della fonte editoriale di una copertina, oppure null se l'immagine non è una copertina editoriale verificabile
 *  (foto del telefono, file locale, spazio di archiviazione dell'archivio comune, qualsiasi altro sito). */
function editorialCoverSource(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
  // Gli spazi di archiviazione (es. Supabase Storage "covers") contengono foto caricate dagli utenti: mai editoriali.
  if (u.pathname.includes('/storage/v1/')) return null;
  const host = u.hostname.toLowerCase();
  return EDITORIAL_COVER_SOURCES.find(s => s.host === host)?.source ?? null;
}

const isEditorialCover = (url?: string | null): boolean => editorialCoverSource(url) !== null;

/* ===== src/storage.ts ===== */
// Collezione salvata solo sul telefono. Le chiavi restano stabili per non perdere i dati negli aggiornamenti.
const ITEMS_KEY = 'libreria.items.v1';
const SERIES_KEY = 'libreria.issnSeries.v1';
const SETTINGS_KEY = 'libreria.settings.v1';
/** C07-R04: Wishlist su chiave separata, mai mescolata alla collezione. */
const WISHLIST_KEY = 'libreria.wishlist.v1';
/** Prefisso delle copie di sicurezza di una Wishlist illeggibile (una per ogni episodio, mai sovrascritte). */
const WISHLIST_CORRUPT_PREFIX = 'libreria.wishlist.v1.corrupt.';

async function loadItems(): Promise<LibraryItem[]> {
  try {
    const raw = await AsyncStorage.getItem(ITEMS_KEY);
    return raw ? (JSON.parse(raw) as LibraryItem[]).map(migrateItem) : [];
  } catch {
    return [];
  }
}

async function saveItems(items: LibraryItem[]): Promise<void> {
  await AsyncStorage.setItem(ITEMS_KEY, JSON.stringify(items));
}

/* ---------------- C07-R04 · Wishlist ---------------- */

type WishlistLoad =
  | { status: 'ok'; items: WishlistItem[]; backups: string[] }
  /** Contenuto illeggibile: copiato in backupKey e NON sovrascritto; la Wishlist riparte vuota solo se la copia è riuscita. */
  | { status: 'corrupt'; items: WishlistItem[]; backups: string[]; backupKey?: string; error: string; writable: boolean }
  /** Lettura fallita (errore del dispositivo): nessuna scrittura finché non si rilegge. */
  | { status: 'error'; items: WishlistItem[]; backups: string[]; error: string; writable: false };

/** Un desiderio valido ha almeno id e titolo testuali; il resto è facoltativo. */
function isWishlistItem(v: unknown): v is WishlistItem {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === 'string' && o.id.length > 0 && typeof o.title === 'string' && typeof o.addedAt === 'string';
}

/** Interpreta il testo salvato. Qualunque anomalia (JSON non valido, non un elenco, elementi incompleti) = illeggibile. */
function parseWishlist(raw: string | null): { ok: true; items: WishlistItem[] } | { ok: false; error: string } {
  if (raw === null || raw === '') return { ok: true, items: [] };
  let data: unknown;
  try { data = JSON.parse(raw); } catch (e) { return { ok: false, error: `JSON non valido (${(e as Error).message})` }; }
  if (!Array.isArray(data)) return { ok: false, error: 'il contenuto non è un elenco' };
  const bad = data.filter(x => !isWishlistItem(x)).length;
  if (bad) return { ok: false, error: `${bad} ${bad === 1 ? 'elemento non valido' : 'elementi non validi'}` };
  return { ok: true, items: data as WishlistItem[] };
}

async function listWishlistBackups(): Promise<string[]> {
  try { return (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(WISHLIST_CORRUPT_PREFIX)).sort(); } catch { return []; }
}

async function loadWishlist(): Promise<WishlistLoad> {
  let raw: string | null;
  try { raw = await AsyncStorage.getItem(WISHLIST_KEY); } catch (e) {
    return { status: 'error', items: [], backups: await listWishlistBackups(), error: (e as Error).message, writable: false };
  }
  const parsed = parseWishlist(raw);
  if (parsed.ok) return { status: 'ok', items: parsed.items, backups: await listWishlistBackups() };
  // Il contenuto originale si conserva intatto in una chiave propria prima di qualsiasi altra scrittura.
  const backupKey = `${WISHLIST_CORRUPT_PREFIX}${new Date().toISOString()}`;
  try {
    await AsyncStorage.setItem(backupKey, raw ?? '');
    return { status: 'corrupt', items: [], backups: await listWishlistBackups(), backupKey, error: parsed.error, writable: true };
  } catch (e) {
    return { status: 'corrupt', items: [], backups: await listWishlistBackups(), error: `${parsed.error}; copia di sicurezza non riuscita (${(e as Error).message})`, writable: false };
  }
}

async function saveWishlist(items: WishlistItem[]): Promise<void> {
  await AsyncStorage.setItem(WISHLIST_KEY, JSON.stringify(items));
}

/** Contenuti delle copie di sicurezza (per l'esportazione: niente va perso). */
async function readWishlistBackups(keys: string[]): Promise<{ key: string; raw: string | null }[]> {
  const out: { key: string; raw: string | null }[] = [];
  for (const key of keys) { try { out.push({ key, raw: await AsyncStorage.getItem(key) }); } catch { out.push({ key, raw: null }); } }
  return out;
}

/** Dati comuni a tutte le uscite di una serie da edicola (stesso ISSN). */
interface SeriesMemory {
  title: string;
  publisher?: string;
  imprint?: string;
  kind: ItemKind;
  binding?: Binding;
  contributors?: Contributor[];
}

/** Ricorda la serie per ogni ISSN, così le uscite successive si compilano da sole. */
async function rememberSeries(issn: string, s: SeriesMemory): Promise<void> {
  const all = await loadSeriesMap();
  all[issn] = s;
  await AsyncStorage.setItem(SERIES_KEY, JSON.stringify(all));
}

async function getSeriesForIssn(issn: string): Promise<SeriesMemory | undefined> {
  return (await loadSeriesMap())[issn];
}

async function loadSeriesMap(): Promise<Record<string, SeriesMemory>> {
  try {
    const raw = await AsyncStorage.getItem(SERIES_KEY);
    return raw ? (JSON.parse(raw) as Record<string, SeriesMemory>) : {};
  } catch {
    return {};
  }
}

interface Settings { geminiKey?: string; supabaseUrl?: string; supabaseKey?: string; shareDisabled?: boolean; theme?: 'scuro' | 'chiaro' | 'auto'; wallpaperId?: string;
  /** Preferenza grafica globale predisposta per il futuro Profilo (C07): 'auto' vetro, 'opaco' superfici piene. Nessuna interfaccia per ora. */
  materialMode?: 'auto' | 'opaco';
  /** P000-C07: privacy economica della Home ('nascosti' predefinito, 'ricorda' = ultima scelta volontaria). */
  economicPrivacy?: 'nascosti' | 'ricorda';
  /** P000-C07: ultima apertura volontaria del pannello economico (usata solo con economicPrivacy 'ricorda'). */
  economicPanelOpen?: boolean }

async function loadSettings(): Promise<Settings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    return raw ? (JSON.parse(raw) as Settings) : {};
  } catch {
    return {};
  }
}

async function saveSettings(s: Settings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/* ===== src/catalog.ts ===== */
// Archivio comune su Supabase: le schede di tutti i volumi, completate da chi usa l'app.
// La propria collezione resta sul telefono; qui vanno solo i dati dell'opera e dell'edizione.
// Usa direttamente le API REST di Supabase con fetch (nessuna libreria esterna: funziona anche in Expo Snack).




// URL e chiave pubblica ("publishable") dell'archivio: valgono per tutti.
// La chiave è pubblica per natura: la protezione è nelle regole SQL (RLS + funzione contribute).
const BUILTIN_URL = 'https://leylcfdgdenfbldurrxb.supabase.co';
const BUILTIN_KEY = 'sb_publishable_KX6dM5lGZqKKil9-GGLUAg_s4nzfmHP';

/** Campi condivisi. Stato della copia, voto, acquisto, posizione e note restano privati. */
const SHARED_FIELDS = [
  'kind', 'title', 'subtitle', 'originalTitle', 'series', 'issueNumber', 'totalInSeries', 'contributors', 'plot', 'genres',
  'demographic', 'originalLanguage', 'countryOfOrigin', 'writtenYear', 'firstPublishedDate', 'publishedDate', 'printedDate',
  'coverDate', 'publisher', 'imprint', 'edition', 'isFirstEdition', 'printing', 'isVariant', 'variantDescription', 'channel',
  'binding', 'color', 'pages', 'dimensions', 'price', 'language', 'coverUrl', 'isbn13', 'isbn10', 'issn', 'category',
] as const;

function sharedPart(item: LibraryItem): Record<string, unknown> {
  const rec = item as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SHARED_FIELDS) {
    const v = rec[k];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)) continue;
    // R02: solo copertine editoriali da fonti autorizzate; foto del telefono (anche ritagliate) e spazi di archiviazione mai.
    if (k === 'coverUrl' && !isEditorialCover(String(v))) continue;
    out[k] = v;
  }
  return out;
}

interface Conn { url: string; key: string }

async function getConn(): Promise<Conn | null> {
  const st = await loadSettings();
  const url = (st.supabaseUrl || BUILTIN_URL).trim().replace(/\/+$/, '');
  const key = (st.supabaseKey || BUILTIN_KEY).trim();
  return url && key ? { url, key } : null;
}

async function catalogConfigured(): Promise<boolean> {
  return (await getConn()) !== null;
}

async function call<T>(c: Conn, path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const headers: Record<string, string> = { apikey: c.key, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (init.token) headers.Authorization = `Bearer ${init.token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`${c.url}${path}`, {
      method: init.method ?? 'GET', headers, signal: ctrl.signal,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) {
      const e = json as { message?: string; msg?: string; error_description?: string } | null;
      throw new Error(e?.message || e?.msg || e?.error_description || `HTTP ${res.status}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

/* --- Utente anonimo: nessuna registrazione, ma ogni telefono ha un'identità stabile (un voto per volume). --- */
const SESSION_KEY = 'libreria.supabaseSession.v1';
interface Session { access_token: string; refresh_token: string; expires_at: number; user_id?: string }
interface AuthResponse { access_token: string; refresh_token: string; expires_in: number; user?: { id: string } }

const toSession = (r: AuthResponse): Session => ({ access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Date.now() + r.expires_in * 1000, user_id: r.user?.id });

async function getSession(c: Conn): Promise<Session> {
  let s: Session | null = null;
  try { const raw = await AsyncStorage.getItem(SESSION_KEY); s = raw ? (JSON.parse(raw) as Session) : null; } catch { s = null; }
  if (s && s.expires_at - Date.now() > 60000) return s;
  if (s) {
    try {
      const r = await call<AuthResponse>(c, '/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } });
      s = toSession(r);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(s));
      return s;
    } catch { /* sessione scaduta: ne creiamo una nuova */ }
  }
  try {
    const r = await call<AuthResponse>(c, '/auth/v1/signup', { method: 'POST', body: { data: {} } });
    s = toSession(r);
  } catch (e) {
    throw new Error(`Accesso anonimo non riuscito (attivalo in Supabase): ${(e as Error).message}`);
  }
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(s));
  return s;
}

interface CatalogHit { data: LookupResult; contributors: number; confirmations: Record<string, number> }

interface CatalogRow { data: Record<string, unknown>; contributors: number; confirmations: Record<string, number> }

const enc = encodeURIComponent;

/** Cerca un volume nell'archivio comune (codice + eventuale numero/supplemento). */
async function catalogLookup(main: string, addon = ''): Promise<CatalogHit | null> {
  const c = await getConn();
  if (!c) return null;
  const rows = await call<CatalogRow[]>(c, `/rest/v1/catalog_items?select=data,contributors,confirmations&barcode_main=eq.${enc(main)}&barcode_addon=eq.${enc(addon)}&limit=1`);
  const row = rows[0];
  if (!row) return null;
  const data = { ...(row.data as Partial<LookupResult>), source: 'archivio_comune' as const };
  // R02: una foto personale caricata in passato da altri non viene ripresa né rimessa in circolo.
  if (data.coverUrl && !isEditorialCover(data.coverUrl)) delete data.coverUrl;
  return { data, contributors: row.contributors, confirmations: row.confirmations };
}

/** Per gli albi da edicola: dati della serie presi da un'altra uscita con lo stesso codice (ISSN). */
async function catalogSeries(main: string): Promise<LookupResult | null> {
  const c = await getConn();
  if (!c) return null;
  const rows = await call<{ data: Record<string, unknown> }[]>(c, `/rest/v1/catalog_items?select=data&barcode_main=eq.${enc(main)}&order=contributors.desc&limit=1`);
  if (!rows[0]) return null;
  const d = rows[0].data as Partial<LookupResult>;
  return {
    series: d.series ?? d.title, title: d.series ?? d.title, publisher: d.publisher, imprint: d.imprint, kind: d.kind,
    binding: d.binding, channel: d.channel, contributors: d.contributors, language: d.language, source: 'archivio_comune',
  };
}

/* R02: rimosso il caricamento delle copertine nello spazio pubblico "covers". Le foto scattate con il telefono
   non lasciano mai il telefono verso l'archivio comune; si condivide solo l'indirizzo di una copertina editoriale. */

/** Invia la propria scheda all'archivio. Restituisce quante persone hanno contribuito a quel volume. */
async function contribute(item: LibraryItem): Promise<number> {
  const c = await getConn();
  if (!c || !item.code || !item.title.trim()) return 0;
  const s = await getSession(c);
  const data = sharedPart(item);
  const r = await call<{ contributors?: number } | null>(c, '/rest/v1/rpc/contribute', {
    method: 'POST', token: s.access_token, body: { p_main: item.code, p_addon: item.addon ?? '', p_data: data },
  });
  return r?.contributors ?? 0;
}

/* ===== src/vision.ts ===== */
// Riconoscimento con Gemini (piano gratuito di Google AI Studio) di:
//  - copertina / retro: titolo, serie, numero, editore, codice a barre;
//  - pagina dei crediti (colophon): edizione, ristampa, "finito di stampare", titolo originale, traduttore...
// La chiave si inserisce dall'app (Impostazioni) oppure nel file .env.
// ATTENZIONE: prima di distribuire l'app a terzi spostare la chiamata su un server (es. Supabase Edge Function).




const ENV_KEY = (() => { try { return process.env.EXPO_PUBLIC_GEMINI_API_KEY; } catch { return undefined; } })();
const MODEL = (() => { try { return process.env.EXPO_PUBLIC_GEMINI_MODEL; } catch { return undefined; } })() || 'gemini-flash-latest';

async function getVisionKey(): Promise<string | undefined> {
  return (await loadSettings()).geminiKey || ENV_KEY || undefined;
}

type VisionMode = 'copertina' | 'retro' | 'colophon';

const FIELDS = `{"title": string|null, "subtitle": string|null, "original_title": string|null, "series_name": string|null,
 "issue_number": number|null, "total_in_series": number|null, "publisher": string|null, "imprint": string|null,
 "contributors": [{"name": string, "role": "${ROLES.map(r => r.k).join('"|"')}"}],
 "language": string|null, "original_language": string|null, "country_of_origin": string|null,
 "kind": "libro"|"manga"|"comics"|"fumetto"|"spillato"|"graphic_novel"|"light_novel"|"artbook"|"rivista"|"manuale"|"omnibus"|"altro"|null,
 "edition": string|null, "is_first_edition": boolean|null, "printing": number|null, "is_variant": boolean|null, "variant_description": string|null,
 "channel": "libreria"|"fumetteria"|"edicola"|"digitale"|null, "binding": "brossura"|"cartonato"|"spillato"|"tankobon"|"deluxe"|"tascabile"|null,
 "color": "colori"|"bianco_e_nero"|"misto"|null, "pages": number|null, "price": string|null,
 "written_year": string|null, "first_published_date": string|null, "published_date": string|null, "printed_date": string|null, "cover_date": string|null,
 "plot": string|null, "demographic": string|null, "genres": string[]|null, "barcode": string|null, "barcode_addon": string|null}
"series_name" = solo il nome breve e stabile della serie, uguale per tutti i volumi (es. "Zombie 100"), senza sottotitolo né numero;
il sottotitolo va in "subtitle". "kind": i fumetti giapponesi (anche tradotti, es. J-POP, Star Comics, Planet Manga) sono "manga".`;

const PROMPTS: Record<VisionMode, string> = {
  copertina: `Sei un catalogatore esperto di libri, manga e fumetti. Guarda la foto (copertina o retro) e rispondi SOLO con questo JSON:
${FIELDS}
"spillato" = albo a punto metallico da edicola; "comics" = comic book americani; "fumetto" = fumetti italiani o europei in volume. Se vedi un codice a barre riporta le cifre stampate sotto e in barcode_addon le 2 o 5 cifre del piccolo codice a destra.
Aggiungi anche "cover_box": [ymin, xmin, ymax, xmax] = il rettangolo che contiene SOLO la copertina del volume nella foto,
in coordinate da 0 a 1000 (escludi tavolo, mani e sfondo). Non inventare: usa null se non sei sicuro.`,
  retro: `Sei un catalogatore esperto di libri, manga e fumetti. La foto è il RETRO (quarta di copertina) di un volume. Rispondi SOLO con questo JSON:
${FIELDS}
Copia in "plot" la trama/sinossi stampata sul retro, completa e senza citazioni promozionali. Riporta prezzo, editore, collana, età consigliata
(in "demographic"), e il codice a barre: in "barcode" le cifre sotto il codice, in "barcode_addon" le 2 o 5 cifre del piccolo codice a destra.
Non inventare: usa null se un dato non è scritto.`,
  colophon: `Sei un catalogatore esperto. La foto è la pagina dei crediti / colophon / copyright di un libro, manga o fumetto.
Estrai i dati di QUESTA edizione e dell'opera originale e rispondi SOLO con questo JSON:
${FIELDS}
Regole: "printing" = numero della stampa (1 = prima edizione/prima stampa, 2 = prima ristampa, ecc.; "ristampa n" => n+1).
"printed_date" = data di "Finito di stampare". "written_year" = anno del copyright originale (©). Ruoli: testi => sceneggiatore, disegni => disegnatore,
traduzione => traduttore. Non inventare: usa null se un dato non è scritto.`,
};

interface VisionJson {
  title?: string | null; subtitle?: string | null; original_title?: string | null; series_name?: string | null;
  issue_number?: number | null; total_in_series?: number | null; publisher?: string | null; imprint?: string | null;
  contributors?: { name: string; role: string }[] | null; language?: string | null; original_language?: string | null;
  country_of_origin?: string | null; kind?: ItemKind | null; edition?: string | null; is_first_edition?: boolean | null;
  printing?: number | null; is_variant?: boolean | null; variant_description?: string | null;
  channel?: LookupResult['channel'] | null; binding?: LookupResult['binding'] | null; color?: LookupResult['color'] | null;
  pages?: number | null; price?: string | null; written_year?: string | null; first_published_date?: string | null;
  published_date?: string | null; printed_date?: string | null; cover_date?: string | null; plot?: string | null;
  barcode?: string | null; barcode_addon?: string | null; demographic?: string | null; genres?: string[] | null;
  cover_box?: number[] | null;
}

/** Rettangolo della copertina nella foto, in millesimi (0-1000). */
interface CoverBox { ymin: number; xmin: number; ymax: number; xmax: number }
interface VisionResult { data: LookupResult; barcode?: string; barcodeAddon?: string; coverBox?: CoverBox }

const u = <T,>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

async function recognizeImage(base64Jpeg: string, mode: VisionMode): Promise<VisionResult> {
  const key = await getVisionKey();
  if (!key) throw new Error('Manca la chiave Gemini (Impostazioni)');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPTS[mode] }, { inline_data: { mime_type: 'image/jpeg', data: base64Jpeg } }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = data.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
  let g: VisionJson;
  try { g = JSON.parse(text) as VisionJson; } catch { throw new Error('Risposta AI non leggibile'); }
  const validRoles = new Set(ROLES.map(r => r.k));
  const contributors: Contributor[] | undefined = g.contributors?.filter(c => c?.name)
    .map(c => ({ name: c.name, role: (validRoles.has(c.role as Role) ? c.role : 'altro') as Role }));
  const printing = u(g.printing);
  return {
    barcode: u(g.barcode), barcodeAddon: u(g.barcode_addon),
    coverBox: Array.isArray(g.cover_box) && g.cover_box.length === 4 && g.cover_box.every(n => typeof n === 'number')
      ? { ymin: g.cover_box[0], xmin: g.cover_box[1], ymax: g.cover_box[2], xmax: g.cover_box[3] } : undefined,
    data: {
      title: u(g.title), subtitle: u(g.subtitle), originalTitle: u(g.original_title), series: u(g.series_name),
      issueNumber: u(g.issue_number), totalInSeries: u(g.total_in_series), publisher: u(g.publisher), imprint: u(g.imprint),
      contributors, language: u(g.language), originalLanguage: u(g.original_language), countryOfOrigin: u(g.country_of_origin),
      kind: u(g.kind), edition: u(g.edition), printing,
      isFirstEdition: g.is_first_edition ?? (printing != null ? printing === 1 : undefined),
      isVariant: u(g.is_variant), variantDescription: u(g.variant_description), channel: u(g.channel), binding: u(g.binding),
      color: u(g.color), pages: u(g.pages), price: u(g.price), writtenYear: u(g.written_year),
      firstPublishedDate: u(g.first_published_date), publishedDate: u(g.published_date), printedDate: u(g.printed_date),
      coverDate: u(g.cover_date), plot: u(g.plot), demographic: u(g.demographic), genres: u(g.genres),
      source: mode === 'colophon' ? 'ai_colophon' : 'ai_copertina',
    },
  };
}

/* ===== src/photos.ts ===== */
// Foto del volume: scatto o galleria, e ritaglio "da scanner" della copertina.



interface Shot { uri: string; width: number; height: number; base64?: string }

/** Scatta o sceglie una foto. Con manualCrop l'utente ritaglia a mano (usato se l'AI non è disponibile). */
async function takePhoto(from: 'camera' | 'galleria', manualCrop = false): Promise<Shot | null> {
  const perm = from === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error(from === 'camera' ? 'Serve il permesso della fotocamera.' : 'Serve il permesso per la galleria.');
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, base64: true, allowsEditing: manualCrop, aspect: manualCrop ? [2, 3] : undefined };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, width: a.width, height: a.height, base64: a.base64 ?? undefined };
}

/** Calcola il rettangolo di ritaglio in pixel, con un piccolo margine verso l'interno per togliere i bordi del tavolo. */
function cropRect(w: number, h: number, b: CoverBox): { originX: number; originY: number; width: number; height: number } | null {
  const clamp = (v: number) => Math.min(1000, Math.max(0, v));
  const y0 = clamp(Math.min(b.ymin, b.ymax)), y1 = clamp(Math.max(b.ymin, b.ymax));
  const x0 = clamp(Math.min(b.xmin, b.xmax)), x1 = clamp(Math.max(b.xmin, b.xmax));
  if (y1 - y0 < 150 || x1 - x0 < 100) return null; // rettangolo troppo piccolo: meglio non ritagliare
  const inset = 0.006;
  const originX = Math.round((x0 / 1000 + inset) * w);
  const originY = Math.round((y0 / 1000 + inset) * h);
  const width = Math.round(((x1 - x0) / 1000 - 2 * inset) * w);
  const height = Math.round(((y1 - y0) / 1000 - 2 * inset) * h);
  if (width <= 0 || height <= 0 || originX + width > w || originY + height > h) return null;
  return { originX, originY, width, height };
}

/** Ritaglia la copertina dalla foto e la porta a una dimensione standard, come una scansione. */
async function scanCover(shot: Shot, box?: CoverBox): Promise<string> {
  const rect = box ? cropRect(shot.width, shot.height, box) : null;
  let ctx = ImageManipulator.manipulate(shot.uri);
  if (rect) ctx = ctx.crop(rect);
  ctx = ctx.resize({ height: 1200 });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  return out.uri;
}

/** Le miniature di Google Books sono piccole: chiediamo una versione più grande. */
function betterCoverUrl(url?: string): string | undefined {
  if (!url) return url;
  if (url.includes('books.google') && url.includes('/books/content')) {
    return url.replace('&edge=curl', '').replace(/&zoom=\d/, '') + '&fife=w800-h1200';
  }
  return url;
}

/** Punto unico per conservare una foto. Senza pacchetti extra (Snack non li risolve) teniamo il file restituito
 *  da fotocamera/ritaglio; in una build vera qui si copierà la foto nella cartella documenti dell'app. */
function persistPhoto(uri: string, _name: string): string {
  return uri;
}

/* ===== src/lookup.ts ===== */
const GOOGLE_KEY = (() => { try { return process.env.EXPO_PUBLIC_GOOGLE_BOOKS_KEY; } catch { return undefined; } })();
const TIMEOUT_MS = 9000;

async function getJson(url: string): Promise<unknown> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

const https = (u?: string) => (u ? u.replace(/^http:/, 'https:') : undefined);
const stripHtml = (s?: string) => s?.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim() || undefined;
const year = (s?: string) => s?.match(/\d{4}/)?.[0];

/** Riconosce il ruolo da frasi tipo "illustrated by", "traduzione di", "disegni di". */
function roleFromText(t: string): Role {
  const s = t.toLowerCase();
  if (/illustr/.test(s)) return 'illustratore';
  if (/tradu|transl/.test(s)) return 'traduttore';
  if (/disegn|art by|artist|pencil/.test(s)) return 'disegnatore';
  if (/color/.test(s)) return 'colorista';
  if (/testi|sceneggiat|writ|script|story/.test(s)) return 'sceneggiatore';
  if (/copertin|cover/.test(s)) return 'copertinista';
  if (/letter/.test(s)) return 'letterista';
  if (/a cura|edited|curat/.test(s)) return 'curatore';
  return 'altro';
}

/* ---------- Google Books ---------- */
interface GBVolume {
  volumeInfo?: {
    title?: string; subtitle?: string; authors?: string[]; publisher?: string; publishedDate?: string; description?: string;
    pageCount?: number; printedPageCount?: number; language?: string; categories?: string[];
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type?: string; identifier?: string }[];
  };
}

async function googleBooks(isbn: string): Promise<LookupResult | null> {
  const key = GOOGLE_KEY ? `&key=${GOOGLE_KEY}` : '';
  const data = (await getJson(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}${key}`)) as { items?: GBVolume[] };
  const v = data.items?.[0]?.volumeInfo;
  if (!v?.title) return null;
  return {
    title: v.title, subtitle: v.subtitle,
    contributors: v.authors?.map(name => ({ name, role: 'autore' as Role })),
    publisher: v.publisher, publishedDate: v.publishedDate, language: v.language, plot: stripHtml(v.description),
    pages: v.printedPageCount || v.pageCount || undefined, categories: v.categories,
    coverUrl: betterCoverUrl(https(v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail)), source: 'google_books',
  };
}

/* ---------- Open Library ---------- */
interface OLDetails {
  thumbnail_url?: string;
  details?: {
    title?: string; subtitle?: string; authors?: { name: string }[]; publishers?: string[]; publish_date?: string;
    number_of_pages?: number; edition_name?: string; physical_format?: string; physical_dimensions?: string;
    translation_of?: string; contributions?: string[]; description?: string | { value: string };
    subjects?: string[]; series?: string[]; languages?: { key: string }[]; translated_from?: { key: string }[];
    works?: { key: string }[]; copyright_date?: string;
  };
}

async function openLibrary(isbn: string): Promise<LookupResult | null> {
  const data = (await getJson(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=details`)) as Record<string, OLDetails>;
  const e = data[`ISBN:${isbn}`];
  const d = e?.details;
  if (!d?.title) return null;
  const contributors: Contributor[] = (d.authors ?? []).map(a => ({ name: a.name, role: 'autore' }));
  for (const c of d.contributions ?? []) {
    // Formati tipici: "Mario Rossi (Illustrator)" oppure "Illustrated by Mario Rossi"
    const m = c.match(/^(.*?)\s*\((.+)\)$/);
    if (m) contributors.push({ name: m[1].trim(), role: roleFromText(m[2]) });
    else contributors.push({ name: c.replace(/^.*\bby\s+/i, '').trim(), role: roleFromText(c) });
  }
  let firstPublishedDate: string | undefined;
  try {
    const s = (await getJson(`https://openlibrary.org/search.json?isbn=${isbn}&fields=first_publish_year&limit=1`)) as { docs?: { first_publish_year?: number }[] };
    const y = s.docs?.[0]?.first_publish_year;
    if (y) firstPublishedDate = String(y);
  } catch { /* facoltativo */ }
  const lang = (k?: string) => k?.split('/').pop();
  const desc = typeof d.description === 'string' ? d.description : d.description?.value;
  return {
    title: d.title, subtitle: d.subtitle, originalTitle: d.translation_of, contributors,
    publisher: d.publishers?.[0], publishedDate: d.publish_date, pages: d.number_of_pages, edition: d.edition_name,
    dimensions: d.physical_dimensions, plot: desc, series: d.series?.[0], categories: d.subjects?.slice(0, 8),
    language: lang(d.languages?.[0]?.key), originalLanguage: lang(d.translated_from?.[0]?.key),
    writtenYear: year(d.copyright_date), firstPublishedDate,
    binding: /hardcover|cartonat/i.test(d.physical_format ?? '') ? 'cartonato' : /paperback|brossura/i.test(d.physical_format ?? '') ? 'brossura' : undefined,
    coverUrl: e.thumbnail_url ? e.thumbnail_url.replace('-S.jpg', '-L.jpg') : undefined, source: 'open_library',
  };
}

/* ---------- OpenBD (Giappone) ---------- */
interface OpenBdEntry {
  summary?: { title?: string; series?: string; volume?: string; publisher?: string; pubdate?: string; cover?: string; author?: string };
  onix?: {
    DescriptiveDetail?: {
      Contributor?: { ContributorRole?: string[]; PersonName?: { content?: string } }[];
      Extent?: { ExtentValue?: string }[];
    };
    CollateralDetail?: { TextContent?: { TextType?: string; Text?: string }[] };
  };
}
const ONIX_ROLE: Record<string, Role> = { A01: 'autore', A12: 'illustratore', A36: 'copertinista', B06: 'traduttore', B01: 'curatore', A38: 'autore_originale' };

async function openBd(isbn: string): Promise<LookupResult | null> {
  const data = (await getJson(`https://api.openbd.jp/v1/get?isbn=${isbn}`)) as (OpenBdEntry | null)[];
  const entry = data?.[0];
  const s = entry?.summary;
  if (!s?.title) return null;
  const dd = entry?.onix?.DescriptiveDetail;
  const contributors: Contributor[] = (dd?.Contributor ?? [])
    .map(c => ({ name: (c.PersonName?.content ?? '').replace(/／.*$/, '').trim(), role: ONIX_ROLE[c.ContributorRole?.[0] ?? ''] ?? 'altro' }))
    .filter(c => c.name);
  const text = entry?.onix?.CollateralDetail?.TextContent ?? [];
  const pubdate = s.pubdate && /^\d{8}$/.test(s.pubdate) ? `${s.pubdate.slice(0, 4)}-${s.pubdate.slice(4, 6)}-${s.pubdate.slice(6)}` : s.pubdate;
  return {
    title: s.title, series: s.series || undefined, issueNumber: s.volume ? Number(s.volume.replace(/\D/g, '')) || undefined : undefined,
    contributors: contributors.length ? contributors : s.author?.split(/[,、]/).map(a => ({ name: a.trim(), role: 'autore' as Role })).filter(c => c.name),
    publisher: s.publisher, publishedDate: pubdate, language: 'ja', originalLanguage: 'ja', countryOfOrigin: 'Giappone',
    pages: Number(dd?.Extent?.[0]?.ExtentValue) || undefined,
    plot: (text.find(t => t.TextType === '03') ?? text.find(t => t.TextType === '02'))?.Text,
    coverUrl: s.cover || undefined, categories: ['manga'], source: 'openbd',
  };
}

/**
 * Interroga tutte le fonti gratuite adatte al codice e restituisce i risultati in ordine di affidabilità.
 * Chi chiama li unisce con fillEmpty: la prima fonte vince, le altre completano i campi vuoti.
 */
async function lookup(parsed: ParsedCode): Promise<{ results: LookupResult[]; errors: string[]; sharedBy: number }> {
  const errors: string[] = [];
  const attempt = async (name: string, fn: () => Promise<LookupResult | null>) => {
    try { return await fn(); } catch (e) { errors.push(`${name}: ${(e as Error).message}`); return null; }
  };
  let sharedBy = 0;
  // 1) Archivio comune: i dati inseriti e confermati da chi usa l'app vengono prima di tutto.
  const shared = attempt('Archivio comune', async () => {
    const hit = await catalogLookup(parsed.main, parsed.addon ?? '');
    if (hit) sharedBy = hit.contributors;
    return hit?.data ?? null;
  });

  if (parsed.category === 'IT_NEWSSTAND_ISSN' && parsed.issn) {
    // Per le uscite da edicola non esiste un database gratuito: archivio comune, poi altre uscite della stessa serie.
    const exact = await shared;
    if (exact) return { results: [exact], errors, sharedBy };
    const fromSeries = await attempt('Archivio comune (serie)', () => catalogSeries(parsed.main));
    const s = await getSeriesForIssn(parsed.issn);
    const local: LookupResult | null = s
      ? { title: s.title, series: s.title, publisher: s.publisher, imprint: s.imprint, contributors: s.contributors, channel: 'edicola', binding: s.binding ?? 'spillato', kind: s.kind, source: 'serie_memorizzata' }
      : null;
    return { results: [fromSeries, local].filter((r): r is LookupResult => r !== null), errors, sharedBy };
  }

  const isbn = parsed.isbn13;
  const sources: [string, () => Promise<LookupResult | null>][] = !isbn ? [] :
    parsed.category === 'JP_MANGA_JAN'
      ? [['OpenBD', () => openBd(isbn)], ['Google Books', () => googleBooks(isbn)], ['Open Library', () => openLibrary(isbn)]]
      : [['Google Books', () => googleBooks(isbn)], ['Open Library', () => openLibrary(isbn)]];

  const found = await Promise.all([shared, ...sources.map(([n, f]) => attempt(n, f))]);
  const results = found.filter((r): r is LookupResult => r !== null);
  if (isbn && results.length && !results.some(r => r.coverUrl)) {
    results[0].coverUrl = `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false`;
  }
  return { results, errors, sharedBy };
}

/* ---------- C07-R04 · Ricerca per titolo e autore (Wishlist) ---------- */

interface TextSearch {
  results: LookupResult[];
  errors: string[];
  /** Almeno una fonte ha risposto HTTP 429 (troppe richieste). */
  rateLimited: boolean;
  /** Nessuna fonte raggiungibile (rete assente o bloccata). */
  offline: boolean;
}

const isNetworkError = (e: unknown) => e instanceof TypeError || /network|failed to fetch|aborted|abort/i.test(String((e as Error)?.message ?? e));

/**
 * Ricerca testuale su Google Books e Open Library (stesse fonti e stesso fetch del lookup per codice, nessuna dipendenza).
 * Restituisce solo i dati che le fonti forniscono: nessun campo dedotto o inventato. L'ISBN si riporta solo quando la fonte
 * descrive una singola edizione (Google Books); Open Library raggruppa più edizioni, quindi lì il codice resta vuoto.
 */
async function searchByText(title: string, author = ''): Promise<TextSearch> {
  const t = title.trim(), a = author.trim();
  const out: TextSearch = { results: [], errors: [], rateLimited: false, offline: false };
  if (!t && !a) return out;
  let networkFailures = 0;
  const attempt = async (name: string, fn: () => Promise<LookupResult[]>) => {
    try { return await fn(); } catch (e) {
      const msg = (e as Error).message ?? String(e);
      if (/HTTP 429/.test(msg)) { out.rateLimited = true; out.errors.push(`${name}: troppe richieste (HTTP 429), riprova più tardi`); }
      else if (isNetworkError(e)) { networkFailures++; out.errors.push(`${name}: rete non raggiungibile`); }
      else out.errors.push(`${name}: ${msg}`);
      return [];
    }
  };
  const google = attempt('Google Books', async () => {
    const q = [t ? `intitle:${encodeURIComponent(t)}` : '', a ? `inauthor:${encodeURIComponent(a)}` : ''].filter(Boolean).join('+');
    const key = GOOGLE_KEY ? `&key=${GOOGLE_KEY}` : '';
    const data = (await getJson(`https://www.googleapis.com/books/v1/volumes?q=${q}&maxResults=10&printType=books${key}`)) as { items?: GBVolume[] };
    return (data.items ?? []).map(x => x.volumeInfo).filter((v): v is NonNullable<GBVolume['volumeInfo']> => Boolean(v?.title)).map(v => {
      const id13 = v.industryIdentifiers?.find(i => i.type === 'ISBN_13')?.identifier;
      const id10 = v.industryIdentifiers?.find(i => i.type === 'ISBN_10')?.identifier;
      const r: LookupResult = {
        title: v.title, subtitle: v.subtitle, contributors: v.authors?.map(name => ({ name, role: 'autore' as Role })),
        publisher: v.publisher, publishedDate: v.publishedDate, language: v.language,
        coverUrl: betterCoverUrl(https(v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail)), source: 'google_books',
      };
      if (id13 && /^97[89]\d{10}$/.test(id13)) r.isbn13 = id13;
      if (id10 && /^\d{9}[\dX]$/.test(id10)) r.isbn10 = id10;
      return r;
    });
  });
  const openlib = attempt('Open Library', async () => {
    const params = [t ? `title=${encodeURIComponent(t)}` : '', a ? `author=${encodeURIComponent(a)}` : ''].filter(Boolean).join('&');
    const data = (await getJson(`https://openlibrary.org/search.json?${params}&limit=10&fields=title,subtitle,author_name,first_publish_year,cover_i,language`)) as
      { docs?: { title?: string; subtitle?: string; author_name?: string[]; first_publish_year?: number; cover_i?: number; language?: string[] }[] };
    return (data.docs ?? []).filter(d => d.title).map(d => ({
      title: d.title, subtitle: d.subtitle, contributors: d.author_name?.slice(0, 4).map(name => ({ name, role: 'autore' as Role })),
      firstPublishedDate: d.first_publish_year ? String(d.first_publish_year) : undefined,
      language: d.language?.length === 1 ? d.language[0] : undefined,
      coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : undefined, source: 'open_library' as const,
    }));
  });
  const [g, o] = await Promise.all([google, openlib]);
  out.offline = networkFailures === 2;
  // Stesso ISBN o stesso titolo+autore da due fonti: si tiene il primo (Google Books descrive l'edizione).
  const seen = new Set<string>();
  for (const r of [...g, ...o]) {
    const k = r.isbn13 ?? `${(r.title ?? '').toLowerCase()}|${(r.contributors?.[0]?.name ?? '').toLowerCase()}|${r.source}`;
    if (seen.has(k)) continue;
    seen.add(k); out.results.push(r);
  }
  return out;
}

/* ===== src/collection.ts ===== */
// Calcoli sulla collezione: serie, completamento, doppioni, valore. Modulo puro, testato.


/** "39,90 €" -> 39.9 */
function euro(v?: string): number {
  if (!v) return 0;
  const m = v.replace(/\s/g, '').replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = parseFloat(m);
  return Number.isFinite(n) ? n : 0;
}

const formatEuro = (n: number) => `€ ${n.toLocaleString('it-IT', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;


/** Nome della serie: il campo Serie, oppure il titolo senza il numero finale (es. "Zombie 100 n. 1" -> "Zombie 100"). */
function seriesName(i: Pick<LibraryItem, 'series' | 'issueNumber' | 'title'>): string | null {
  if (i.series?.trim()) return i.series.trim();
  if (i.issueNumber == null) return null;
  const t = i.title.replace(/\s*(n\.?|nr\.?|vol\.?|volume|#)?\s*0*\d+\s*$/i, '').trim();
  return t || i.title;
}

interface Series {
  key: string;
  name: string;
  kind: ItemKind;
  publisher?: string;
  items: LibraryItem[];
  /** numero -> copie possedute */
  owned: Map<number, LibraryItem[]>;
  /** totale noto (dal campo "Su un totale di"), altrimenti il numero più alto posseduto */
  total: number;
  totalKnown: boolean;
  ownedCount: number;
  missing: number[];
  /** Numeri con più copie della stessa identità registrata (come prima per le schede legacy). R04: una variant non è un doppione. */
  duplicates: number[];
  /** Sottoinsieme di duplicates in cui l'identità non è verificata (copie senza codice o senza contrassegno variant). */
  unverifiedDuplicates: number[];
  /** Numeri posseduti in più identità distinte (standard + variant, o variant diverse con codici diversi). */
  variants: number[];
  /** Numeri da verificare: stesso codice con descrizioni variant diverse o mancanti (R04-D3: non provano identità diverse). */
  toVerify: number[];
  /** Vero solo con totale dichiarato e nessun mancante (R04-D2: senza totale non è mai «completa»). */
  complete: boolean;
  progress: number; // 0..1
}

/** Forma di confronto di un nome di serie: minuscole, senza accenti, punteggiatura e spazi doppi. */
const stripAccents = (v: string) => { try { return v.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch { return v; } };
const normSeries = (name: string) =>
  stripAccents(name).toLowerCase()
    .replace(/[\u2010-\u2015]/g, '-').replace(/[.'"\u2018\u2019\u201c\u201d!?;_/\\*#]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "zombie 100 - cento cose…" estende "zombie 100": stesso inizio seguito da un separatore (trattino, due punti, virgola, parentesi). */
function extendsName(long: string, short: string): boolean {
  if (long.length <= short.length || !long.startsWith(short)) return false;
  return /^\s*[-:(,]/.test(long.slice(short.length));
}

/** Due volumi possono stare nella stessa serie se condividono almeno un autore o l'editore/collana. */
function related(a: LibraryItem[], b: LibraryItem[]): boolean {
  const names = (l: LibraryItem[]) => new Set(l.flatMap(i => [...(i.contributors ?? []).map(c => normSeries(c.name)), ...(i.authors ?? []).map(normSeries)]));
  const houses = (l: LibraryItem[]) => new Set(l.flatMap(i => [i.publisher, i.imprint].filter((x): x is string => Boolean(x)).map(normSeries)));
  const na = names(a), ha = houses(a);
  return [...names(b)].some(n => na.has(n)) || [...houses(b)].some(h => ha.has(h) || [...ha].some(x => x.includes(h) || h.includes(x)));
}

/**
 * Nome di serie da usare per un volume nuovo: se l'AI o un database restituisce il nome lungo
 * ("Zombie 100 - Cento cose da fare prima di non-morire") e in collezione c'è già "Zombie 100"
 * dello stesso autore o editore, si riusa quello. Altrimenti il nome resta com'è.
 */
function matchExistingSeries(candidate: string, volume: LibraryItem, collection: LibraryItem[]): string {
  const c = normSeries(candidate);
  let best: string | null = null;
  for (const it of collection) {
    if (it.id === volume.id) continue;
    const name = seriesName(it);
    if (!name) continue;
    const n = normSeries(name);
    if (n === c) return name;
    if (extendsName(c, n) && related([it], [volume]) && (!best || name.length < best.length)) best = name;
  }
  return best ?? candidate;
}

/** Testo di confronto di una descrizione variant. */
const normVariantLabel = (v?: string) => (v ? normSeries(v) : '');

/**
 * R04 · Analisi delle copie di uno stesso numero. Identità registrata di una copia = codice + supplemento + variant
 * (+ descrizione). Senza codice si usa solo la variant: è il comportamento legacy, contato come prima ma non verificato.
 */
function analyzeCopies(copies: LibraryItem[]): { duplicate: boolean; unverified: boolean; variants: boolean; toVerify: boolean } {
  const groups = new Map<string, LibraryItem[]>();
  for (const c of copies) {
    const v = c.isVariant ? `v:${normVariantLabel(c.variantDescription)}` : 's';
    const k = c.code ? `c:${c.code}|${c.addon ?? ''}|${v}` : `n:${v}`;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }
  let duplicate = false, unverified = false;
  for (const [k, g] of groups) {
    if (g.length < 2) continue;
    duplicate = true;
    if (k.startsWith('n:') || g.some(c => c.isVariant === undefined)) unverified = true;
  }
  // Stesso codice, entrambe variant ma con descrizioni diverse (o una sola descritta): non si sa se sono la stessa variant.
  const variantLabelsByCode = new Map<string, Set<string>>();
  for (const c of copies) if (c.code && c.isVariant) {
    const k = `${c.code}|${c.addon ?? ''}`;
    variantLabelsByCode.set(k, new Set([...(variantLabelsByCode.get(k) ?? []), normVariantLabel(c.variantDescription)]));
  }
  const toVerify = [...variantLabelsByCode.values()].some(set => set.size > 1);
  const kinds = new Set([...groups.keys()].map(k => k.replace(/^c:[^|]*\|[^|]*\|/, '').replace(/^n:/, '')));
  const variants = !toVerify && groups.size > 1 && copies.some(c => c.isVariant) && kinds.size > 1;
  return { duplicate, unverified, variants, toVerify };
}

function buildSeries(items: LibraryItem[]): Series[] {
  const groups = new Map<string, LibraryItem[]>();
  for (const it of items) {
    const name = seriesName(it);
    if (!name) continue;
    const key = normSeries(name);
    groups.set(key, [...(groups.get(key) ?? []), it]);
  }
  // Unisce le serie salvate con il nome lungo a quella con il nome breve (stesso autore o editore), senza toccare i dati.
  const keys = [...groups.keys()].sort((a, b) => a.length - b.length);
  for (const long of keys) {
    const short = keys.find(k => k !== long && groups.has(k) && extendsName(long, k) && related(groups.get(k)!, groups.get(long)!));
    if (short && groups.has(long)) { groups.set(short, [...groups.get(short)!, ...groups.get(long)!]); groups.delete(long); }
  }
  const out: Series[] = [];
  for (const [key, list] of groups) {
    const owned = new Map<number, LibraryItem[]>();
    for (const it of list) if (it.issueNumber != null) owned.set(it.issueNumber, [...(owned.get(it.issueNumber) ?? []), it]);
    const maxOwned = Math.max(0, ...owned.keys());
    const declared = Math.max(0, ...list.map(i => i.totalInSeries ?? 0));
    const total = Math.max(declared, maxOwned);
    const missing: number[] = [];
    for (let n = 1; n <= total; n++) if (!owned.has(n)) missing.push(n);
    const ownedCount = [...owned.keys()].filter(n => n >= 1 && n <= total).length;
    const analysis = [...owned.entries()].map(([num, copies]) => ({ num, a: analyzeCopies(copies) })).sort((a, b) => a.num - b.num);
    out.push({
      key, name: list.map(seriesName).filter((n): n is string => Boolean(n)).sort((a, b) => a.length - b.length)[0] ?? key, kind: list[0].kind, publisher: list.find(i => i.publisher)?.publisher, items: list, owned,
      total, totalKnown: declared > 0, ownedCount, missing,
      duplicates: analysis.filter(x => x.a.duplicate).map(x => x.num),
      unverifiedDuplicates: analysis.filter(x => x.a.duplicate && x.a.unverified).map(x => x.num),
      variants: analysis.filter(x => x.a.variants).map(x => x.num),
      toVerify: analysis.filter(x => x.a.toVerify).map(x => x.num),
      complete: declared > 0 && missing.length === 0,
      progress: total ? ownedCount / total : 0,
    });
  }
  return out.sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
}

/** Riepilogo economico (Home v2.1): tre dati distinti, mai sommati tra loro.
 *  coverValue = somma dei prezzi stampati; paid = somma dei prezzi pagati confermati; market = somma delle stime inserite. */
interface Stats { volumes: number; series: number; complete: number; coverValue: number; paid: number; paidCount: number; market: number; marketCount: number }

function collectionStats(items: LibraryItem[], series = buildSeries(items)): Stats {
  const paidItems = items.filter(i => euro(i.purchasePrice) > 0);
  const marketItems = items.filter(i => euro(i.estimatedValue) > 0);
  return {
    volumes: items.length,
    series: series.length,
    complete: series.filter(s => s.complete).length,
    coverValue: items.reduce((sum, i) => sum + euro(i.price), 0),
    paid: paidItems.reduce((sum, i) => sum + euro(i.purchasePrice), 0), paidCount: paidItems.length,
    market: marketItems.reduce((sum, i) => sum + euro(i.estimatedValue), 0), marketCount: marketItems.length,
  };
}

/* Completezza della scheda (Redesign v2.1): conta solo i dati bibliografici pertinenti, mai quelli personali.
   100% non richiede dati facoltativi (trama, date, ristampa…). */
const NEEDS_ID: LibraryItem['kind'][] = ['libro', 'manga', 'comics', 'graphic_novel', 'light_novel', 'artbook', 'manuale', 'omnibus'];
function completeness(i: LibraryItem): { pct: number; missing: string[] } {
  const checks: [string, boolean][] = [
    ['titolo', Boolean(i.title?.trim())],
    ['autore', Boolean(i.contributors?.some(c => c.name.trim()))],
    ['editore', Boolean(i.publisher?.trim())],
    ['copertina', Boolean(i.coverUrl || i.photos?.copertina)],
  ];
  if (i.series?.trim()) checks.push(['numero del volume', i.issueNumber != null]);
  if (NEEDS_ID.includes(i.kind) || i.code) checks.push(['codice ISBN / EAN', Boolean(i.isbn13 || i.issn || i.code)]);
  const ok = checks.filter(c => c[1]).length;
  return { pct: Math.round((ok / checks.length) * 100), missing: checks.filter(c => !c[1]).map(c => c[0]) };
}
const dnaCompleteness = (i: LibraryItem) => completeness(i).pct;

/* ---------------- Dati comuni della serie ---------------- */

const INHERIT_LABEL: Record<string, string> = {
  publisher: 'editore', imprint: 'collana', originalLanguage: 'lingua originale', countryOfOrigin: "paese d'origine", demographic: 'target',
  genres: 'generi', binding: 'formato', channel: 'canale', color: 'colore', language: 'lingua', dimensions: 'dimensioni',
  contributors: 'autori', totalInSeries: 'totale volumi', kind: 'tipologia',
};

/** Campi che valgono per tutta la serie (non quelli del singolo volume come titolo, numero, codice, trama, date o prezzo). */
const SERIES_FIELDS = [
  'publisher', 'imprint', 'originalLanguage', 'countryOfOrigin', 'demographic', 'genres', 'binding', 'channel', 'color', 'language', 'dimensions',
] as const;
/** Ruoli che restano uguali da un volume all'altro; traduttore, letterista, curatore ecc. possono cambiare. */
const SERIES_ROLES = new Set(['autore', 'sceneggiatore', 'disegnatore', 'autore_originale']);
const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * Completa un volume con i dati comuni dei volumi della stessa serie già in collezione:
 * riempie solo i campi vuoti, aggiunge gli autori mancanti, allinea il totale dei volumi
 * e corregge la tipologia solo se è generica ("libro" stimato dal codice o "altro").
 * Restituisce il volume e l'elenco dei campi completati.
 */
function inheritFromSeries(item: LibraryItem, collection: LibraryItem[]): { item: LibraryItem; filled: string[] } {
  const own = seriesName(item);
  if (!own) return { item, filled: [] };
  const group = buildSeries([...collection.filter(i => i.id !== item.id), item]).find(s => s.items.some(i => i.id === item.id));
  const others = (group?.items ?? []).filter(i => i.id !== item.id);
  if (!others.length) return { item, filled: [] };
  // Prima i volumi più completi: i loro dati sono i più affidabili.
  others.sort((a, b) => dnaCompleteness(b) - dnaCompleteness(a));
  const out: LibraryItem = { ...item };
  const rec = out as unknown as Record<string, unknown>;
  const filled: string[] = [];
  for (const k of SERIES_FIELDS) {
    if (!empty(rec[k])) continue;
    const src = others.find(o => !empty((o as unknown as Record<string, unknown>)[k]));
    if (src) { rec[k] = (src as unknown as Record<string, unknown>)[k]; filled.push(k); }
  }
  const have = new Set((out.contributors ?? []).map(c => normSeries(c.name)));
  const add = others.flatMap(o => o.contributors ?? []).filter(c => SERIES_ROLES.has(c.role) && !have.has(normSeries(c.name)) && (have.add(normSeries(c.name)), true));
  if (add.length) { out.contributors = [...(out.contributors ?? []), ...add]; filled.push('contributors'); }
  const total = Math.max(0, ...others.map(o => o.totalInSeries ?? 0));
  if (total > (out.totalInSeries ?? 0)) { out.totalInSeries = total; filled.push('totalInSeries'); }
  if (out.kind === 'libro' || out.kind === 'altro') {
    const kinds = others.map(o => o.kind).filter(k => k !== 'libro' && k !== 'altro');
    if (kinds.length) { out.kind = kinds[0]; filled.push('kind'); }
  }
  return { item: out, filled };
}

/* ===== src/wishlist.ts ===== */
// P000-C07-R04 · Wishlist System: identità, corrispondenze, serie dei desideri, trasferimento sicuro.
// Modulo puro (nessun accesso a interfaccia o rete), testato in tests/wishlist.test.ts.




/* ---------------- Identità: opera/numero, edizione, variant, copia ---------------- */

/** Esito di un confronto di identità (R04 §9): «certa» solo con conferma esplicita, mai dal solo codice o titolo. */
type Match = 'certa' | 'possibile' | 'assente';

interface Identity {
  /** Opera e numero */
  seriesKey?: string;
  issueNumber?: number;
  /** Edizione */
  code?: string;
  addon: string;
  printing?: number;
  edition: string;
  /** Variant */
  variant: VariantKind;
  /** false = variant non indicata (scheda legacy o desiderio generico): vale come standard non verificata. */
  variantKnown: boolean;
  variantLabel: string;
}

const seriesKeyOf = (x: Pick<LibraryItem, 'series' | 'issueNumber' | 'title'>) => { const n = seriesName(x); return n ? normSeries(n) : undefined; };

function identityOfItem(i: LibraryItem): Identity {
  return {
    seriesKey: seriesKeyOf(i), issueNumber: i.issueNumber, code: i.code || undefined, addon: i.addon ?? '', printing: i.printing,
    edition: i.edition ? normSeries(i.edition) : '', variant: i.isVariant ? 'variant' : 'standard', variantKnown: i.isVariant !== undefined,
    variantLabel: normVariantLabel(i.variantDescription),
  };
}

function identityOfWish(w: WishlistItem): Identity {
  return {
    seriesKey: seriesKeyOf(w), issueNumber: w.issueNumber, code: w.code || undefined, addon: w.addon ?? '', printing: w.printing,
    edition: w.edition ? normSeries(w.edition) : '', variant: w.variantKind ?? 'standard', variantKnown: w.variantKind !== undefined,
    variantLabel: normVariantLabel(w.variantLabel),
  };
}

/**
 * Confronto tra due identità.
 * - certa: SOLO se chi chiama ha una conferma esplicita (desiderio di partenza o scelta dell'utente);
 * - possibile: stesso codice e supplemento (qualunque variant), oppure senza codice con stessa serie e stesso numero;
 * - assente: codici diversi, o nessun riscontro. Il titolo da solo non conta mai.
 */
function matchIdentity(a: Identity, b: Identity, opts: { confirmed?: boolean } = {}): Match {
  if (opts.confirmed) return 'certa';
  if (a.code && b.code) return a.code === b.code && a.addon === b.addon ? 'possibile' : 'assente';
  if (a.seriesKey && b.seriesKey && a.issueNumber != null && a.issueNumber === b.issueNumber && a.seriesKey === b.seriesKey) return 'possibile';
  return 'assente';
}

/** Etichetta leggibile dell'identità di una copia o di un desiderio. */
function identityLabel(x: { isVariant?: boolean; variantDescription?: string; printing?: number } | { variantKind?: VariantKind; variantLabel?: string; printing?: number }): string {
  const isWish = 'variantKind' in x || 'variantLabel' in x;
  const kind: VariantKind | undefined = isWish ? (x as WishlistItem).variantKind : (x as LibraryItem).isVariant === undefined ? undefined : (x as LibraryItem).isVariant ? 'variant' : 'standard';
  const label = isWish ? (x as WishlistItem).variantLabel : (x as LibraryItem).variantDescription;
  const base = kind === 'variant' ? `Variant${label?.trim() ? `: ${label.trim()}` : ' (senza descrizione)'}` : kind === 'standard' ? 'Standard' : 'Standard (non verificata)';
  return x.printing && x.printing > 1 ? `${base} · ristampa ${x.printing - 1}` : base;
}

/* ---------------- Controllo su Libreria e Wishlist (anche offline) ---------------- */

interface OwnedGroup {
  key: string;
  label: string;
  items: LibraryItem[];
  /** false = identità non verificata (variant non indicata): mostrata come tale, mai come certa. */
  verified: boolean;
}
interface WishedHit {
  wish: WishlistItem;
  /** Desiderio già acquisito, in attesa di rimozione: non si può acquisire di nuovo. */
  pending: boolean;
}
type Scenario = 'nuovo' | 'posseduto' | 'desiderato' | 'misto' | 'incerto';
interface CheckResult {
  scenario: Scenario;
  owned: OwnedGroup[];
  wished: WishedHit[];
  /** Motivi dell'incertezza (scenario D), in italiano. */
  reasons: string[];
}

interface CodeLike { main: string; addon?: string; category: CodeCategory }

/** Copie possedute raggruppate per identità registrata (variant + descrizione + ristampa). */
function groupOwned(items: LibraryItem[]): OwnedGroup[] {
  const map = new Map<string, LibraryItem[]>();
  for (const i of items) {
    const k = `${i.issueNumber ?? ''}|${i.isVariant === undefined ? 'u' : i.isVariant ? 'v' : 's'}|${normVariantLabel(i.variantDescription)}|${i.printing ?? ''}|${i.addon ?? ''}`;
    map.set(k, [...(map.get(k) ?? []), i]);
  }
  return [...map.entries()].map(([key, list]) => ({
    key, items: list, verified: list.every(i => i.isVariant !== undefined),
    label: `${list[0].issueNumber != null ? `N. ${list[0].issueNumber} · ` : ''}${identityLabel(list[0])}${list[0].addon ? ` · supplemento ${list[0].addon}` : ''}`,
  }));
}

/** Desideri collegati a una copia già salvata (trasferimento riuscito ma rimozione non ancora scritta). */
function linkedWishIds(items: LibraryItem[]): Set<string> {
  return new Set(items.map(i => i.fromWishId).filter((x): x is string => Boolean(x)));
}

function scenarioOf(owned: OwnedGroup[], wished: WishedHit[], reasons: string[]): Scenario {
  if (reasons.length) return 'incerto';
  if (owned.length && wished.length) return 'misto';
  if (owned.length) return 'posseduto';
  if (wished.length) return 'desiderato';
  return 'nuovo';
}

/**
 * Primo controllo, sul solo codice letto e sui dati locali (prima del lookup, funziona offline).
 * Senza supplemento, un ISSN da edicola o un UPC identificano la testata, non l'uscita: tutte le copie con quel codice
 * sono «possibili» e la scelta è manuale (scenario D).
 */
function checkCode(code: CodeLike, items: LibraryItem[], wishes: WishlistItem[]): CheckResult {
  const addon = code.addon ?? '';
  const loose = !addon && (code.category === 'IT_NEWSSTAND_ISSN' || code.category === 'USA_COMIC_UPC');
  const hit = (c?: string, a?: string) => c === code.main && ((a ?? '') === addon || (loose && Boolean(a)));
  const ownedItems = items.filter(i => hit(i.code, i.addon));
  const linked = linkedWishIds(items);
  const wished = wishes.filter(w => hit(w.code, w.addon)).map(w => ({ wish: w, pending: linked.has(w.id) }));
  const owned = groupOwned(ownedItems);
  const reasons: string[] = [];
  const numbers = new Set([...ownedItems.map(i => i.issueNumber ?? null), ...wished.map(w => w.wish.issueNumber ?? null)]);
  if (loose && (ownedItems.some(i => i.addon) || wished.some(w => w.wish.addon))) {
    reasons.push(code.category === 'IT_NEWSSTAND_ISSN'
      ? 'Codice da edicola senza numero dell\'uscita: identifica la testata, non il numero.'
      : 'Codice UPC senza supplemento: identifica la testata, non il numero né la variant.');
  } else if (numbers.size > 1) {
    reasons.push('Lo stesso codice compare con numeri diversi: serve una verifica.');
  }
  const variantLabels = new Set(ownedItems.filter(i => i.isVariant).map(i => normVariantLabel(i.variantDescription)));
  if (variantLabels.size > 1) reasons.push('Con questo codice ci sono variant con descrizioni diverse: potrebbero essere la stessa variant (da verificare).');
  return { scenario: scenarioOf(owned, wished, reasons), owned, wished, reasons };
}

/**
 * Secondo controllo, dopo l'identificazione o dopo modifiche dei dati: aggiunge le corrispondenze «possibili»
 * per serie e numero con codice diverso o assente (es. un desiderio creato dai mancanti, che non ha codice).
 */
function checkVolume(volume: LibraryItem, items: LibraryItem[], wishes: WishlistItem[], base?: CheckResult): CheckResult {
  const me = identityOfItem(volume);
  const seenItems = new Set((base?.owned ?? []).flatMap(g => g.items.map(i => i.id)));
  const seenWishes = new Set((base?.wished ?? []).map(w => w.wish.id));
  const sameIssue = (x: Identity) => Boolean(me.seriesKey && x.seriesKey === me.seriesKey && me.issueNumber != null && x.issueNumber === me.issueNumber);
  const extraItems = items.filter(i => i.id !== volume.id && !seenItems.has(i.id) && (matchIdentity(me, identityOfItem(i)) === 'possibile' || sameIssue(identityOfItem(i))));
  const linked = linkedWishIds(items);
  const extraWishes = wishes.filter(w => !seenWishes.has(w.id) && (matchIdentity(me, identityOfWish(w)) === 'possibile' || sameIssue(identityOfWish(w))));
  const owned = [...(base?.owned ?? []), ...groupOwned(extraItems)];
  const wished = [...(base?.wished ?? []), ...extraWishes.map(w => ({ wish: w, pending: linked.has(w.id) }))];
  const reasons = [...(base?.reasons ?? [])];
  if (extraItems.some(i => i.code && me.code && i.code !== me.code)) reasons.push('Hai già questo numero della serie con un codice diverso: altra edizione o variant?');
  return { scenario: scenarioOf(owned, wished, reasons), owned, wished, reasons };
}

/* ---------------- Verifica finale prima del trasferimento (R04-D1) ---------------- */

type FinalCheck = 'coerente' | 'divergente' | 'incerta';
interface FinalCheckResult { result: FinalCheck; notes: string[] }

/**
 * Identità finale della copia acquisita rispetto al desiderio di partenza. fromWishId da solo non basta:
 * - divergente: codici diversi, numero diverso, standard contro variant, ristampa diversa;
 * - incerta: variant con descrizioni diverse o mancanti (R04-D3), nessun elemento confrontabile;
 * - coerente: nessuna differenza e almeno un riscontro (codice uguale, oppure serie e numero uguali).
 */
function finalCheck(item: LibraryItem, wish: WishlistItem): FinalCheckResult {
  const a = identityOfItem(item), b = identityOfWish(wish);
  const div: string[] = [], unsure: string[] = [];
  let evidence = false;
  if (a.code && b.code) {
    if (a.code !== b.code || a.addon !== b.addon) div.push(`Codice diverso (${b.code}${b.addon ? ` + ${b.addon}` : ''} nel desiderio, ${a.code}${a.addon ? ` + ${a.addon}` : ''} nella copia).`);
    else evidence = true;
  }
  if (b.issueNumber != null && a.issueNumber != null && a.issueNumber !== b.issueNumber) div.push(`Numero diverso (${b.issueNumber} nel desiderio, ${a.issueNumber} nella copia).`);
  if (b.seriesKey && a.seriesKey && b.seriesKey !== a.seriesKey) div.push('Serie diversa.');
  if (b.seriesKey && a.seriesKey === b.seriesKey && b.issueNumber != null && a.issueNumber === b.issueNumber) evidence = true;
  if (a.variant !== b.variant) {
    // Desiderio generico (variant non indicata) e copia variant: non si può dire che sia la stessa cosa.
    if (!b.variantKnown && a.variant === 'variant') unsure.push('Il desiderio non indica una variant, la copia è una variant.');
    else if (!a.variantKnown && b.variant === 'variant') unsure.push('Il desiderio è una variant, la copia non indica la variant.');
    else div.push(b.variant === 'variant' ? 'Il desiderio è una variant, la copia è standard.' : 'Il desiderio è standard, la copia è una variant.');
  } else if (a.variant === 'variant' && a.variantLabel !== b.variantLabel) {
    unsure.push(a.variantLabel && b.variantLabel ? 'Descrizioni della variant diverse: potrebbero indicare la stessa variant o due diverse.' : 'Manca la descrizione della variant in uno dei due.');
  }
  if (a.printing != null && b.printing != null && a.printing !== b.printing) div.push('Ristampa diversa.');
  if (a.edition && b.edition && a.edition !== b.edition) unsure.push('Edizione indicata in modo diverso.');
  if (!evidence && !div.length) unsure.push('Nessun codice o numero di serie confrontabile.');
  return div.length ? { result: 'divergente', notes: [...div, ...unsure] } : unsure.length ? { result: 'incerta', notes: unsure } : { result: 'coerente', notes: [] };
}

/**
 * Riconciliazione (all'avvio e al ritorno in primo piano): rimuove un desiderio solo se una copia SALVATA lo richiama
 * (fromWishId, scritto dopo la verifica o la conferma) e la sua identità non è nel frattempo diventata divergente.
 */
function reconcileWishlist(items: LibraryItem[], wishes: WishlistItem[]): { remove: string[]; conflicts: string[] } {
  const remove: string[] = [], conflicts: string[] = [];
  for (const w of wishes) {
    const copy = items.find(i => i.fromWishId === w.id);
    if (!copy) continue;
    if (finalCheck(copy, w).result === 'divergente') conflicts.push(w.id); else remove.push(w.id);
  }
  return { remove, conflicts };
}

/* ---------------- Operazioni sulla lista ---------------- */

/** Stesso desiderio già presente? Stesso codice e stessa variant, oppure (senza codice) stessa serie, numero e variant. */
function sameWish(a: WishlistItem, b: WishlistItem): boolean {
  const x = identityOfWish(a), y = identityOfWish(b);
  if (x.variant !== y.variant || x.variantLabel !== y.variantLabel || (x.printing ?? 1) !== (y.printing ?? 1)) return false;
  if (x.code || y.code) return x.code === y.code && x.addon === y.addon;
  return Boolean(x.seriesKey && x.seriesKey === y.seriesKey && x.issueNumber != null && x.issueNumber === y.issueNumber);
}

/** Aggiunge senza duplicare (né per id né per identità). Restituisce la lista nuova e i desideri effettivamente aggiunti. */
function addWishes(current: WishlistItem[], incoming: WishlistItem[]): { list: WishlistItem[]; added: WishlistItem[]; skipped: WishlistItem[] } {
  const list = [...current];
  const added: WishlistItem[] = [], skipped: WishlistItem[] = [];
  for (const w of incoming) {
    if (list.some(x => x.id === w.id || sameWish(x, w))) { skipped.push(w); continue; }
    list.unshift(w); added.push(w);
  }
  return { list, added, skipped };
}

const removeWish = (current: WishlistItem[], id: string) => current.filter(w => w.id !== id);

function upsertWish(current: WishlistItem[], w: WishlistItem): WishlistItem[] {
  return current.some(x => x.id === w.id) ? current.map(x => (x.id === w.id ? w : x)) : [w, ...current];
}

/** Ripulisce un desiderio prima di salvarlo: copertina solo editoriale, numeri validi, testi senza spazi superflui. */
function sanitizeWish(w: WishlistItem): WishlistItem {
  const out: WishlistItem = { ...w, title: w.title.trim() };
  if (out.coverUrl && !isEditorialCover(out.coverUrl)) delete out.coverUrl;
  for (const k of ['subtitle', 'series', 'publisher', 'imprint', 'language', 'edition', 'variantLabel', 'code', 'addon'] as const) {
    const v = out[k];
    if (typeof v === 'string') { const t = v.trim(); if (t) out[k] = t; else delete out[k]; }
  }
  if (out.issueNumber != null && !(Number.isFinite(out.issueNumber) && out.issueNumber > 0)) delete out.issueNumber;
  if (out.totalInSeries != null && !(Number.isFinite(out.totalInSeries) && out.totalInSeries > 0)) delete out.totalInSeries;
  if (out.variantKind !== 'variant') delete out.variantLabel;
  if (out.contributors) out.contributors = out.contributors.filter(c => c.name.trim());
  return out;
}

/** Desiderio dai dati di una copia o di una scheda (solo opera, edizione e variant: mai dati personali o foto). */
function wishFromItem(i: LibraryItem, id: string, now: string, source: WishSource, variant?: { kind: VariantKind; label?: string }): WishlistItem {
  return sanitizeWish({
    id, kind: i.kind, title: i.title, subtitle: i.subtitle, series: i.series, issueNumber: i.issueNumber, totalInSeries: i.totalInSeries,
    contributors: i.contributors, publisher: i.publisher, imprint: i.imprint, language: i.language, edition: i.edition, printing: i.printing,
    variantKind: variant ? variant.kind : i.isVariant === undefined ? undefined : i.isVariant ? 'variant' : 'standard',
    variantLabel: variant ? variant.label : i.variantDescription,
    code: i.code, addon: i.addon, category: i.category, codeVerified: Boolean(i.code), isbn13: i.isbn13, isbn10: i.isbn10, issn: i.issn,
    coverUrl: i.coverUrl, source, dataSource: i.source === 'manuale' ? undefined : i.source, addedAt: now,
  });
}

/** Scheda di partenza per acquisire un desiderio: stessi dati bibliografici, nessun dato personale. */
function itemFromWish(w: WishlistItem, id: string, now: string): LibraryItem {
  return {
    id, kind: w.kind, title: w.title, subtitle: w.subtitle, series: w.series, issueNumber: w.issueNumber, totalInSeries: w.totalInSeries,
    contributors: w.contributors, publisher: w.publisher, imprint: w.imprint, language: w.language, edition: w.edition, printing: w.printing,
    isVariant: w.variantKind === undefined ? undefined : w.variantKind === 'variant', variantDescription: w.variantLabel,
    code: w.code, addon: w.addon, category: w.category, isbn13: w.isbn13, isbn10: w.isbn10, issn: w.issn, coverUrl: w.coverUrl,
    source: w.dataSource ?? 'manuale', addedAt: now,
  };
}

/** Desiderio da un risultato di ricerca testuale: dati della fonte così come sono, codice NON verificato. */
function wishFromLookup(r: LookupResult, id: string, now: string, kind: ItemKind): WishlistItem {
  return sanitizeWish({
    id, kind: r.kind ?? kind, title: r.title ?? '', subtitle: r.subtitle, series: r.series, issueNumber: r.issueNumber, contributors: r.contributors,
    publisher: r.publisher, language: r.language, edition: r.edition, code: r.isbn13 ?? r.code, isbn13: r.isbn13, isbn10: r.isbn10,
    category: r.isbn13 ? 'STANDARD_ISBN' : undefined, codeVerified: false, coverUrl: r.coverUrl, source: 'ricerca', dataSource: r.source, addedAt: now,
  });
}

/* ---------------- Serie e mancanti ---------------- */

/** Numeri aggiungibili in blocco: i mancanti noti. Con totale sconosciuto solo le lacune fino al numero più alto posseduto, con avviso. */
function addableMissing(series: Series, wishes: WishlistItem[]): { numbers: number[]; warning?: string } {
  const wished = wishedNumbers(series, wishes);
  const numbers = series.missing.filter(n => !wished.has(n));
  return series.totalKnown ? { numbers } : {
    numbers,
    warning: `Totale della serie non noto: si considerano solo le lacune fino al n. ${series.total}. Eventuali volumi successivi non sono inclusi.`,
  };
}

/** Desideri che appartengono a una serie della collezione (stessa chiave o nome di una delle sue schede). */
function wishesOfSeries(series: Series, wishes: WishlistItem[]): WishlistItem[] {
  const keys = new Set([series.key, ...series.items.map(i => seriesKeyOf(i)).filter((k): k is string => Boolean(k))]);
  return wishes.filter(w => { const k = seriesKeyOf(w); return k !== undefined && keys.has(k); });
}

function wishedNumbers(series: Series, wishes: WishlistItem[]): Set<number> {
  return new Set(wishesOfSeries(series, wishes).map(w => w.issueNumber).filter((n): n is number => n != null));
}

/** Nuovi desideri per i numeri scelti di una serie (senza codice: l'edizione si verifica quando si acquisisce). */
function missingToWishes(series: Series, numbers: number[], wishes: WishlistItem[], makeId: () => string, now: string): WishlistItem[] {
  const wished = wishedNumbers(series, wishes);
  const ref = [...series.items].sort((a, b) => (a.issueNumber ?? 0) - (b.issueNumber ?? 0))[0];
  return [...new Set(numbers)].filter(n => !wished.has(n) && !series.owned.has(n)).sort((a, b) => a - b).map(n => sanitizeWish({
    id: makeId(), kind: series.kind, title: series.name, series: series.name, issueNumber: n,
    totalInSeries: series.totalKnown ? series.total : undefined, publisher: series.publisher, imprint: ref?.imprint, language: ref?.language,
    contributors: ref?.contributors, source: 'mancanti', addedAt: now,
  }));
}

interface WishSeriesGroup {
  key: string;
  name: string;
  wishes: WishlistItem[];
  /** Serie corrispondente nella collezione, se c'è. */
  owned?: Series;
  /** Numeri mancanti nella collezione e non desiderati. */
  otherMissing: number[];
}

/** Vista Serie della Wishlist: derivata dalla stessa lista dei desideri (nessuna seconda lista salvata). */
function buildWishSeries(wishes: WishlistItem[], collectionSeries: Series[]): { groups: WishSeriesGroup[]; singles: WishlistItem[] } {
  const map = new Map<string, WishlistItem[]>();
  const singles: WishlistItem[] = [];
  for (const w of wishes) {
    const k = seriesKeyOf(w);
    if (!k) { singles.push(w); continue; }
    map.set(k, [...(map.get(k) ?? []), w]);
  }
  const groups: WishSeriesGroup[] = [];
  for (const [key, list] of map) {
    const owned = collectionSeries.find(s => s.key === key || s.items.some(i => seriesKeyOf(i) === key));
    const nums = new Set(list.map(w => w.issueNumber).filter((n): n is number => n != null));
    groups.push({
      key, name: owned?.name ?? seriesName(list[0]) ?? list[0].title, owned,
      wishes: [...list].sort((a, b) => (a.issueNumber ?? 0) - (b.issueNumber ?? 0)),
      otherMissing: owned ? owned.missing.filter(n => !nums.has(n)) : [],
    });
  }
  groups.sort((a, b) => b.wishes.length - a.wishes.length || a.name.localeCompare(b.name));
  return { groups, singles };
}

/** Ricerca locale nella Wishlist (titolo, serie, autori, editore, codici, variant). */
function wishMatchesQuery(w: WishlistItem, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [w.title, w.subtitle, w.series, w.publisher, w.imprint, w.code, w.isbn13, w.isbn10, w.variantLabel, ...(w.contributors ?? []).map(c => c.name)]
    .some(f => f?.toLowerCase().includes(t));
}

/* ---------------- Scritture serializzate (doppi tap, retry, aggiornamenti obsoleti) ---------------- */

/**
 * Valore persistito con scritture in coda: ogni operazione parte dal valore più recente (mai da una copia obsoleta)
 * e le scritture arrivano allo storage nell'ordine in cui sono state chieste.
 * - commit: prima scrive, poi pubblica (se la scrittura fallisce lo stato non cambia e l'errore torna a chi chiama);
 * - optimistic: pubblica subito e scrive in coda (comportamento storico della collezione, errore ignorato).
 */
class SerialStore<T> {
  private chain: Promise<unknown> = Promise.resolve();
  constructor(public current: T, private readonly save: (v: T) => Promise<void>, private readonly publish: (v: T) => void) {}

  commit(change: (cur: T) => T): Promise<T> {
    const run = async () => {
      const next = change(this.current);
      if (next === this.current) return next;
      await this.save(next);
      this.current = next;
      this.publish(next);
      return next;
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => undefined);
    return p;
  }

  optimistic(change: (cur: T) => T): Promise<void> {
    const next = change(this.current);
    this.current = next;
    this.publish(next);
    const p = this.chain.then(() => this.save(next), () => this.save(next));
    this.chain = p.catch(() => undefined);
    return p;
  }

  /** Sostituisce il valore senza scrivere (caricamento iniziale). */
  reset(v: T) { this.current = v; this.publish(v); }
}

/* ---------------- Trasferimento Wishlist → Libreria ---------------- */

type TransferOutcome =
  | { status: 'salvato' }
  /** Primo salvataggio fallito: nessuna copia nello stato, desiderio intatto; si può ritentare con lo stesso id. */
  | { status: 'copia-non-salvata'; error: string }
  /** Copia salvata, rimozione del desiderio fallita: desiderio «acquisito, rimozione in sospeso». */
  | { status: 'rimozione-in-sospeso'; error: string }
  | { status: 'desiderio-assente' };

/**
 * Sequenza obbligatoria (R04 §10): desiderio specifico → identità finale già verificata o confermata da chi chiama →
 * id copia stabile (già nella copia) → salvataggio della copia atteso → rimozione del desiderio attesa. Mai al contrario.
 */
async function transferWish(opts: {
  copy: LibraryItem; wishId: string; items: SerialStore<LibraryItem[]>; wishes: SerialStore<WishlistItem[]>; link: boolean;
}): Promise<TransferOutcome> {
  const { copy, wishId, items, wishes, link } = opts;
  if (!wishes.current.some(w => w.id === wishId)) return { status: 'desiderio-assente' };
  const saved: LibraryItem = link ? { ...copy, fromWishId: wishId } : (({ fromWishId: _f, ...rest }) => rest)(copy);
  try {
    await items.commit(cur => (cur.some(i => i.id === saved.id) ? cur.map(i => (i.id === saved.id ? saved : i)) : [saved, ...cur]));
  } catch (e) {
    return { status: 'copia-non-salvata', error: (e as Error).message };
  }
  if (!link) return { status: 'salvato' };
  try {
    await wishes.commit(cur => removeWish(cur, wishId));
  } catch (e) {
    return { status: 'rimozione-in-sospeso', error: (e as Error).message };
  }
  return { status: 'salvato' };
}

/* ===== src/semantic.ts ===== */
// P000-C07-R04 · Palette semantica approvata (Master Project Register §19, 16.12.26). Condivisa da W01 e W02.
// Token NUOVI e separati: i token approvati di materiali, testo e pacchetti non cambiano.
// Contrasto da verificare in C08 (R04-D4): Mancante chiaro, testo su superficie, è sotto 4,5:1.

type SemanticState = 'owned' | 'wished' | 'missing';

const SEMANTIC_BASE: Record<SemanticState, string> = {
  owned: '#C5A572', // Champagne Gold — posseduto
  wished: '#8CA99A', // Dusty Jade — desiderato
  missing: '#A49B90', // Smoky Quartz — mancante
};

interface SemanticPair { surface: string; text: string }

const SEMANTIC_LIGHT: Record<SemanticState, SemanticPair> = {
  owned: { surface: '#E8D3AF', text: '#745321' },
  wished: { surface: '#D7E5D9', text: '#41634F' },
  missing: { surface: '#EDE6DD', text: '#776D60' },
};

const SEMANTIC_DARK: Record<SemanticState, SemanticPair> = {
  owned: { surface: '#695332', text: '#F2D59D' },
  wished: { surface: '#344E43', text: '#C0DBCA' },
  missing: { surface: '#393536', text: '#C0B6AA' },
};

/** Icona che distingue lo stato anche senza colore: check posseduto, cuore desiderato, più mancante. */
const SEMANTIC_ICON: Record<SemanticState, 'check' | 'heart' | 'plus'> = { owned: 'check', wished: 'heart', missing: 'plus' };
const SEMANTIC_LABEL: Record<SemanticState, string> = { owned: 'Posseduto', wished: 'Desiderato', missing: 'Mancante' };

const semanticPair = (dark: boolean, s: SemanticState): SemanticPair => (dark ? SEMANTIC_DARK : SEMANTIC_LIGHT)[s];

/* ===== src/ui.tsx ===== */
/* Design system "Premium Editorial" (concept UI/UX v0.0.1): superfici neutre, accento oro champagne desaturato. */
interface Palette {
  dark: boolean; bg: string; card: string; line: string; accent: string; ink: string; soft: string;
  onAccent: string; ok: string; danger: string; accentSoft: string;
}
const DARK: Palette = {
  dark: true, bg: '#111517', card: '#1C1D21', line: '#34363B', accent: '#D4AE76', ink: '#F4F4F2', soft: '#A5A5A5',
  onAccent: '#111517', ok: '#79B99B', danger: '#E07A6A', accentSoft: '#3A3226',
};
const LIGHT: Palette = {
  dark: false, bg: '#F5F3EF', card: '#FFFFFF', line: '#E3E0DA', accent: '#947044', ink: '#202124', soft: '#727272',
  onAccent: '#FFFFFF', ok: '#2E7D4F', danger: '#B3412F', accentSoft: '#EFE6D8',
};

/** Colori di copertina "di ripiego", come nei mockup del concept. */
const COVER_COLORS = ['#7C6450', '#7A3A3E', '#344B63', '#5F6E50', '#66546F', '#8A5E34'];
function coverColor(key: string): string {
  let h = 2166136261; // FNV-1a: colori ben distribuiti anche per titoli simili
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return COVER_COLORS[(h >>> 0) % COVER_COLORS.length];
}

/** Margini di sicurezza senza librerie extra. Android (edge-to-edge): barra di stato in alto, barra di navigazione in basso. */
function useInsets(): { top: number; bottom: number } {
  // P000-C06: inset dinamici da react-native-safe-area-context (verificato in P000-C00 T3), senza stime manuali.
  const i = useSafeAreaInsets();
  const preview = previewInsets();
  return preview ?? { top: i.top, bottom: i.bottom };
}

/** Solo anteprima web: "?inset=38,22" simula barra di stato e barra di navigazione di Android. */
function previewInsets(): { top: number; bottom: number } | null {
  if (Platform.OS !== 'web') return null;
  try {
    const m = typeof location !== 'undefined' ? /[?&]inset=(\d+),(\d+)/.exec(location.search) : null;
    return m ? { top: Number(m[1]), bottom: Number(m[2]) } : null;
  } catch { return null; }
}

/** Nome provvisorio dell'app (Home v2.1: nome ancora da decidere). Cambiarlo qui basta per tutta l'app. */
const APP_NAME = 'EX LIBRIS';

/* Icone disegnate con View: nessuna libreria di icone (Snack non risolve bene le dipendenze extra). */
function NavIcon({ name, color }: { name: 'home' | 'libreria' | 'serie' | 'wishlist' | 'profilo'; color: string }) {
  const b = { borderColor: color, borderWidth: 2 } as const;
  if (name === 'wishlist') return <HeartIcon color={color} size={22} outline />;
  if (name === 'home') return (
    <View style={{ width: 22, height: 22, alignItems: 'center' }}>
      <View style={[b, { width: 13, height: 13, borderRightWidth: 0, borderBottomWidth: 0, transform: [{ rotate: '45deg' }], marginTop: 4 }]} />
      <View style={[b, { width: 14, height: 9, borderTopWidth: 0, marginTop: -6 }]} />
    </View>
  );
  if (name === 'libreria') return (
    <View style={{ width: 22, height: 22, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 2 }}>
      {[18, 14, 18].map((h, i) => <View key={i} style={[b, { width: 6, height: h, borderRadius: 1 }]} />)}
    </View>
  );
  if (name === 'serie') return (
    <View style={{ width: 22, height: 22, flexDirection: 'row', flexWrap: 'wrap', gap: 3, alignContent: 'center', justifyContent: 'center' }}>
      {[0, 1, 2, 3].map(i => <View key={i} style={[b, { width: 8, height: 8, borderRadius: 2 }]} />)}
    </View>
  );
  return (
    <View style={{ width: 22, height: 22, alignItems: 'center' }}>
      <View style={[b, { width: 9, height: 9, borderRadius: 5, marginTop: 1 }]} />
      <View style={[b, { width: 16, height: 8, borderTopLeftRadius: 8, borderTopRightRadius: 8, borderBottomWidth: 0, marginTop: 2 }]} />
    </View>
  );
}

/**
 * C07-R04 · Cuore disegnato con View (nessuna libreria): quadrato ruotato di 45° + due cerchi sui lati superiori.
 * outline: solo il contorno (barra di navigazione, come le altre icone); altrimenti pieno (stato «desiderato»).
 */
function HeartIcon({ color, size = 16, outline = false }: { color: string; size?: number; outline?: boolean }) {
  const a = size * 0.46; // lato del quadrato
  const d = a; // diametro dei lobi
  const k = a / Math.SQRT2;
  const cx = size / 2, cy = size * 0.56;
  const w = outline ? Math.max(1.5, size / 11) : 0;
  const lobe = (left: boolean) => ({
    position: 'absolute' as const, width: d, height: d, borderRadius: d / 2,
    left: cx + (left ? -k / 2 : k / 2) - d / 2, top: cy - k / 2 - d / 2,
    ...(outline
      ? { borderWidth: w, borderColor: color, ...(left ? { borderRightColor: 'transparent', borderBottomColor: 'transparent' } : { borderLeftColor: 'transparent', borderBottomColor: 'transparent' }), transform: [{ rotate: '0deg' }] }
      : { backgroundColor: color }),
  });
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', width: a, height: a, left: cx - a / 2, top: cy - a / 2, transform: [{ rotate: '45deg' }],
        ...(outline ? { borderRightWidth: w, borderBottomWidth: w, borderColor: color } : { backgroundColor: color }) }} />
      <View style={lobe(true)} />
      <View style={lobe(false)} />
    </View>
  );
}

/** C07-R04 · Icone di stato (check, cuore, più): distinguono posseduto, desiderato e mancante anche senza colore. */
function StateIcon({ name, color, size = 14 }: { name: 'check' | 'heart' | 'plus'; color: string; size?: number }) {
  if (name === 'heart') return <HeartIcon color={color} size={size} />;
  const w = Math.max(1.5, size / 7);
  if (name === 'check') return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: size * 0.38, height: size * 0.7, borderRightWidth: w, borderBottomWidth: w, borderColor: color, transform: [{ rotate: '45deg' }], marginTop: -size * 0.12 }} />
    </View>
  );
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', width: size * 0.75, height: w, backgroundColor: color, borderRadius: w / 2 }} />
      <View style={{ position: 'absolute', width: w, height: size * 0.75, backgroundColor: color, borderRadius: w / 2 }} />
    </View>
  );
}

function BarcodeIcon({ color }: { color: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'stretch', height: 18, gap: 1.5 }}>
      {[2, 1, 3, 1, 2, 1, 1, 3, 1, 2].map((w, i) => <View key={i} style={{ width: w, backgroundColor: color }} />)}
    </View>
  );
}

const ThemeCtx = createContext<Palette>(DARK);
const ThemeProvider = ThemeCtx.Provider;

function useUI() {
  const C = useContext(ThemeCtx);
  const s = useMemo(() => makeStyles(C), [C]);
  return { C, s };
}

function Chips<T extends string>({ value, options, onChange, allowClear }: {
  value: T | undefined; options: { k: T; label: string }[]; onChange: (k: T | undefined) => void; allowClear?: boolean;
}) {
  const { s } = useUI();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
      {options.map(o => (
        <Pressable key={o.k} onPress={() => onChange(allowClear && value === o.k ? undefined : o.k)} style={[s.chip, value === o.k && s.chipOn]}>
          <Text style={[s.chipText, value === o.k && s.chipTextOn]}>{o.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

function Field({ label, value, onChange, numeric, multiline, placeholder }: {
  label: string; value: string | number | undefined; onChange: (v: string) => void; numeric?: boolean; multiline?: boolean; placeholder?: string;
}) {
  const { s, C } = useUI();
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        value={value === undefined ? '' : String(value)} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={C.soft}
        style={[s.input, { marginHorizontal: 0 }, multiline && { minHeight: 110, textAlignVertical: 'top' }]}
        keyboardType={numeric ? 'number-pad' : 'default'} multiline={multiline}
      />
    </View>
  );
}

function Section({ title, open, onToggle, children, hint }: { title: string; open: boolean; onToggle: () => void; children: React.ReactNode; hint?: string }) {
  const { s } = useUI();
  return (
    <View style={s.section}>
      <Pressable onPress={onToggle} style={s.sectionHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={s.sectionTitle}>{title}</Text>
        <Text style={s.small}>{hint ? `${hint}  ` : ''}{open ? '▲' : '▼'}</Text>
      </Pressable>
      {open && <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>{children}</View>}
    </View>
  );
}

const SANS = Platform.select({ ios: 'System', default: undefined });

function makeStyles(C: Palette) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: C.bg },
    body: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12 },
    h1: { fontSize: 30, fontWeight: '800', color: C.ink, letterSpacing: -0.5, fontFamily: SANS },
    h2: { fontSize: 20, fontWeight: '700', color: C.ink, letterSpacing: -0.2 },
    eyebrow: { fontSize: 12, fontWeight: '700', color: C.accent, letterSpacing: 0.4 },
    linkBtn: { padding: 10 }, linkText: { color: C.accent, fontWeight: '600', fontSize: 15 },
    input: { backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16, color: C.ink, marginHorizontal: 16, marginVertical: 6 },
    chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 6 },
    chip: { borderRadius: 20, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.card },
    chipOn: { backgroundColor: C.accent, borderColor: C.accent },
    chipText: { color: C.ink, fontSize: 14 }, chipTextOn: { color: C.onAccent, fontWeight: '700' },
    row: { flexDirection: 'row', gap: 12, alignItems: 'center', marginHorizontal: 16, marginBottom: 8, padding: 10, borderRadius: 12, backgroundColor: C.card },
    thumb: { width: 44, height: 64, borderRadius: 4, backgroundColor: C.line },
    rowTitle: { fontSize: 16, fontWeight: '600', color: C.ink }, rowSub: { fontSize: 13, color: C.soft, marginTop: 2 },
    empty: { padding: 24, color: C.soft, fontSize: 16, textAlign: 'center' },
    tabs: { flexDirection: 'row', borderTopColor: C.line, borderTopWidth: StyleSheet.hairlineWidth, backgroundColor: C.card },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 64, gap: 4 },
    tabText: { fontSize: 11, color: C.soft, fontWeight: '600' }, tabTextActive: { color: C.accent },
    tabPlus: { width: 48, height: 40, borderRadius: 12, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
    tabPlusText: { color: C.onAccent, fontSize: 28, fontWeight: '600', marginTop: -2 },
    camWrap: { height: 280, margin: 16, borderRadius: 16, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
    aim: { width: '80%', height: 110, borderColor: C.accent, borderWidth: 2, borderRadius: 8 },
    busy: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', gap: 8 },
    busyText: { color: '#fff', fontSize: 16 },
    card: { backgroundColor: C.card, borderRadius: 16, padding: 16, marginHorizontal: 16, marginTop: 12, borderColor: C.line, borderWidth: 1 },
    cardTitle: { fontSize: 17, fontWeight: '700', color: C.ink, marginBottom: 4 },
    small: { fontSize: 13, color: C.soft, marginBottom: 2 },
    body16: { fontSize: 16, color: C.ink, lineHeight: 23 },
    info: { backgroundColor: C.accentSoft, borderRadius: 12, padding: 12, color: C.ink, fontSize: 14, marginTop: 10 },
    warn: { backgroundColor: C.dark ? '#3A2420' : '#FBE3DE', color: C.danger, padding: 12, marginHorizontal: 16, borderRadius: 12, fontSize: 14, marginTop: 8 },
    label: { fontSize: 13, color: C.soft, marginTop: 10, fontWeight: '600' },
    btn: { backgroundColor: C.accent, borderRadius: 12, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center', marginTop: 8, flexGrow: 1 },
    btnText: { color: C.onAccent, fontWeight: '700', fontSize: 16 },
    btnGhost: { backgroundColor: 'transparent', borderColor: C.line, borderWidth: 1 }, btnGhostText: { color: C.ink, fontWeight: '600', fontSize: 15 },
    rowBtns: { flexDirection: 'row', gap: 10, marginTop: 8 },
    section: { backgroundColor: C.card, borderRadius: 16, borderColor: C.line, borderWidth: 1, marginTop: 12 },
    sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14 },
    sectionTitle: { fontSize: 17, fontWeight: '700', color: C.ink },
    meter: { height: 6, backgroundColor: C.line, borderRadius: 3, overflow: 'hidden', marginTop: 6 },
    meterFill: { height: 6, backgroundColor: C.accent, borderRadius: 3 },
    person: { borderTopColor: C.line, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 8 },
    bento: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, marginTop: 12 },
    tile: { flexBasis: '47%', flexGrow: 1, backgroundColor: C.card, borderRadius: 14, padding: 14, borderColor: C.line, borderWidth: 1 },
    tileNum: { fontSize: 26, fontWeight: '800', color: C.accent, letterSpacing: -0.5 },
    tileLabel: { fontSize: 13, color: C.soft, marginTop: 2 },
    sectionLabel: { fontSize: 18, fontWeight: '700', color: C.ink, marginHorizontal: 16, marginTop: 22, marginBottom: 8 },
    kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 12, borderBottomColor: C.line, borderBottomWidth: StyleSheet.hairlineWidth },
    kvKey: { fontSize: 15, color: C.soft }, kvVal: { fontSize: 15, color: C.ink, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
    numCell: { width: '13%', minWidth: 42, aspectRatio: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
    tabBar: { flexDirection: 'row', gap: 22, borderBottomColor: C.line, borderBottomWidth: StyleSheet.hairlineWidth, marginHorizontal: 16, marginTop: 18 },
    tabItem: { paddingVertical: 12, minHeight: 48, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
    tabItemOn: { borderBottomColor: C.accent },
    tabItemText: { fontSize: 15, color: C.soft, fontWeight: '600' }, tabItemTextOn: { color: C.accent },
    sheetBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
    sheet: { backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 10 },
    sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: 14 },
    sheetItem: { paddingVertical: 14, minHeight: 56, borderBottomColor: C.line, borderBottomWidth: StyleSheet.hairlineWidth },
    stat: { flex: 1, backgroundColor: C.card, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
    slot: { flexDirection: 'row', gap: 14, alignItems: 'center', backgroundColor: C.card, borderRadius: 16, padding: 12, marginHorizontal: 16, marginTop: 10 },
    slotThumb: { width: 54, height: 76, borderRadius: 8, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    appTitle: { fontSize: 27, fontWeight: '800', color: C.ink, letterSpacing: -0.6 },
    search: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 14, marginHorizontal: 16 },
    homeHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: 16, marginTop: 22, marginBottom: 10 },
    homeHeadText: { fontSize: 18, fontWeight: '700', color: C.ink },
    statNum: { fontSize: 26, fontWeight: '800', color: C.ink, letterSpacing: -0.5 },
    addTile: { width: 96, height: 144, borderRadius: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, alignItems: 'center', justifyContent: 'center', gap: 4 },
    shelf: { height: 6, backgroundColor: '#8A5E34', borderRadius: 2, marginHorizontal: 12, marginBottom: 18 },
  });
}
type Styles = ReturnType<typeof makeStyles>;

/* ===== src/wallpapers.ts ===== */
// Manifesto degli sfondi: unico punto in cui sono elencati gli sfondi, i loro file e i pacchetti.
// Ogni sfondo ha un ID stabile (W01, W02…) e due varianti, Light e Dark, scelte dal tema.
// I file arrivano oggi via HTTPS dal deposito GitHub (sistema verificato in Snack, P000-C00);
// nella versione definitiva ogni variante avrà anche un `local` (require) che ha la precedenza.

interface WallpaperFile {
  /** Indirizzo HTTPS del file ottimizzato per l'app. */
  uri: string;
  /** Asset incluso nel pacchetto dell'app (require), quando disponibile. */
  local?: number;
  width: number;
  height: number;
  /** Peso del file in byte. */
  bytes: number;
  /** Colore neutro mostrato mentre il file carica o se non arriva. */
  fallback: string;
}

/** Pacchetto di sfondi. Solo struttura: nessuna funzione commerciale (Skin Pack Premium rinviate). */
interface WallpaperPack { id: string; name: string; premium: boolean }

/**
 * P000-C07 — Pacchetto grafico: un'unica entità con ID stabile, nome, variante Light e Dark, anteprime e configurazione.
 * Il tema sceglie la variante; Light e Dark non sono mai due pacchetti distinti.
 * Predisposizione (campi facoltativi, oggi non usati): logo tematico, palette dedicata. Nessun campo commerciale:
 * prezzi, sblocchi e pacchetti Premium arriveranno solo con una nuova autorizzazione e non vanno elencati qui finché non sono pubblicabili.
 */
interface PackConfig { logo?: unknown; palette?: Record<string, string> }
/** incluso: parte stabile dell'app. sperimentale: liberamente disponibile durante il collaudo. Nessuno stato commerciale. */
type PackAvailability = 'incluso' | 'sperimentale';
/** Categoria editoriale del pacchetto (solo informativa). */
type PackCategory = 'base' | 'stagionale';

interface WallpaperEntry {
  id: string;
  name: string;
  pack: WallpaperPack['id'];
  /** Stato di disponibilità (mai commerciale). */
  availability: PackAvailability;
  category?: PackCategory;
  light: WallpaperFile;
  dark: WallpaperFile;
  /** Anteprime dedicate; se mancano si usano le varianti stesse, ridotte a schermo (nessun file nuovo, nessuna ricompressione). */
  preview?: { light?: WallpaperFile; dark?: WallpaperFile };
  config?: PackConfig;
}

const PACKS: WallpaperPack[] = [{ id: 'base', name: 'EX LIBRIS', premium: false }];

const WALLPAPER_BASE = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/ex-libris/v0.0.1';
// P000-C07-R01: W02 arriva da una cartella nuova; i file sono anche in assets/ex-libris per la futura APK (B001).
const WALLPAPER_BASE_R01 = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/ex-libris/v0.0.2';

const WALLPAPERS = [
  {
    id: 'W01', name: 'Champagne Silk', pack: 'base', availability: 'incluso', category: 'base',
    light: { uri: `${WALLPAPER_BASE}/W01_Light.jpg`, width: 852, height: 1846, bytes: 223181, fallback: '#F1E2D6' },
    dark: { uri: `${WALLPAPER_BASE}/W01_Dark.jpg`, width: 852, height: 1846, bytes: 204794, fallback: '#1C1B1D' },
  },
  {
    // Christmas Marzipan: paesaggio diurno (Light) e notturno (Dark). Fondo di riserva = colore medio del cielo
    // in alto, così anche il velo sotto la barra di stato prosegue l'immagine.
    id: 'W02', name: 'Christmas Marzipan', pack: 'base', availability: 'sperimentale', category: 'stagionale',
    light: { uri: `${WALLPAPER_BASE_R01}/W02_Christmas_Marzipan_Light.webp`, width: 941, height: 1672, bytes: 521240, fallback: '#A7B9D8' },
    dark: { uri: `${WALLPAPER_BASE_R01}/W02_Christmas_Marzipan_Dark.webp`, width: 941, height: 1672, bytes: 600032, fallback: '#343A5E' },
  },
] as const satisfies readonly WallpaperEntry[];

type WallpaperId = (typeof WALLPAPERS)[number]['id'];
const DEFAULT_WALLPAPER: WallpaperId = 'W01';

/** ID salvati non validi tornano allo sfondo predefinito W01. (Nota R01: l'ID W02 ora indica Christmas Marzipan.) */
const validWallpaper = (v: unknown): WallpaperId => (WALLPAPERS.some(w => w.id === v) ? (v as WallpaperId) : DEFAULT_WALLPAPER);

const wallpaperFile = (id: WallpaperId, dark: boolean): WallpaperFile => {
  const w: WallpaperEntry = WALLPAPERS.find(x => x.id === id) ?? WALLPAPERS[0];
  return dark ? w.dark : w.light;
};

/** Anteprima di una variante: la dedicata se esiste, altrimenti il file della variante. */
const packPreview = (id: WallpaperId, dark: boolean): WallpaperFile => {
  const w: WallpaperEntry = WALLPAPERS.find(x => x.id === id) ?? WALLPAPERS[0];
  return (dark ? w.preview?.dark : w.preview?.light) ?? (dark ? w.dark : w.light);
};

/** Sorgente per <Image>: prima l'asset locale, altrimenti l'indirizzo HTTPS. */
const wallpaperSource = (f: WallpaperFile) => (f.local !== undefined ? f.local : { uri: f.uri });

/* ---------------- P000-C07-R01: catalogo dei pacchetti, separato dalla preferenza dell'utente ---------------- */

const AVAILABILITY_LABEL: Record<PackAvailability, string> = { incluso: "Incluso nell'applicazione", sperimentale: 'Sperimentale, disponibile durante il collaudo' };
const CATEGORY_LABEL: Record<PackCategory, string> = { base: 'Base', stagionale: 'Stagionale' };

/** Riga descrittiva di un pacchetto (ID, categoria, disponibilità). */
const packDescription = (w: Pick<WallpaperEntry, 'id' | 'availability' | 'category'>): string =>
  [w.id, w.category && w.category !== 'base' ? CATEGORY_LABEL[w.category] : null, AVAILABILITY_LABEL[w.availability]].filter(Boolean).join(' · ');

/** Catalogo ordinato per la sottosezione dei pacchetti: il predefinito per primo, poi per ID.
 *  Accetta un elenco esterno per i test di scalabilità (decine di pacchetti simulati, mai consegnati). */
function packCatalog<T extends Pick<WallpaperEntry, 'id'>>(list: readonly T[], defaultId: string = DEFAULT_WALLPAPER): T[] {
  return [...list].sort((a, b) => (a.id === defaultId ? -1 : b.id === defaultId ? 1 : a.id.localeCompare(b.id, 'it', { numeric: true })));
}

/** Pacchetto attivo dato l'ID salvato: sempre un pacchetto esistente (W01 se l'ID non è valido). */
const activePack = (saved: unknown): WallpaperEntry => WALLPAPERS.find(w => w.id === validWallpaper(saved)) ?? WALLPAPERS[0];

/* ===== src/brand.ts ===== */
// Marchio dell'app. Logo provvisorio EX LIBRIS v0.0.1 (12.12.26), usato così com'è: nessuna modifica alla geometria.

const BRAND_NAME = 'EX LIBRIS';

const LOGO_BASE = 'https://raw.githubusercontent.com/luros-create/libreria-digitale-playground/main/ex-libris/v0.0.1';

const LOGO = {
  uri: `${LOGO_BASE}/EX_LIBRIS_logo.png`,
  /** Asset incluso nel pacchetto dell'app (require), quando disponibile. */
  local: undefined as number | undefined,
  /** File ottimizzato 432×144 (originale 2172×724, stesse proporzioni 3:1, trasparente). */
  width: 432,
  height: 144,
  /** Altezza a schermo nell'header della Home, in dp: leggibile senza rubare spazio verticale. */
  headerHeight: 44,
};

const logoSource = () => (LOGO.local !== undefined ? LOGO.local : { uri: LOGO.uri });

/** P000-C07 — Versione reale dell'app (deve coincidere con "version" di app.json: lo verifica un test). */
const APP_VERSION = '1.0.0';
/** Revisione di sviluppo in corso (intervento del progetto), mostrata in Informazioni. */
const DEV_REVISION = 'P000-C07-R03 v0.0.2';

/* ===== src/materials.ts ===== */
// P000-C02 · Materiale Champagne Crystal (Liquid Glass): unica fonte dei parametri del vetro.
// v0.0.2: tre livelli funzionali (Crystal Clear / Balanced / Dense) sopra un'unica GlassSurface.
// Ogni schermata usa i componenti di glass.tsx: qui stanno solo i numeri, nessuna logica di disegno.

/** Livelli funzionali del materiale. Dense è per ora solo riferimento (navigazione, modali e menu: interventi dedicati). */
type MaterialTier = 'clear' | 'balanced' | 'dense';
/** Componenti del Design System. nav e modal sono solo riferimento: la loro applicazione spetta a C04. */
type MaterialKind = 'panel' | 'card' | 'series' | 'search' | 'nav' | 'modal';

interface TierSpec {
  /** Blur sulla scala 0–100 usata nei laboratori T6/T7 (raggio Dimezis = blur / 4). */
  blur: number;
  /** Opacità della tinta propria del vetro, 0–100 (%). */
  opacity: number;
}
interface MaterialSpec extends TierSpec { tier: MaterialTier; radius: number; elevation: 'rest' | 'float' }

/** Ruolo di ogni componente: livello, raggio e appoggio. Blur e opacità vengono dal livello. */
const COMPONENTS: Record<MaterialKind, { tier: MaterialTier; radius: number; elevation: 'rest' | 'float' }> = {
  card: { tier: 'clear', radius: 12, elevation: 'rest' }, // supporti delle copertine (Aggiunti recentemente); C03: 18 → 12, concentrico al margine di 4 dp
  panel: { tier: 'balanced', radius: 24, elevation: 'rest' }, // pannello statistico
  search: { tier: 'balanced', radius: 18, elevation: 'rest' },
  series: { tier: 'balanced', radius: 20, elevation: 'rest' },
  nav: { tier: 'dense', radius: 28, elevation: 'float' },
  modal: { tier: 'dense', radius: 28, elevation: 'float' },
};

/**
 * P000-C03 · Supporto Crystal Clear delle copertine (card dei volumi della Home).
 * Area di riferimento uniforme coverWidth × coverWidth·slotRatio (96 × 144): la copertina vi sta intera e centrata,
 * senza deformazioni né ritagli (v0.0.2: centrata, non più appoggiata in basso).
 */
const COVER_SUPPORT = {
  /** Margine interno tra cornice in cristallo e copertina (prima 8). */
  inset: 4,
  coverWidth: 96,
  slotRatio: 1.5,
  coverRadius: 5,
  /** Rientro del testo rispetto al margine della copertina, per non toccare la cornice. */
  textInset: 4,
  /** Spazio tra area copertina e titolo (v0.0.1: 8). */
  gap: 6,
  /** Righe massime del titolo: la seconda compare solo se serve. */
  titleLines: 2,
  // Interlinee del titolo e dei metadati: dai token tipografici (src/typography.ts, P000-C05).
} as const;

/** Testo sopra il vetro e sopra lo sfondo: colori dedicati e protezione cromatica localizzata (alone morbido). */
interface MaterialText {
  ink: string; soft: string; accent: string;
  /** Alone dietro il testo: invisibile sul vetro uniforme, separa il testo solo dove passa sopra un riflesso. */
  halo: string; haloRadius: number;
  /** Velo ellittico sfumato dietro i blocchi di testo (scrimAlpha 0 = non serve): colore "r,g,b", opacità al centro, sconfinamento in dp. */
  scrim: string; scrimAlpha: number; scrimBleed: number;
  /** C04: voce attiva della barra flottante (icona ed etichetta), che scorre sopra copertine sfocate di qualsiasi colore. */
  navActive: string;
}

interface MaterialTheme {
  /** Colori in "r,g,b" per comporre le trasparenze. */
  tint: string; edge: string; glow: string; shadow: string;
  /** Riflessi (gradiente diagonale e filo speculare) e bordo ottico/spessore, 0–1. */
  reflex: number; edgeStrength: number;
  bodyReflexTop: number; bodyReflexBottom: number; specular: number;
  innerLight: number; innerGlow: number; innerDark: number; border: number;
  shadowFar: number; shadowNear: number;
  tiers: Record<MaterialTier, TierSpec>;
  /** Override per singolo componente, senza toccare il livello globale (es. nav in C04). */
  overrides: Partial<Record<MaterialKind, Partial<TierSpec>>>;
  text: MaterialText;
}

const MATERIAL_LIGHT: MaterialTheme = {
  tint: '255,255,255', edge: '255,255,255', glow: '255,255,255', shadow: '32,33,36',
  reflex: 0.5, edgeStrength: 0.6,
  bodyReflexTop: 0.22, bodyReflexBottom: 0.10, specular: 0.95,
  innerLight: 0.70, innerGlow: 0.16, innerDark: 0.07, border: 0.55,
  shadowFar: 0.10, shadowNear: 0.06,
  tiers: {
    clear: { blur: 20, opacity: 10 },
    balanced: { blur: 30, opacity: 20 },
    dense: { blur: 50, opacity: 35 },
  },
  // C04: barra flottante più densa solo in Light (35 → 45, come Dense Dark); il livello globale Dense resta 50/35.
  overrides: { nav: { opacity: 45 } },
  text: { ink: '#202124', soft: '#4A4A4A', accent: '#6E5130', halo: 'rgba(255,255,255,0.85)', haloRadius: 10, scrim: '255,255,255', scrimAlpha: 0, scrimBleed: 0, navActive: '#4A3620' },
};

const MATERIAL_DARK: MaterialTheme = {
  tint: '17,21,23', edge: '255,255,255', glow: '212,174,118', shadow: '0,0,0',
  reflex: 0.5, edgeStrength: 0.6,
  bodyReflexTop: 0.06, bodyReflexBottom: 0.03, specular: 0.55,
  innerLight: 0.22, innerGlow: 0.04, innerDark: 0.40, border: 0.16,
  shadowFar: 0.38, shadowNear: 0.30,
  tiers: {
    clear: { blur: 20, opacity: 10 },
    balanced: { blur: 30, opacity: 20 },
    dense: { blur: 50, opacity: 45 },
  },
  overrides: {},
  text: { ink: '#F4F4F2', soft: '#DAD6CF', accent: '#E2C28F', halo: 'rgba(8,10,12,0.9)', haloRadius: 10, scrim: '17,21,23', scrimAlpha: 0.6, scrimBleed: 12, navActive: '#E2C28F' },
};

/** Specifica completa di un componente nel tema dato. */
function materialSpec(m: MaterialTheme, kind: MaterialKind): MaterialSpec {
  const c = COMPONENTS[kind];
  return { ...m.tiers[c.tier], ...m.overrides[kind], ...c };
}

/**
 * Preferenza grafica globale (predisposta, senza interfaccia: il nuovo Profilo è C07).
 * auto = vetro dove il blur reale è disponibile, opaco altrove; opaco = sempre superfici piene.
 */
type MaterialMode = 'auto' | 'opaco';
const validMaterialMode = (v: unknown): MaterialMode => (v === 'opaco' ? 'opaco' : 'auto');

/** Blur reale disponibile? Android 12+ (blurMethod dimezisBlurViewSdk31Plus), iOS e web sì. */
function realBlurAvailable(os: string, version: string | number): boolean {
  return os !== 'android' || Number(version) >= 31;
}

/**
 * Proprietà di expo-blur. Su Android la "tinta disaccoppiata" (validata in T7) passa intensità 1 e fattore di
 * riduzione 4/blur: stesso raggio, tinta nativa sotto l'1%, così l'opacità la decide solo il nostro token.
 */
function blurProps(blur: number, os: string): { intensity: number; blurReductionFactor: number } {
  return os === 'android' && blur > 0 ? { intensity: 1, blurReductionFactor: 4 / blur } : { intensity: blur, blurReductionFactor: 4 };
}

/** Opacità complessiva percepita (tinta nativa Android + tinta propria), per il report. */
function effectiveOpacity(spec: TierSpec, dark: boolean, os: string): number {
  const native = os === 'android' ? (blurProps(spec.blur, os).intensity / 100) * (dark ? 0.69 : 0.78) : 0;
  return Math.round((1 - (1 - native) * (1 - spec.opacity / 100)) * 100);
}

/* ===== src/typography.ts ===== */
/**
 * P000-C05 — Typography System EX LIBRIS. Unica fonte dei token tipografici.
 * Famiglie: Inter (400, 600) e Inter Tight (600, 800); nessun'altra.
 * I file dei font sono in fonts.ts; qui solo dati e regole, così i test non caricano file binari.
 *
 * Regole:
 * - interlinea sempre esplicita: l'altezza delle righe non cambia quando il font personalizzato
 *   sostituisce quello di sistema (nessun salto verticale durante il caricamento);
 * - con il font caricato si usa la famiglia del peso esatto con fontWeight 'normal' (ogni peso è un file a sé:
 *   un grassetto ereditato su una famiglia personalizzata potrebbe essere sintetizzato da Android);
 * - senza font (caricamento, errore) si usa il font di sistema con il peso equivalente;
 * - maxScale limita l'ingrandimento di sistema solo dove lo spazio è fisso (barra, card).
 */

type FontFace = 'Inter_400Regular' | 'Inter_600SemiBold' | 'InterTight_600SemiBold' | 'InterTight_800ExtraBold';
const FONT_FACES: FontFace[] = ['Inter_400Regular', 'Inter_600SemiBold', 'InterTight_600SemiBold', 'InterTight_800ExtraBold'];

/** Stato dei font: 'loading' e 'fallback' usano il font di sistema. */
type FontStatus = 'loading' | 'custom' | 'fallback';

type TypeRole =
  | 'pageTitle' | 'section' | 'stat' | 'money' | 'seriesTitle' | 'volumeTitle'
  | 'search' | 'body' | 'meta' | 'metaCompact' | 'link' | 'nav';

interface TypeToken {
  face: FontFace;
  /** Peso equivalente per il font di sistema. */
  weight: '400' | '600' | '800';
  size: number;
  lineHeight: number;
  letterSpacing?: number;
  /** Massimo ingrandimento rispetto alle dimensioni del testo impostate nel sistema operativo. */
  maxScale: number;
}

const TYPE: Record<TypeRole, TypeToken> = {
  pageTitle:   { face: 'InterTight_800ExtraBold', weight: '800', size: 32, lineHeight: 38, letterSpacing: -0.6, maxScale: 1.3 },
  section:     { face: 'InterTight_600SemiBold',  weight: '600', size: 19, lineHeight: 24, letterSpacing: -0.2, maxScale: 1.4 },
  stat:        { face: 'Inter_600SemiBold',       weight: '600', size: 26, lineHeight: 32, letterSpacing: -0.4, maxScale: 1.3 },
  money:       { face: 'Inter_600SemiBold',       weight: '600', size: 20, lineHeight: 26, letterSpacing: -0.2, maxScale: 1.3 },
  seriesTitle: { face: 'Inter_600SemiBold',       weight: '600', size: 16, lineHeight: 21, maxScale: 1.4 },
  volumeTitle: { face: 'Inter_600SemiBold',       weight: '600', size: 15, lineHeight: 19, maxScale: 1.3 },
  search:      { face: 'Inter_400Regular',        weight: '400', size: 15, lineHeight: 20, maxScale: 1.4 },
  body:        { face: 'Inter_400Regular',        weight: '400', size: 14, lineHeight: 20, maxScale: 1.6 },
  meta:        { face: 'Inter_400Regular',        weight: '400', size: 13, lineHeight: 17, maxScale: 1.4 },
  /** Variazione motivata: metadati delle card volume (larghezza utile 88 dp). A 13 dp «Fumetti italiani» occupa 88 dp
   *  e verrebbe tagliato; 12/16 conserva la compattezza approvata in C03. */
  metaCompact: { face: 'Inter_400Regular',        weight: '400', size: 12, lineHeight: 16, maxScale: 1.3 },
  link:        { face: 'Inter_600SemiBold',       weight: '600', size: 13, lineHeight: 17, maxScale: 1.4 },
  nav:         { face: 'Inter_600SemiBold',       weight: '600', size: 11, lineHeight: 14, maxScale: 1.2 },
};

/** Stile pronto per un ruolo. Il colore resta al materiale (useGlassText), la tipografia sta qui. */
function typeStyle(tok: TypeToken, status: FontStatus, previewScale = 1): TextStyle {
  // previewScale: solo per l'anteprima web (?scala=1.3), riproduce l'ingrandimento di sistema che Android applica da sé.
  const k = Math.min(Math.max(previewScale, 1), tok.maxScale);
  const base: TextStyle = { fontSize: Math.round(tok.size * k * 10) / 10, lineHeight: Math.round(tok.lineHeight * k), letterSpacing: tok.letterSpacing ?? 0 };
  return status === 'custom' ? { ...base, fontFamily: tok.face, fontWeight: 'normal' } : { ...base, fontWeight: tok.weight };
}

type TypeStyles = Record<TypeRole, TextStyle>;
function typeStyles(status: FontStatus, previewScale = 1): TypeStyles {
  const out = {} as TypeStyles;
  (Object.keys(TYPE) as TypeRole[]).forEach(r => { out[r] = typeStyle(TYPE[r], status, previewScale); });
  return out;
}

/* ===== src/fonts.ts ===== */
/**
 * P000-C05 — Caricamento dei font (expo-font + @expo-google-fonts). Solo i quattro pesi usati:
 * si importa ogni peso dal suo sottopercorso, così gli altri file .ttf del pacchetto non entrano nell'app.
 * Non blocca l'avvio: finché i font non sono pronti, o se il caricamento fallisce, si usa il font di sistema.
 */







interface FontState { status: FontStatus; error?: string; ms?: number }

function useAppFonts(): FontState {
  const [t0] = useState(() => Date.now());
  const [loaded, error] = useFonts({ Inter_400Regular, Inter_600SemiBold, InterTight_600SemiBold, InterTight_800ExtraBold });
  const [ms, setMs] = useState<number | undefined>();
  useEffect(() => { if ((loaded || error) && ms == null) setMs(Date.now() - t0); }, [loaded, error, ms, t0]);
  if (error) return { status: 'fallback', error: error.message, ms };
  return { status: loaded ? 'custom' : 'loading', ms };
}

/** Testo per il collaudo: dice se il font personalizzato è attivo o se si usa quello di sistema. */
function fontStatusLabel(f: FontState): string {
  if (f.status === 'custom') return `Inter e Inter Tight attivi${f.ms != null ? ` (caricati in ${f.ms} ms)` : ''}`;
  if (f.status === 'fallback') return `font di sistema, Inter non caricato${f.error ? ` (${f.error})` : ''}`;
  return 'font di sistema, Inter in caricamento…';
}

/* ===== src/layout.ts ===== */
/**
 * P000-C06 — Scala di spaziatura EX LIBRIS e impaginazione della Home. Unica fonte delle distanze.
 * La scala è un riferimento: i valori si assegnano per funzione (HOME_LAYOUT), non a tappeto.
 */
const SPACE = { xs: 4, s: 8, m: 12, l: 16, xl: 20, xxl: 24 } as const;
type SpaceKey = keyof typeof SPACE;

/** Area di tocco minima (dp): si ottiene con margini negativi, senza aumentare l'ingombro delle intestazioni. */
const TOUCH_MIN = 48;

/** Geometria della barra flottante approvata in C04 (non modificare qui senza nuova approvazione). */
const NAV_GEOMETRY = { height: 66, radius: 28, side: 12, aboveSafeArea: 10 } as const;

const HOME_LAYOUT = {
  /** Margine laterale dei contenuti. */
  screen: SPACE.l,
  /** Logo: sopra (sotto la barra di stato) e sotto, prima della ricerca. Logo 44 dp → ricerca a 64 dp dal bordo sicuro. */
  logoTop: SPACE.s,
  logoBottom: SPACE.m,
  /** Fine di un blocco (ricerca, pannello, riga dei recenti) → titolo della sezione successiva. */
  sectionGap: SPACE.xxl,
  /** Titolo di sezione → suo contenitore. */
  titleGap: SPACE.m,
  /** Riquadro interno del pannello statistico. */
  panelPadding: SPACE.l,
  /** Righe del pannello aperto: separatore e distanza tra gli importi. */
  panelRowGap: SPACE.m,
  /** Card della riga dei recenti e card delle serie: distanza tra card. */
  cardGap: SPACE.m,
  /** Spazio riservato alle ombre della riga orizzontale (sopra, sotto): compensato con margini negativi, non occupa layout. */
  rowShadowTop: SPACE.m,
  rowShadowBottom: SPACE.xxl + SPACE.xs,
  /** Ultimo contenuto → bordo superiore della barra flottante. */
  scrollEnd: SPACE.l,
  /** Velo sfumato sotto la barra di stato: estensione oltre l'inset. */
  topScrim: SPACE.l,
} as const;

/** Ingombro della barra flottante dal bordo inferiore dello schermo (usato finché non arriva la misura reale). */
const navFootprint = (bottomInset: number) => NAV_GEOMETRY.height + NAV_GEOMETRY.aboveSafeArea + bottomInset;

/** Durata dell'apertura del pannello statistico (C06-001: 180–220 ms); 0 con movimento ridotto. */
const PANEL_ANIMATION_MS = 200;

/** P000-C07 — Profilo e sottosezioni: stessa scala, assegnata per funzione. */
const PROFILE_LAYOUT = {
  screen: SPACE.l,
  /** Header: distanza dal bordo sicuro e dal primo blocco. */
  headerTop: SPACE.s,
  headerBottom: SPACE.m,
  /** Gruppi: come le sezioni della Home. */
  groupGap: SPACE.xxl,
  titleGap: SPACE.m,
  /** Righe dei pannelli: rientri e altezza minima (≥ 48 dp di area di tocco). */
  rowPadH: SPACE.l,
  rowPadV: SPACE.m,
  rowMin: 56,
  iconBox: 24,
  iconGap: SPACE.m,
  /** Testo libero dentro un pannello. */
  panelPadding: SPACE.l,
  scrollEnd: SPACE.l,
} as const;

/** P000-C07-R03: Libreria in Champagne Crystal. Stessi valori di Home e Profilo, assegnati per funzione. */
const LIBRARY_LAYOUT = {
  screen: SPACE.l,
  /** Header come il Profilo: distanza dal bordo sicuro e dal campo di ricerca. */
  headerTop: SPACE.s,
  headerBottom: SPACE.m,
  /** Ricerca → pannello dei filtri → conteggio → contenuti. */
  blockGap: SPACE.m,
  /** Rientro del collegamento «Filtri» nel pannello (allineato ai selettori). */
  panelPad: SPACE.m,
  /** Griglia: distanza tra le card (orizzontale e verticale), come prima. */
  gridGap: SPACE.m,
  /** Elenco e serie: distanza tra le righe in vetro, come le serie della Home. */
  rowGap: SPACE.m,
  /** Spazio finale oltre l'ingombro della barra flottante (come Home e Profilo). */
  scrollEnd: SPACE.l,
} as const;

/* ===== src/preferences.tsx ===== */
/**
 * P000-C07 — Preferenze centralizzate. Usa l'archivio delle impostazioni già esistente (storage.ts: loadSettings/saveSettings):
 * nessun secondo sistema di memorizzazione. Ogni schermata legge e scrive da qui, senza duplicare la logica.
 *
 * Retrocompatibilità: i campi già salvati prima di C07 restano invariati (stessi nomi: theme, wallpaperId,
 * materialMode, shareDisabled, geminiKey, supabaseUrl, supabaseKey). I due campi nuovi (economicPrivacy,
 * economicPanelOpen) prendono un valore predefinito sicuro solo se mancano. Nessun reset, nessuna cancellazione.
 */




type ThemePref = 'scuro' | 'chiaro' | 'auto';
/** A: importi nascosti a ogni apertura (comportamento C06). B: si ricorda l'ultima scelta volontaria. */
type EconomicPrivacy = 'nascosti' | 'ricorda';

interface Preferences {
  theme: ThemePref;
  wallpaperId: WallpaperId;
  materialMode: MaterialMode;
  economicPrivacy: EconomicPrivacy;
  /** Ultima apertura/chiusura volontaria del pannello economico; usata solo con economicPrivacy 'ricorda'. */
  economicPanelOpen: boolean;
  /** Condivisione dei dati bibliografici con l'archivio comune (salvata come shareDisabled, campo storico). */
  shareEnabled: boolean;
}

const validTheme = (v: unknown): ThemePref => (v === 'chiaro' || v === 'auto' || v === 'scuro' ? v : 'scuro');
const validEconomicPrivacy = (v: unknown): EconomicPrivacy => (v === 'ricorda' ? 'ricorda' : 'nascosti');

/** Da impostazioni salvate (anche vecchie o incomplete) a preferenze complete; valori non validi → predefiniti sicuri. */
function normalizePreferences(s: Settings): Preferences {
  return {
    theme: validTheme(s.theme),
    wallpaperId: validWallpaper(s.wallpaperId),
    materialMode: validMaterialMode(s.materialMode),
    economicPrivacy: validEconomicPrivacy(s.economicPrivacy),
    economicPanelOpen: s.economicPanelOpen === true,
    shareEnabled: s.shareDisabled !== true,
  };
}

/** Da preferenze a campi salvati: solo i campi toccati, con i nomi storici. */
function preferencesToSettings(p: Partial<Preferences>): Partial<Settings> {
  const out: Partial<Settings> = {};
  if (p.theme !== undefined) out.theme = p.theme;
  if (p.wallpaperId !== undefined) out.wallpaperId = p.wallpaperId;
  if (p.materialMode !== undefined) out.materialMode = p.materialMode;
  if (p.economicPrivacy !== undefined) out.economicPrivacy = p.economicPrivacy;
  if (p.economicPanelOpen !== undefined) out.economicPanelOpen = p.economicPanelOpen;
  if (p.shareEnabled !== undefined) out.shareDisabled = !p.shareEnabled;
  return out;
}

interface PreferencesCtxValue {
  prefs: Preferences;
  /** Impostazioni grezze: servono solo alla Diagnostica (configurazioni tecniche). */
  settings: Settings;
  ready: boolean;
  /** Applica subito e salva; restituisce false (e annulla la modifica) se il salvataggio non riesce. */
  setPrefs: (patch: Partial<Preferences>) => Promise<boolean>;
  /** Salva campi tecnici (Diagnostica) con lo stesso meccanismo. */
  setSettings: (patch: Partial<Settings>) => Promise<boolean>;
}

const PREF_DEFAULTS = normalizePreferences({});
const PrefsCtx = createContext<PreferencesCtxValue>({
  prefs: PREF_DEFAULTS, settings: {}, ready: false, setPrefs: async () => false, setSettings: async () => false,
});
const usePreferences = () => useContext(PrefsCtx);

function PreferencesProvider({ children }: { children: React.ReactNode }) {
  const [settings, setLocal] = useState<Settings>({});
  const [ready, setReady] = useState(false);
  const latest = useRef<Settings>({});
  useEffect(() => {
    loadSettings().then(s => { latest.current = s; setLocal(s); setReady(true); });
  }, []);
  const setSettings = useCallback(async (patch: Partial<Settings>) => {
    const before = latest.current;
    const next = { ...before, ...patch };
    latest.current = next;
    setLocal(next);
    try {
      // Si rilegge l'archivio prima di scrivere: i campi salvati altrove (o da versioni precedenti) non si perdono.
      const stored = await loadSettings();
      await saveSettings({ ...stored, ...patch });
      return true;
    } catch {
      latest.current = before;
      setLocal(before);
      return false;
    }
  }, []);
  const setPrefs = useCallback((patch: Partial<Preferences>) => setSettings(preferencesToSettings(patch)), [setSettings]);
  const value = useMemo(() => ({ prefs: normalizePreferences(settings), settings, ready, setPrefs, setSettings }), [settings, ready, setPrefs, setSettings]);
  return <PrefsCtx.Provider value={value}>{children}</PrefsCtx.Provider>;
}

/* ===== src/glass.tsx ===== */
// P000 Champagne Crystal (Liquid Editorial): token, materiali in vetro e sfondi curati dall'app.
// P000-C02: vetro reale con expo-blur (blur Dimezis su Android 12+) e livelli ottici del laboratorio T7;
// i parametri stanno in src/materials.ts. Con trasparenze ridotte, Android < 12 o preferenza "opaco"
// le superfici diventano piene e coerenti (fallback opaco). La barra di navigazione resta quella di C01 (C04).







/* ---------------- Token ---------------- */

interface LETokens {
  dark: boolean;
  bg: string; surface: string; border: string; accent: string; ink: string; soft: string;
  /** Varianti per testo piccolo: stesso colore di marca, ma con contrasto ≥ 4,5:1 sulle superfici (LE-011). */
  accentText: string; softText: string;
  glassTint: string; navTint: string; glassBorder: string; glassHighlight: string; shadow: string; veil: string;
}
const LE_LIGHT: LETokens = {
  dark: false, bg: '#F5F3EF', surface: '#FFFFFF', border: '#DED7CC', accent: '#947044', ink: '#202124', soft: '#727272',
  accentText: '#7A5B34', softText: '#5E5E5E',
  glassTint: 'rgba(255,255,255,0.70)', navTint: 'rgba(255,255,255,0.96)', glassBorder: 'rgba(255,255,255,0.80)', glassHighlight: 'rgba(255,255,255,0.95)',
  shadow: 'rgba(32,33,36,0.13)', veil: 'rgba(245,243,239,0.18)',
};
const LE_DARK: LETokens = {
  dark: true, bg: '#111517', surface: '#1C1E22', border: '#34363B', accent: '#D4AE76', ink: '#F4F4F2', soft: '#A5A5A5',
  accentText: '#D4AE76', softText: '#A5A5A5',
  glassTint: 'rgba(28,30,34,0.72)', navTint: 'rgba(28,30,34,0.96)', glassBorder: 'rgba(255,255,255,0.20)', glassHighlight: 'rgba(212,174,118,0.30)',
  shadow: 'rgba(0,0,0,0.26)', veil: 'rgba(17,21,23,0.12)',
};
const LE_RADIUS = { panel: 24, card: 18, series: 20, search: 18, nav: 28, floating: 24, modal: 28 } as const;

/* ---------------- Sfondi: vedi il manifesto src/wallpapers.ts ---------------- */

/* ---------------- Contesto ---------------- */

type BlurTarget = RefObject<ComponentRef<typeof View> | null>;
/**
 * Due sorgenti di blur (P000-C04):
 * - blurTarget: solo lo sfondo della Home (card, pannelli, ricerca: livelli Clear/Balanced);
 * - stageTarget: sfondo + contenuti che scorrono (navigazione flottante e, in futuro, modali: livello Dense).
 * Chi usa stageTarget deve stare FUORI dalla BlurStage, altrimenti sfocherebbe sé stesso (riferimento ricorsivo).
 */
/** P000-C07: perché il materiale è opaco (per spiegarlo in Aspetto e in Diagnostica). */
type OpaqueReason = 'preferenza' | 'sistema' | 'dispositivo' | null;
interface GlassCtxValue { t: LETokens; m: MaterialTheme; wallpaper: WallpaperId; opaque: boolean; opaqueReason: OpaqueReason; blurTarget: BlurTarget; stageTarget: BlurTarget; fonts: FontStatus; type: TypeStyles }
const GlassCtx = createContext<GlassCtxValue>({ t: LE_DARK, m: MATERIAL_DARK, wallpaper: DEFAULT_WALLPAPER, opaque: true, opaqueReason: 'dispositivo', blurTarget: { current: null }, stageTarget: { current: null }, fonts: 'fallback', type: typeStyles('fallback') });
const useGlass = () => useContext(GlassCtx);
/** P000-C05: stili tipografici per ruolo (src/typography.ts), già adattati allo stato dei font. */
const useType = () => useContext(GlassCtx).type;

/**
 * Stili del testo della Home (P000-C02 v0.0.2). Sul vetro: colori dedicati del materiale e alone morbido
 * (protezione cromatica localizzata), tolto con le superfici opache. Sullo sfondo (titoli di sezione e
 * collegamenti): alone sempre presente, perché lo sfondo resta visibile anche in modalità opaca.
 */
function useGlassText() {
  const { m, opaque } = useGlass();
  const halo = (on: boolean): TextStyle => (on ? { textShadowColor: m.text.halo, textShadowRadius: m.text.haloRadius, textShadowOffset: { width: 0, height: 0 } } : {});
  return {
    ink: { color: m.text.ink, ...halo(!opaque) } as TextStyle,
    soft: { color: m.text.soft, ...halo(!opaque) } as TextStyle,
    accent: { color: m.text.accent, ...halo(!opaque) } as TextStyle,
    wallInk: { color: m.text.ink, ...halo(true) } as TextStyle,
    wallAccent: { color: m.text.accent, ...halo(true) } as TextStyle,
    navActive: { color: m.text.navActive, ...halo(!opaque) } as TextStyle,
  };
}

/** Solo anteprima web: "?scala=1.3" simula le dimensioni del testo di sistema (su Android le applica il sistema). */
function previewFontScale(): number {
  if (Platform.OS !== 'web') return 1;
  try { const m = typeof location !== 'undefined' ? /[?&]scala=([\d.]+)/.exec(location.search) : null; return m ? Number(m[1]) || 1 : 1; } catch { return 1; }
}

/** Trasparenze ridotte dal sistema (iOS) oppure "?opaco=1" nell'anteprima web: superfici opache. */
function useReduceTransparency(): boolean {
  const forced = (() => { try { return typeof location !== 'undefined' && /[?&]opaco=1/.test(location.search); } catch { return false; } })();
  const [on, setOn] = useState(forced);
  useEffect(() => {
    if (forced || Platform.OS !== 'ios') return;
    AccessibilityInfo.isReduceTransparencyEnabled().then(setOn).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setOn);
    return () => sub.remove();
  }, [forced]);
  return on;
}

function GlassProvider({ dark, wallpaper, mode = 'auto', fonts = 'fallback', children }: { dark: boolean; wallpaper: WallpaperId; mode?: MaterialMode; fonts?: FontStatus; children: React.ReactNode }) {
  const type = useMemo(() => typeStyles(fonts, previewFontScale()), [fonts]);
  const reduce = useReduceTransparency();
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const stageTarget = useRef<ComponentRef<typeof View>>(null);
  // Ordine: il dispositivo non supporta il blur → la preferenza di sistema → la scelta in Aspetto. Crystal non forza mai il blur.
  const opaqueReason: OpaqueReason = !realBlurAvailable(Platform.OS, Platform.Version) ? 'dispositivo' : reduce ? 'sistema' : mode === 'opaco' ? 'preferenza' : null;
  const opaque = opaqueReason !== null;
  return <GlassCtx.Provider value={{ t: dark ? LE_DARK : LE_LIGHT, m: dark ? MATERIAL_DARK : MATERIAL_LIGHT, wallpaper, opaque, opaqueReason, blurTarget, stageTarget, fonts, type }}>{children}</GlassCtx.Provider>;
}

/* ---------------- Materiali ---------------- */

type Variant = MaterialKind;
type SurfaceProps = { variant?: Variant; style?: StyleProp<ViewStyle>; children?: React.ReactNode };

/**
 * Superficie Champagne Crystal. Livelli dal basso: ombra esterna a due livelli, blur reale dello sfondo,
 * tinta propria (token opacità), riflesso diagonale, filo speculare superiore, spessore ottico (ombre interne),
 * bordo ottico 1 dp. Copertine e testi stanno sopra, opachi.
 */
function GlassSurface({ variant = 'card', style, children }: SurfaceProps) {
  return <CrystalSurface kind={variant} style={style}>{children}</CrystalSurface>;
}

function CrystalSurface({ kind, style, children }: { kind: MaterialKind; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const { t, m, opaque, blurTarget, stageTarget } = useGlass();
  const spec = materialSpec(m, kind);
  // Livello Dense (nav, modali): sfoca anche i contenuti che scorrono sotto; gli altri solo lo sfondo.
  const target = spec.tier === 'dense' ? stageTarget : blurTarget;
  const r = spec.radius, rf = m.reflex, e = m.edgeStrength;
  const float = spec.elevation === 'float';
  const full = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, borderRadius: r };
  const shadow = `0px ${float ? 10 : 6}px ${float ? 28 : 20}px rgba(${m.shadow},${m.shadowFar}), 0px 1px 3px rgba(${m.shadow},${m.shadowNear})`;
  if (opaque) {
    return (
      <View style={[{ borderRadius: r, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, boxShadow: shadow }, style]}>{children}</View>
    );
  }
  return (
    <View style={[{ borderRadius: r, boxShadow: shadow }, style]}>
      <View pointerEvents="none" style={[full, { overflow: 'hidden' }]}>
        {spec.blur > 0 && <CrystalBlur blur={spec.blur} dark={t.dark} target={target} style={full} />}
        <View style={[full, { backgroundColor: `rgba(${m.tint},${spec.opacity / 100})` }]} />
        <View style={[full, { backgroundImage: `linear-gradient(135deg, rgba(${m.glow},${m.bodyReflexTop * rf}) 0%, rgba(${m.glow},0) 42%, rgba(${m.glow},0) 70%, rgba(${m.glow},${m.bodyReflexBottom * rf}) 100%)` }]} />
        <View style={{ position: 'absolute', top: 0, left: r * 0.6, right: r * 0.6, height: 1,
          backgroundImage: `linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,${m.specular * rf}) 50%, rgba(255,255,255,0) 100%)` }} />
        <View style={[full, { boxShadow: `inset 0px 1px 0px rgba(${m.edge},${m.innerLight * e}), inset 0px 0px 14px rgba(${m.glow},${m.innerGlow * e}), inset 0px -1px 0px rgba(0,0,0,${m.innerDark * e})` }]} />
      </View>
      <View pointerEvents="none" style={[full, { borderWidth: 1, borderColor: `rgba(${m.edge},${m.border * e + 0.04})` }]} />
      {children}
    </View>
  );
}

/** Blur reale. Web (solo anteprima): backdrop-filter senza la tinta di expo-blur, per somigliare alla tinta disaccoppiata Android. */
function CrystalBlur({ blur, dark, target, style }: { blur: number; dark: boolean; target: BlurTarget; style: ViewStyle }) {
  if (Platform.OS === 'web') {
    const f = `blur(${blur * 0.2}px)`;
    return <View style={[style, { backdropFilter: f, WebkitBackdropFilter: f } as ViewStyle]} />;
  }
  return <BlurView blurTarget={target} {...blurProps(blur, Platform.OS)} tint={dark ? 'dark' : 'light'} blurMethod="dimezisBlurViewSdk31Plus" style={style} />;
}

/**
 * Area sfocabile della Home (P000-C04): sfondo + contenuti che scorrono. Su Android è una BlurTargetView letta
 * dalla navigazione flottante (sibling, fuori dall'area); altrove o fuori dalla Home è una View normale.
 * Al suo interno lo sfondo resta a sua volta la sorgente (BlurTargetView) del vetro di card e pannelli.
 */
function BlurStage({ active, style, children }: { active: boolean; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const { stageTarget, opaque } = useGlass();
  if (!active || opaque || Platform.OS === 'web') return <View style={style}>{children}</View>;
  return <BlurTargetView ref={stageTarget} style={style}>{children}</BlurTargetView>;
}
const GlassPanel = (p: { style?: StyleProp<ViewStyle>; children?: React.ReactNode }) => <GlassSurface variant="panel" {...p} />;
const GlassCard = (p: { style?: StyleProp<ViewStyle>; children?: React.ReactNode }) => <GlassSurface variant="card" {...p} />;
const GlassSeries = (p: { style?: StyleProp<ViewStyle>; children?: React.ReactNode }) => <GlassSurface variant="series" {...p} />;

/** Campo di ricerca in vetro con lo scanner esistente integrato (area di tocco ≥ 48 dp). */
function GlassSearch({ value, onChange, onSubmit, onScan, scanIcon, placeholder }: {
  value: string; onChange: (v: string) => void; onSubmit?: () => void; onScan?: () => void; scanIcon?: React.ReactNode; placeholder: string;
}) {
  const { m, type } = useGlass();
  return (
    <GlassSurface variant="search" style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 16 }}>
      <TextInput value={value} onChangeText={onChange} onSubmitEditing={onSubmit} returnKeyType="search" placeholder={placeholder}
        placeholderTextColor={m.text.soft} clearButtonMode="while-editing" maxFontSizeMultiplier={TYPE.search.maxScale} style={{ flex: 1, color: m.text.ink, ...type.search, lineHeight: undefined, paddingHorizontal: 16, minHeight: 52, position: 'relative' }} />
      {/* R03: senza onScan (Libreria) il campo è solo ricerca, come prima; stesso materiale e stessa altezza. */}
      {onScan ? (
        <Pressable onPress={onScan} style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Scansiona il codice di un volume">
          {scanIcon}
        </Pressable>
      ) : null}
    </GlassSurface>
  );
}

/**
 * Protezione cromatica localizzata: velo sfumato della tinta del vetro dietro un blocco di testo.
 * Sul vetro uniforme quasi non si vede; separa il testo solo dove la superficie passa sopra un riflesso chiaro.
 * wall = testo direttamente sullo sfondo (resta anche con le superfici opache).
 */
function TextGuard({ wall = false, maxTop, style, children }: { wall?: boolean; maxTop?: number; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const { m, opaque } = useGlass();
  const on = m.text.scrimAlpha > 0 && (wall || !opaque);
  // maxTop: il velo non sale oltre questo spazio (es. per non coprire la copertina sopra il titolo).
  const e = m.text.scrimBleed, c = m.text.scrim, al = m.text.scrimAlpha;
  return (
    <View style={style}>
      {on ? (
        // Ellisse sfumata (gradiente radiale): nessun bordo netto; sconfina di poco oltre il testo, dentro il margine della superficie.
        <View pointerEvents="none" style={{ position: 'absolute', top: -Math.min(e, maxTop ?? e), bottom: -e, left: -e, right: -e,
          backgroundImage: `radial-gradient(farthest-side, rgba(${c},${al}) 0%, rgba(${c},${al}) 68%, rgba(${c},0) 100%)` }} />
      ) : null}
      {children}
    </View>
  );
}

/** HOME-C02: collegamento testuale semplice ("Vedi tutti/tutte"), senza capsula; area di tocco ≥ 48 dp. */
function SectionLink({ label, onPress }: { label: string; onPress: () => void }) {
  const tx = useGlassText();
  const type = useType();
  return (
    <Pressable onPress={onPress} hitSlop={{ top: 4, bottom: 4, left: 12, right: 8 }} accessibilityRole="link"
      // C06: l'area di tocco resta 48 dp, ma i margini negativi non fanno crescere l'intestazione (riga alta quanto il titolo).
      style={({ pressed }) => ({ minHeight: TOUCH_MIN, minWidth: TOUCH_MIN, marginVertical: -(TOUCH_MIN - TYPE.section.lineHeight) / 2, justifyContent: 'center', alignItems: 'flex-end', paddingLeft: 8, opacity: pressed ? 0.6 : 1 })}>
      <TextGuard wall><Text maxFontSizeMultiplier={TYPE.link.maxScale} style={[{ ...type.link, position: 'relative' }, tx.wallAccent]}>{label}</Text></TextGuard>
    </Pressable>
  );
}

/**
 * P000-C07-R03: selettori della Libreria (viste, tipologie, lettura, condizioni). Nessuna superficie propria:
 * stanno dentro un pannello Crystal già esistente (una sola sfocatura per tutto il blocco dei filtri).
 * Scelta = riempimento accento del materiale; area di tocco 48 dp (40 visibili + hitSlop).
 */
function GlassChips<T extends string>({ value, options, onChange, allowClear, label }: {
  value: T | undefined; options: { k: T; label: string }[]; onChange: (k: T | undefined) => void; allowClear?: boolean; label: string;
}) {
  const { t, m } = useGlass();
  const tx = useGlassText();
  const type = useType();
  const onAccent = t.dark ? '#1C1B1D' : '#FFFFFF';
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} accessibilityRole="radiogroup" accessibilityLabel={label}
      contentContainerStyle={{ gap: 8, paddingHorizontal: 12, paddingVertical: 4 }} keyboardShouldPersistTaps="handled">
      {options.map(o => {
        const on = value === o.k;
        return (
          <Pressable key={o.k} onPress={() => onChange(allowClear && on ? undefined : o.k)} hitSlop={{ top: 4, bottom: 4 }}
            accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} accessibilityLabel={o.label}
            style={({ pressed }) => ({ minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20, borderWidth: 1,
              borderColor: on ? m.text.accent : t.dark ? 'rgba(255,255,255,0.22)' : 'rgba(32,33,36,0.16)', backgroundColor: on ? m.text.accent : 'transparent', opacity: pressed ? 0.7 : 1 })}>
            <Text maxFontSizeMultiplier={TYPE.link.maxScale} style={on ? { ...type.link, color: onAccent } : { ...type.search, lineHeight: TYPE.link.lineHeight, ...tx.ink }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Barra di navigazione flottante in vetro Crystal Dense (solo Home): stesse cinque voci, safe area rispettata; sfoca sfondo e contenuti.
 *  onFootprint riporta l'ingombro reale (barra + distanza + safe area): la Home lo usa per lo spazio finale di scorrimento (C06). */
function GlassNavigation({ bottomInset, onFootprint, children }: { bottomInset: number; onFootprint?: (h: number) => void; children: React.ReactNode }) {
  return (
    <View pointerEvents="box-none" onLayout={e => onFootprint?.(Math.ceil(e.nativeEvent.layout.height))}
      style={{ position: 'absolute', zIndex: 10, left: 0, right: 0, bottom: 0, paddingHorizontal: NAV_GEOMETRY.side, paddingBottom: bottomInset + NAV_GEOMETRY.aboveSafeArea }}>
      <GlassSurface variant="nav" style={{ flexDirection: 'row', minHeight: NAV_GEOMETRY.height, alignItems: 'center', paddingHorizontal: 4 }}>{children}</GlassSurface>
    </View>
  );
}

/** Velo sfumato sotto la barra di stato (C06-004): i contenuti che scorrono sfumano invece di toccare ora e icone di sistema.
 *  Colore = fondo dello sfondo attivo; nessuna barra opaca. */
function TopScrim({ height }: { height: number }) {
  const { t, wallpaper } = useGlass();
  const c = wallpaperFile(wallpaper, t.dark).fallback.replace('#', '');
  const rgb = [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16)).join(',');
  const a = t.dark ? 0.9 : 0.85;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height, zIndex: 5,
      backgroundImage: `linear-gradient(180deg, rgba(${rgb},${a}) 0%, rgba(${rgb},${a * 0.8}) 55%, rgba(${rgb},0) 100%)` }} />
  );
}

/* ---------------- Sfondo della Home (pacchetto dal manifesto, variante secondo il tema) ---------------- */

/** blurSource: solo lo sfondo della Home è la sorgente del vetro; le miniature (Profilo › Aspetto) no. */
function Wallpaper({ id, dark, width, height, veil = true, blurSource = false }: { id: WallpaperId; dark: boolean; width: number; height: number; veil?: boolean; blurSource?: boolean }) {
  const t = dark ? LE_DARK : LE_LIGHT;
  const { blurTarget } = useGlass();
  const file = wallpaperFile(id, dark);
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [file.uri]);
  const abs = { position: 'absolute' as const, top: 0, left: 0 };
  // Fondo neutro sempre presente: resta visibile durante il caricamento e se il file non arriva.
  return (
    // BlurTargetView: è l'unica area che il vetro sfoca (il contenuto della Home resta fuori, nitido).
    <BlurTargetView ref={blurSource ? blurTarget : undefined} pointerEvents="none" style={[abs, { width, height, backgroundColor: file.fallback, overflow: 'hidden' }]}>
      {!failed && (
        <Image source={wallpaperSource(file)} resizeMode="cover" fadeDuration={150} onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors style={[abs, { width, height }]} />
      )}
      {veil ? <View style={[abs, { width, height, backgroundColor: t.veil }]} /> : null}
    </BlurTargetView>
  );
}

/* ===== src/Cover.tsx ===== */
/**
 * Copertina del volume. Se manca l'immagine (o non si carica) disegna la copertina stilizzata del concept:
 * colore pieno, dorso dorato, cornice sottile, titolo in alto e numero in basso.
 */
/** Proporzioni reali già lette (altezza / larghezza), per non far "saltare" la card quando la si ridisegna. */
const RATIOS = new Map<string, number>();

/**
 * natural (P000-C03, solo card della Home): area di riferimento fissa width × width·1,5; la fotografia vi sta intera,
 * centrata, nelle proporzioni del file (non del volume fisico); niente ritagli né deformazioni. frame = stile del riquadro visibile
 * della copertina (es. ombra), così l'ombra segue la copertina e non lo spazio vuoto.
 */
function Cover({ item, width, radius = 6, natural = false, frame }: {
  item: Pick<LibraryItem, 'title' | 'series' | 'coverUrl' | 'issueNumber' | 'edition'>; width: number; radius?: number; natural?: boolean; frame?: ViewStyle;
}) {
  const [failed, setFailed] = useState(false);
  const [ratio, setRatio] = useState<number | undefined>(item.coverUrl ? RATIOS.get(item.coverUrl) : undefined);
  const height = Math.round(width * 1.5);
  useEffect(() => {
    const uri = item.coverUrl;
    if (!natural || !uri || RATIOS.has(uri)) return;
    let live = true;
    // Dimensioni reali del file (Android, iOS e web), senza modificare l'immagine.
    Image.getSize(uri, (w, h) => { if (w && h) { RATIOS.set(uri, h / w); if (live) setRatio(h / w); } }, () => undefined);
    return () => { live = false; };
  }, [natural, item.coverUrl]);
  if (item.coverUrl && !failed && natural) {
    const uri = item.coverUrl;
    // Fino alla lettura delle dimensioni si usa il formato 2:3 dello spazio; formati estremi limitati a 1:2…2:1.
    const r = Math.min(2, Math.max(0.5, ratio ?? 1.5));
    const w = r > 1.5 ? Math.round(height / r) : width;
    const h = r > 1.5 ? height : Math.round(width * r);
    return (
      <View style={{ width, height, justifyContent: 'center', alignItems: 'center' }}>
        <View style={[{ width: w, height: h, borderRadius: radius, backgroundColor: '#2B2E34' }, frame]}>
          <Image source={{ uri }} onError={() => setFailed(true)} resizeMode="contain" style={{ width: w, height: h, borderRadius: radius }} />
        </View>
      </View>
    );
  }
  if (item.coverUrl && !failed) {
    return <Image source={{ uri: item.coverUrl }} onError={() => setFailed(true)} style={{ width, height, borderRadius: radius, backgroundColor: '#2B2E34' }} resizeMode="cover" />;
  }
  const name = (item.series || item.title || '?').toUpperCase();
  const small = width < 70;
  const foot = item.issueNumber != null ? `N. ${String(item.issueNumber).padStart(2, '0')}` : item.edition ? item.edition.toUpperCase() : '';
  return (
    <View style={[{ width, height, borderRadius: radius, backgroundColor: coverColor(name), overflow: 'hidden' }, natural ? frame : null]} accessibilityLabel={`Copertina di ${item.title}`}>
      <View style={{ position: 'absolute', left: width * 0.05, top: 4, bottom: 4, width: 2, backgroundColor: '#E8C98F', opacity: 0.9 }} />
      <View style={{ position: 'absolute', left: width * 0.13, right: width * 0.08, top: width * 0.1, bottom: width * 0.1, borderWidth: 1, borderColor: '#D4AE76', opacity: 0.8 }} />
      {small ? <Text style={{ position: 'absolute', left: 0, right: 0, top: height / 2 - 9, textAlign: 'center', color: '#fff', fontWeight: '800', fontSize: 13 }}>{item.issueNumber != null ? item.issueNumber : name.charAt(0)}</Text> : null}
      {!small && <Text numberOfLines={3} style={{ position: 'absolute', left: width * 0.17, right: width * 0.1, top: width * 0.14, color: '#fff', fontWeight: '800', fontSize: Math.max(10, width / 8) }}>{name}</Text>}
      {!small && foot ? <Text numberOfLines={1} style={{ position: 'absolute', left: width * 0.17, bottom: width * 0.14, color: '#fff', fontWeight: '700', fontSize: Math.max(8, width / 14) }}>{foot}</Text> : null}
    </View>
  );
}

/* ===== src/Editor.tsx ===== */
/** Categorie del concept (07 / Organizzazione). Tipologia e formato restano attributi distinti. */
const KINDS: { k: ItemKind; label: string }[] = [
  { k: 'libro', label: 'Libri' }, { k: 'manga', label: 'Manga' }, { k: 'comics', label: 'Comics USA' },
  { k: 'fumetto', label: 'Fumetti italiani' }, { k: 'spillato', label: 'Spillati' }, { k: 'graphic_novel', label: 'Graphic Novel' },
  { k: 'light_novel', label: 'Light Novel' }, { k: 'artbook', label: 'Artbook' }, { k: 'rivista', label: 'Riviste' },
  { k: 'manuale', label: 'Manuali' }, { k: 'omnibus', label: 'Omnibus' }, { k: 'altro', label: 'Altro' },
];
const SOURCE_LABEL: Record<Source, string> = {
  archivio_comune: 'archivio comune',
  google_books: 'Google Books', open_library: 'Open Library', openbd: 'OpenBD', serie_memorizzata: 'serie già vista',
  ai_copertina: 'AI dalla copertina', ai_colophon: 'AI dalla pagina dei crediti', manuale: 'inserito a mano',
};
const CHANNELS: { k: Channel; label: string }[] = [
  { k: 'libreria', label: 'Libreria' }, { k: 'fumetteria', label: 'Fumetteria' }, { k: 'edicola', label: 'Edicola' }, { k: 'digitale', label: 'Digitale' }, { k: 'altro', label: 'Altro' },
];
const BINDINGS: { k: Binding; label: string }[] = [
  { k: 'brossura', label: 'Brossura' }, { k: 'cartonato', label: 'Cartonato' }, { k: 'spillato', label: 'Spillato' },
  { k: 'tankobon', label: 'Tankobon' }, { k: 'deluxe', label: 'Deluxe' }, { k: 'tascabile', label: 'Tascabile' }, { k: 'altro', label: 'Altro' },
];
const COLORS: { k: NonNullable<LibraryItem['color']>; label: string }[] = [
  { k: 'bianco_e_nero', label: 'Bianco e nero' }, { k: 'colori', label: 'A colori' }, { k: 'misto', label: 'Misto' },
];
const CONDITIONS: { k: Condition; label: string }[] = [
  { k: 'nuovo', label: 'Nuovo' }, { k: 'ottimo', label: 'Ottimo' }, { k: 'buono', label: 'Buono' }, { k: 'discreto', label: 'Discreto' }, { k: 'rovinato', label: 'Rovinato' },
];
const READ: { k: ReadStatus; label: string }[] = [{ k: 'da_leggere', label: 'Da leggere' }, { k: 'in_lettura', label: 'In lettura' }, { k: 'letto', label: 'Letto' }];
const YESNO: { k: 'si' | 'no'; label: string }[] = [{ k: 'si', label: 'Sì' }, { k: 'no', label: 'No' }];

const num = (v: string) => { const n = Number(v.replace(/[^\d]/g, '')); return v.trim() && Number.isFinite(n) ? n : undefined; };
const txt = (v: string) => (v === '' ? undefined : v);

function Editor({ initial, isNew, parsed, info, onSave, onCancel, onDelete }: {
  initial: LibraryItem; isNew: boolean; parsed?: ParsedCode; info?: string;
  onSave: (i: LibraryItem, p?: ParsedCode) => void; onCancel: () => void; onDelete: () => void;
}) {
  const { s, C } = useUI();
  const [it, setIt] = useState<LibraryItem>(initial);
  const [open, setOpen] = useState<Record<string, boolean>>({ opera: true, persone: true });
  const [confirmDel, setConfirmDel] = useState(false);
    const [msg, setMsg] = useState<string | null>(info ?? null);
  const set = <K extends keyof LibraryItem>(k: K, v: LibraryItem[K]) => setIt(p => ({ ...p, [k]: v }));
  const toggle = (k: string) => setOpen(o => ({ ...o, [k]: !o[k] }));
  const people = it.contributors ?? [];
  const setPerson = (idx: number, c: Partial<Contributor>) => set('contributors', people.map((p, i) => (i === idx ? { ...p, ...c } : p)));

  const { pct, missing } = completeness(it);
  const yes = (b?: boolean) => (b === undefined ? undefined : b ? 'si' : 'no');

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
        <Text style={s.h1}>{isNew ? 'Nuova scheda' : 'Modifica manuale'}</Text>
        {msg ? <Text style={s.info} onPress={() => setMsg(null)}>{msg}</Text> : null}

        <View style={{ flexDirection: 'row', gap: 12, marginTop: 12 }}>
          <Cover item={it} width={96} />
          <View style={{ flex: 1 }}>
            <Text style={s.small}>Completezza scheda {pct}%</Text>
            <View style={s.meter}><View style={[s.meterFill, { width: `${pct}%` }]} /></View>
            {missing.length ? <Text style={[s.small, { marginTop: 4 }]}>Manca: {missing.join(', ')}</Text> : null}
            {it.code ? <Text style={[s.small, { marginTop: 8 }]}>Codice: {it.code}{it.addon ? ` + ${it.addon}` : ''}</Text> : null}
            {it.isbn13 ? <Text style={s.small}>ISBN: {it.isbn13}{it.isbn10 ? ` · ${it.isbn10}` : ''}</Text> : null}
            {it.issn ? <Text style={s.small}>ISSN: {it.issn}</Text> : null}
            <Text style={s.small}>Fonti: {(it.sources ?? [it.source]).map(x => SOURCE_LABEL[x]).join(', ')}</Text>
          </View>
        </View>
        <Section title="Opera" open={!!open.opera} onToggle={() => toggle('opera')}>
          <Text style={s.label}>Tipo</Text>
          <Chips value={it.kind} options={KINDS} onChange={k => k && set('kind', k)} />
          <Field label="Titolo *" value={it.title} onChange={v => set('title', v)} />
          <Field label="Sottotitolo" value={it.subtitle} onChange={v => set('subtitle', txt(v))} />
          <Field label="Titolo originale" value={it.originalTitle} onChange={v => set('originalTitle', txt(v))} />
          <Field label="Serie" value={it.series} onChange={v => set('series', txt(v))} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Numero / volume" value={it.issueNumber} onChange={v => set('issueNumber', num(v))} numeric /></View>
            <View style={{ flex: 1 }}><Field label="Su un totale di" value={it.totalInSeries} onChange={v => set('totalInSeries', num(v))} numeric /></View>
          </View>
          <Field label="Generi (separati da virgola)" value={it.genres?.join(', ')} onChange={v => set('genres', v ? v.split(',').map(g => g.trim()).filter(Boolean) : undefined)} />
          <Field label="Target / demografia" value={it.demographic} onChange={v => set('demographic', txt(v))} placeholder="es. shonen, seinen, ragazzi" />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Lingua originale" value={it.originalLanguage} onChange={v => set('originalLanguage', txt(v))} /></View>
            <View style={{ flex: 1 }}><Field label="Paese d'origine" value={it.countryOfOrigin} onChange={v => set('countryOfOrigin', txt(v))} /></View>
          </View>
        </Section>

        <Section title="Persone" open={!!open.persone} onToggle={() => toggle('persone')} hint={people.length ? String(people.length) : undefined}>
          {people.map((p, idx) => (
            <View key={idx} style={s.person}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput value={p.name} onChangeText={v => setPerson(idx, { name: v })} placeholder="Nome" placeholderTextColor={C.soft} style={[s.input, { flex: 1, marginHorizontal: 0 }]} />
                <Pressable onPress={() => set('contributors', people.filter((_, i) => i !== idx))} style={{ padding: 10 }} accessibilityLabel="Rimuovi persona">
                  <Text style={{ color: C.accent, fontSize: 18 }}>✕</Text>
                </Pressable>
              </View>
              <Chips value={p.role} options={ROLES} onChange={r => r && setPerson(idx, { role: r as Role })} />
            </View>
          ))}
          <Pressable style={[s.btn, s.btnGhost]} onPress={() => set('contributors', [...people, { name: '', role: 'autore' }])}>
            <Text style={s.btnGhostText}>+ Aggiungi autore, disegnatore, traduttore…</Text>
          </Pressable>
        </Section>

        <Section title="Trama" open={!!open.trama} onToggle={() => toggle('trama')} hint={it.plot ? '✓' : undefined}>
          <Field label="Trama / sinossi" value={it.plot} onChange={v => set('plot', txt(v))} multiline />
        </Section>

        <Section title="Date" open={!!open.date} onToggle={() => toggle('date')}>
          <Field label="Anno di stesura / copyright originale" value={it.writtenYear} onChange={v => set('writtenYear', txt(v))} placeholder="es. 1997" />
          <Field label="Prima pubblicazione dell'opera" value={it.firstPublishedDate} onChange={v => set('firstPublishedDate', txt(v))} placeholder="es. 1997-07-22" />
          <Field label="Uscita di questa edizione" value={it.publishedDate} onChange={v => set('publishedDate', txt(v))} />
          <Field label="Finito di stampare" value={it.printedDate} onChange={v => set('printedDate', txt(v))} />
          <Field label="Data di copertina (edicola)" value={it.coverDate} onChange={v => set('coverDate', txt(v))} placeholder="es. marzo 2024" />
        </Section>

        <Section title="Edizione" open={!!open.edizione} onToggle={() => toggle('edizione')}>
          <Field label="Editore" value={it.publisher} onChange={v => set('publisher', txt(v))} />
          <Field label="Collana / etichetta" value={it.imprint} onChange={v => set('imprint', txt(v))} placeholder="es. Planet Manga, Oscar Mondadori" />
          <Field label="Edizione" value={it.edition} onChange={v => set('edition', txt(v))} placeholder="es. Prima edizione, Nuova edizione, Deluxe" />
          <Text style={s.label}>Prima edizione?</Text>
          <Chips value={yes(it.isFirstEdition)} options={YESNO} allowClear onChange={v => set('isFirstEdition', v === undefined ? undefined : v === 'si')} />
          <Field label="Stampa n. (1 = prima stampa, 2 = prima ristampa…)" value={it.printing} onChange={v => set('printing', num(v))} numeric />
          <Text style={s.label}>Variant?</Text>
          <Chips value={yes(it.isVariant)} options={YESNO} allowClear onChange={v => set('isVariant', v === undefined ? undefined : v === 'si')} />
          {it.isVariant ? <Field label="Descrizione variant" value={it.variantDescription} onChange={v => set('variantDescription', txt(v))} /> : null}
          <Text style={s.label}>Canale di vendita</Text>
          <Chips value={it.channel} options={CHANNELS} allowClear onChange={v => set('channel', v)} />
          <Text style={s.label}>Formato</Text>
          <Chips value={it.binding} options={BINDINGS} allowClear onChange={v => set('binding', v)} />
          <Text style={s.label}>Colore</Text>
          <Chips value={it.color} options={COLORS} allowClear onChange={v => set('color', v)} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Pagine" value={it.pages} onChange={v => set('pages', num(v))} numeric /></View>
            <View style={{ flex: 1 }}><Field label="Prezzo di copertina" value={it.price} onChange={v => set('price', txt(v))} placeholder="es. 5,90 €" /></View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Dimensioni" value={it.dimensions} onChange={v => set('dimensions', txt(v))} placeholder="es. 13 x 18 cm" /></View>
            <View style={{ flex: 1 }}><Field label="Lingua" value={it.language} onChange={v => set('language', txt(v))} /></View>
          </View>
        </Section>

        <Section title="La mia copia" open={!!open.copia} onToggle={() => toggle('copia')}>
          <Text style={s.label}>Stato</Text>
          <Chips value={it.condition} options={CONDITIONS} allowClear onChange={v => set('condition', v)} />
          <Text style={s.label}>Lettura</Text>
          <Chips value={it.readStatus} options={READ} allowClear onChange={v => set('readStatus', v)} />
          <Text style={s.label}>Voto</Text>
          <Chips value={it.rating ? String(it.rating) as '1' : undefined} options={['1', '2', '3', '4', '5'].map(n => ({ k: n, label: '★'.repeat(Number(n)) }))} allowClear onChange={v => set('rating', v ? Number(v) : undefined)} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Data acquisto" value={it.purchaseDate} onChange={v => set('purchaseDate', txt(v))} /></View>
            <View style={{ flex: 1 }}><Field label="Prezzo pagato" value={it.purchasePrice} onChange={v => set('purchasePrice', txt(v))} placeholder="es. 39,90" /></View>
          </View>
          <Field label="Valore stimato (€)" value={it.estimatedValue} onChange={v => set('estimatedValue', txt(v))} placeholder="es. 45" />
          <Field label="Dove si trova" value={it.location} onChange={v => set('location', txt(v))} placeholder="es. scaffale 2, scatola manga" />
          <Field label="Note" value={it.notes} onChange={v => set('notes', txt(v))} multiline />
        </Section>

        <View style={[s.rowBtns, { marginTop: 16 }]}>
          <Pressable style={[s.btn, s.btnGhost]} onPress={onCancel}><Text style={s.btnGhostText}>Annulla</Text></Pressable>
          <Pressable style={[s.btn, !it.title.trim() && { opacity: 0.4 }]} disabled={!it.title.trim()}
            onPress={() => onSave({ ...it, title: it.title.trim(), contributors: people.filter(p => p.name.trim()), updatedAt: new Date().toISOString() }, parsed)}>
            <Text style={s.btnText}>{isNew ? 'Aggiungi alla collezione' : 'Salva'}</Text>
          </Pressable>
        </View>
        {!isNew && (
          <Pressable style={[s.btn, s.btnGhost, { marginTop: 24 }]} onPress={() => (confirmDel ? onDelete() : setConfirmDel(true))}>
            <Text style={[s.btnGhostText, { color: C.accent }]}>{confirmDel ? 'Tocca di nuovo per eliminare' : 'Elimina'}</Text>
          </Pressable>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ===== src/Acquisition.tsx ===== */
// Redesign v2.1: "Acquisizione volume" (3 fotografie), verifica dei dati proposti, gestione fotografie.









interface SlotInfo { k: PhotoSlot; n: string; title: string; reads: string; hint: string; mode: VisionMode }
const SLOTS: SlotInfo[] = [
  { k: 'copertina', n: '01', title: 'Copertina', reads: 'Titolo, numero, autori', hint: 'Su un piano scuro, dritta e senza riflessi.', mode: 'copertina' },
  { k: 'retro', n: '02', title: 'Retro', reads: 'ISBN, prezzo, sinossi', hint: 'Tutta la quarta di copertina, codice a barre compreso.', mode: 'retro' },
  { k: 'crediti', n: '03', title: 'Crediti', reads: 'Editore, edizione, stampa', hint: 'La pagina con autori, edizione e "finito di stampare".', mode: 'colophon' },
];

/** Campi proposti nella verifica, con l'etichetta mostrata all'utente. */
const PROPOSE: Partial<Record<keyof LibraryItem, string>> = {
  title: 'Titolo', subtitle: 'Sottotitolo', originalTitle: 'Titolo originale', series: 'Serie', issueNumber: 'Numero', totalInSeries: 'Totale volumi',
  contributors: 'Autori e crediti', publisher: 'Editore', imprint: 'Collana', edition: 'Edizione', printing: 'Stampa', isFirstEdition: 'Prima edizione',
  isVariant: 'Variant', variantDescription: 'Descrizione variant', channel: 'Canale', binding: 'Formato', color: 'Colore', pages: 'Pagine',
  price: 'Prezzo di copertina', language: 'Lingua', originalLanguage: 'Lingua originale', countryOfOrigin: "Paese d'origine",
  writtenYear: 'Anno di stesura', firstPublishedDate: 'Prima pubblicazione', publishedDate: 'Uscita edizione', printedDate: 'Finito di stampare',
  coverDate: 'Data di copertina', plot: 'Sinossi ufficiale', genres: 'Generi', demographic: 'Target',
};

const isEmpty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
function showVal(k: string, v: unknown): string {
  if (isEmpty(v)) return '—';
  if (k === 'contributors') return (v as { name: string }[]).map(c => c.name).join(', ');
  if (Array.isArray(v)) return v.join(', ');
  if (typeof v === 'boolean') return v ? 'Sì' : 'No';
  if (k === 'printing') return Number(v) === 1 ? 'Prima stampa' : `Ristampa ${Number(v) - 1}`;
  const t = String(v).replace(/_/g, ' ');
  return t.length > 160 ? `${t.slice(0, 160)}…` : t;
}

interface Change { k: string; label: string; from: string; to: string; on: boolean; apply: (i: LibraryItem) => LibraryItem }

/* ---------------- Acquisizione volume ---------------- */

function Acquisition({ item, isNew, info, collection = [], onDone, onManual, onCancel }: {
  item: LibraryItem; isNew: boolean; info?: string; collection?: LibraryItem[];
  onDone: (i: LibraryItem) => void; onManual: (i: LibraryItem) => void; onCancel: () => void;
}) {
  const { s, C } = useUI();
  const [shots, setShots] = useState<Partial<Record<PhotoSlot, Shot>>>({});
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(info ?? null);
  const [review, setReview] = useState<{ base: LibraryItem; changes: Change[]; coverPrice?: string; errors: string[] } | null>(null);
  useEffect(() => { getVisionKey().then(k => setHasKey(Boolean(k))); }, []);

  const existing = item.photos ?? {};
  const thumb = (k: PhotoSlot) => shots[k]?.uri ?? existing[k] ?? (k === 'copertina' ? item.coverUrl : undefined);
  const count = SLOTS.filter(x => thumb(x.k)).length;
  const fresh = SLOTS.filter(x => shots[x.k]).length;

  const shoot = async (k: PhotoSlot, from: 'camera' | 'galleria') => {
    try {
      // Senza AI non sappiamo dove sta la copertina nella foto: la fa ritagliare all'utente.
      const shot = await takePhoto(from, k === 'copertina' && !hasKey);
      if (shot) setShots(p => ({ ...p, [k]: shot }));
    } catch (e) { setMsg((e as Error).message); }
  };

  const analyze = async () => {
    const errors: string[] = [];
    const photos: VolumePhotos = { ...existing };
    let found: LibraryItem = { id: item.id, kind: 'altro', title: '', source: 'manuale', addedAt: item.addedAt };
    let kind: LibraryItem['kind'] | undefined;
    let cover: string | undefined;
    for (const slot of SLOTS) {
      const shot = shots[slot.k];
      if (!shot) continue;
      photos[slot.k] = persistPhoto(shot.uri, slot.k);
      if (!hasKey || !shot.base64) {
        if (slot.k === 'copertina') {
          photos.copertinaOriginale = photos.copertina;
          cover = photos.copertina = persistPhoto(await scanCover(shot).catch(() => shot.uri), 'scansione');
        }
        continue;
      }
      setBusy(`Analizzo: ${slot.title.toLowerCase()}…`);
      try {
        const r = await recognizeImage(shot.base64, slot.mode);
        found = fillEmpty(found, r.data);
        kind = kind ?? r.data.kind;
        if (slot.k === 'copertina') {
          photos.copertinaOriginale = photos.copertina;
          cover = photos.copertina = persistPhoto(await scanCover(shot, r.coverBox).catch(() => shot.uri), 'scansione');
        }
        if (r.barcode && !item.code && !found.code) {
          const pc = parseCode(r.barcode, { addon: r.barcodeAddon });
          if (pc.category !== 'INVALID') {
            found = { ...found, code: pc.main, addon: pc.addon, category: pc.category, isbn13: pc.isbn13, isbn10: pc.isbn10, issn: pc.issn, issueNumber: found.issueNumber ?? pc.issueNumber };
            setBusy('Cerco il codice nei database…');
            const { results } = await lookup(pc);
            for (const res of results) found = fillEmpty(found, res);
          }
        }
      } catch (e) { errors.push(`${slot.title}: ${(e as Error).message}`); }
    }
    setBusy(null);

    // Serie: se esiste già con il nome breve (stesso autore o editore), si propone quello.
    if (found.series) found = { ...found, series: matchExistingSeries(found.series, { ...item, ...found, id: item.id }, collection) };
    // Volume di una serie già in collezione: i dati comuni mancanti vengono proposti (e accettati se il campo è vuoto).
    {
      const merged: LibraryItem = { ...item };
      for (const [k, v] of Object.entries(found)) if (!isEmpty(v) && k !== 'id') (merged as unknown as Record<string, unknown>)[k] = v;
      const inh = inheritFromSeries(merged, collection);
      const fr = found as unknown as Record<string, unknown>, ir = inh.item as unknown as Record<string, unknown>;
      for (const k of inh.filled) if (k !== 'kind' && isEmpty(fr[k])) fr[k] = ir[k];
      if (inh.filled.includes('kind') && (!kind || kind === 'libro' || kind === 'altro')) kind = inh.item.kind;
    }
    const cur = item as unknown as Record<string, unknown>, nw = found as unknown as Record<string, unknown>;
    const changes: Change[] = [];
    if (cover) changes.push({ k: 'coverUrl', label: 'Copertina', from: item.coverUrl ? 'immagine attuale' : '—', to: 'nuova scansione', on: true, apply: i => ({ ...i, coverUrl: cover }) });
    // Tipologia: quella letta dalle foto, corretta con editore/collana (es. J-POP → manga).
    // Proposta anche se il volume ha già una tipologia: accettata in automatico solo se quella attuale è generica ("libro" stimato dall'ISBN, "altro").
    const refined = refineKind(parseCode(found.code ?? item.code ?? ''), { publisher: [found.publisher, found.imprint, item.publisher, item.imprint].filter(Boolean).join(' '), categories: found.genres, title: found.title || item.title });
    const newKind = bestKind(kind, refined);
    if (newKind !== item.kind && newKind !== 'altro') {
      const generic = item.kind === 'altro' || item.kind === 'libro';
      changes.push({ k: 'kind', label: 'Tipologia', from: item.kind, to: newKind, on: generic, apply: i => ({ ...i, kind: newKind }) });
    }
    if (found.code && !item.code) {
      const f = found;
      changes.push({ k: 'code', label: 'Codice', from: '—', to: f.isbn13 ?? f.code!, on: true, apply: i => ({ ...i, code: f.code, addon: f.addon, category: f.category, isbn13: f.isbn13, isbn10: f.isbn10, issn: f.issn }) });
    }
    for (const [k, label] of Object.entries(PROPOSE) as [keyof LibraryItem, string][]) {
      const v = nw[k];
      if (isEmpty(v)) continue;
      if (k === 'contributors') {
        const have = new Set((item.contributors ?? []).map(c => c.name.toLowerCase()));
        const add = found.contributors!.filter(c => !have.has(c.name.toLowerCase()));
        if (add.length) changes.push({ k, label, from: showVal(k, item.contributors), to: `+ ${showVal(k, add)}`, on: true, apply: i => ({ ...i, contributors: [...(i.contributors ?? []), ...add] }) });
        continue;
      }
      if (JSON.stringify(v) === JSON.stringify(cur[k])) continue;
      // Campo vuoto: proposto e già accettato. Campo diverso: proposto ma da confermare.
      changes.push({ k, label, from: showVal(k, cur[k]), to: showVal(k, v), on: isEmpty(cur[k]), apply: i => ({ ...i, [k]: v }) });
    }
    const srcs = (found.sources ?? []).filter((x): x is Source => x !== 'manuale');
    const base: LibraryItem = { ...item, photos, sources: Array.from(new Set([...(item.sources ?? [item.source]), ...srcs])) };
    if (base.source === 'manuale' && srcs[0]) base.source = srcs[0];
    setReview({ base, changes, coverPrice: !item.purchasePrice ? (found.price ?? item.price) : undefined, errors });
  };

  if (review) return <Review {...review} isNew={isNew} onBack={() => setReview(null)}
    onConfirm={next => (next.title.trim() ? onDone(next) : onManual(next))} />;

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Pressable onPress={onCancel} style={s.linkBtn}><Text style={s.linkText}>{`‹ ${isNew ? 'Annulla' : 'Scheda'}`}</Text></Pressable>
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <Text style={s.eyebrow}>ACQUISIZIONE VOLUME</Text>
        <Text style={[s.h1, { marginTop: 4 }]}>Digitalizza il tuo volume.</Text>
        <Text style={[s.small, { marginTop: 8 }]}>Fotografie acquisite {count} / 3</Text>
        <View style={s.meter}><View style={[s.meterFill, { width: `${(count / 3) * 100}%` }]} /></View>
        {msg ? <Text style={s.info} onPress={() => setMsg(null)}>{msg}</Text> : null}
        {!hasKey ? <Text style={[s.small, { marginTop: 8 }]}>Lettura automatica non attiva in questa versione di prova: le foto vengono salvate e la copertina ritagliata, i dati li inserisci tu. (Per le prove: chiave Gemini nel Profilo.)</Text> : null}
      </View>

      {SLOTS.map(x => {
        const uri = thumb(x.k);
        return (
          <View key={x.k} style={s.slot}>
            <View style={[s.slotThumb, { backgroundColor: C.bg }]}>
              {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <Text style={{ color: C.soft, fontWeight: '700' }}>{x.n}</Text>}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.ink, fontSize: 16, fontWeight: '700' }}>{x.n}  {x.title}</Text>
              <Text style={s.small}>{x.reads}</Text>
              {!uri ? <Text style={[s.small, { fontSize: 12 }]}>{x.hint}</Text> : null}
              <View style={{ flexDirection: 'row', gap: 16, marginTop: 6, alignItems: 'center' }}>
                <Text style={{ color: shots[x.k] || uri ? C.ok : C.soft, fontWeight: '600', fontSize: 13 }}>{shots[x.k] ? 'Acquisita' : uri ? 'Già presente' : 'Acquisisci foto'}</Text>
                <Pressable onPress={() => shoot(x.k, 'camera')} hitSlop={10}><Text style={s.linkText}>{uri ? 'Rifai' : 'Scatta'}</Text></Pressable>
                <Pressable onPress={() => shoot(x.k, 'galleria')} hitSlop={10}><Text style={[s.linkText, { color: C.soft }]}>Galleria</Text></Pressable>
              </View>
            </View>
          </View>
        );
      })}

      <View style={{ paddingHorizontal: 16, marginTop: 8 }}>
        {busy ? (
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, alignItems: 'center' }}><ActivityIndicator color={C.accent} /><Text style={s.small}>{busy}</Text></View>
        ) : (
          <>
            <Pressable style={[s.btn, !fresh && { opacity: 0.4 }]} disabled={!fresh} onPress={analyze}>
              <Text style={s.btnText}>{hasKey ? 'Analizza fotografie' : 'Salva fotografie'}</Text>
            </Pressable>
            {isNew ? (
              <Pressable style={[s.btn, s.btnGhost]} onPress={() => onManual(item)}><Text style={s.btnGhostText}>Continua senza foto</Text></Pressable>
            ) : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

/* ---------------- Verifica i dati prima del salvataggio ---------------- */

function Review({ base, changes: initial, coverPrice, errors, isNew, onBack, onConfirm }: {
  base: LibraryItem; changes: Change[]; coverPrice?: string; errors: string[]; isNew: boolean;
  onBack: () => void; onConfirm: (i: LibraryItem) => void;
}) {
  const { s, C } = useUI();
  const [changes, setChanges] = useState(initial);
  const [samePrice, setSamePrice] = useState<'si' | 'no' | undefined>();
  const [paid, setPaid] = useState('');
  const [when, setWhen] = useState('');
  const [where, setWhere] = useState('');
  const flip = (k: string) => setChanges(cs => cs.map(c => (c.k === k ? { ...c, on: !c.on } : c)));

  const confirm = () => {
    let next = changes.filter(c => c.on).reduce((acc, c) => c.apply(acc), base);
    const price = samePrice === 'si' ? coverPrice : samePrice === 'no' ? paid.trim() : '';
    if (price) next = { ...next, purchasePrice: price };
    if (when.trim()) next = { ...next, purchaseDate: when.trim() };
    if (where.trim()) next = { ...next, purchaseSource: where.trim() };
    onConfirm({ ...next, updatedAt: new Date().toISOString() });
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        <Pressable onPress={onBack} style={s.linkBtn}><Text style={s.linkText}>‹ Fotografie</Text></Pressable>
        <View style={{ paddingHorizontal: 16 }}>
          <Text style={s.eyebrow}>VERIFICA</Text>
          <Text style={[s.h1, { fontSize: 26, marginTop: 4 }]}>Verifica i dati prima del salvataggio.</Text>
          <Text style={[s.small, { marginTop: 6 }]}>{changes.length ? 'Tocca una riga per accettarla o scartarla. I campi già compilati con un valore diverso restano invariati, se non li accetti.' : 'Nessun dato nuovo trovato nelle fotografie.'}</Text>
          {errors.length ? <Text style={s.warn}>{errors.join('\n')}</Text> : null}
        </View>

        {changes.map(c => (
          <Pressable key={c.k} onPress={() => flip(c.k)} style={[s.slot, { alignItems: 'flex-start' }]} accessibilityRole="checkbox" accessibilityState={{ checked: c.on }}>
            <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: c.on ? C.accent : C.line, backgroundColor: c.on ? C.accent : 'transparent', alignItems: 'center', justifyContent: 'center', marginTop: 2 }}>
              {c.on ? <Text style={{ color: C.onAccent, fontWeight: '800', fontSize: 13 }}>✓</Text> : null}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: C.soft, fontSize: 13, fontWeight: '600' }}>{c.label}</Text>
              {c.from !== '—' ? <Text style={{ color: C.soft, fontSize: 14, textDecorationLine: c.on ? 'line-through' : 'none' }}>{c.from}</Text> : null}
              <Text style={{ color: c.on ? C.ink : C.soft, fontSize: 15, fontWeight: '600' }}>{c.to}</Text>
            </View>
          </Pressable>
        ))}

        {coverPrice ? (
          <View style={s.card}>
            <Text style={s.cardTitle}>Prezzo di acquisto</Text>
            <Text style={s.body16}>Il prezzo pagato coincide con quello di copertina ({coverPrice})?</Text>
            <View style={s.rowBtns}>
              {(['si', 'no'] as const).map(v => (
                <Pressable key={v} onPress={() => setSamePrice(samePrice === v ? undefined : v)} style={[s.chip, samePrice === v && s.chipOn, { flex: 1, alignItems: 'center' }]}>
                  <Text style={[s.chipText, samePrice === v && s.chipTextOn]}>{v === 'si' ? 'Sì' : 'No'}</Text>
                </Pressable>
              ))}
            </View>
            {samePrice === 'no' ? (
              <TextInput value={paid} onChangeText={setPaid} placeholder="Prezzo pagato, es. 3,50" placeholderTextColor={C.soft} keyboardType="decimal-pad" style={[s.input, { marginHorizontal: 0 }]} />
            ) : null}
            <TextInput value={when} onChangeText={setWhen} placeholder="Data di acquisto (facoltativa)" placeholderTextColor={C.soft} style={[s.input, { marginHorizontal: 0 }]} />
            <TextInput value={where} onChangeText={setWhere} placeholder="Dove l'hai comprato (facoltativo)" placeholderTextColor={C.soft} style={[s.input, { marginHorizontal: 0 }]} />
            <Text style={s.small}>Il prezzo pagato è separato dal valore attuale del volume.</Text>
          </View>
        ) : null}

        <View style={{ paddingHorizontal: 16 }}>
          <Pressable style={s.btn} onPress={confirm}><Text style={s.btnText}>{isNew ? 'Conferma e aggiungi' : 'Conferma e aggiorna la scheda'}</Text></Pressable>
          <Pressable style={[s.btn, s.btnGhost]} onPress={onBack}><Text style={s.btnGhostText}>Torna alle fotografie</Text></Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ---------------- Gestisci fotografie ---------------- */

function PhotoManager({ item, onSave, onBack }: { item: LibraryItem; onSave: (i: LibraryItem) => void; onBack: () => void }) {
  const { s, C } = useUI();
  const [it, setIt] = useState<LibraryItem>(item);
  const [msg, setMsg] = useState<string | null>(null);
  const photos = it.photos ?? {};
  const uriOf = (k: PhotoSlot) => photos[k] ?? (k === 'copertina' ? it.coverUrl : undefined);
  const changed = JSON.stringify(it) !== JSON.stringify(item);

  const replace = async (k: PhotoSlot, from: 'camera' | 'galleria') => {
    try {
      const shot = await takePhoto(from, k === 'copertina');
      if (!shot) return;
      if (k === 'copertina') {
        const orig = persistPhoto(shot.uri, 'originale');
        const scan = persistPhoto(await scanCover(shot).catch(() => shot.uri), 'scansione');
        setIt(p => ({ ...p, coverUrl: scan, photos: { ...p.photos, copertina: scan, copertinaOriginale: orig } }));
      } else {
        const u = persistPhoto(shot.uri, k);
        setIt(p => ({ ...p, photos: { ...p.photos, [k]: u } }));
      }
    } catch (e) { setMsg((e as Error).message); }
  };
  const remove = (k: PhotoSlot) => setIt(p => {
    const ph = { ...p.photos }; const gone = ph[k] ?? (k === 'copertina' ? p.coverUrl : undefined);
    delete ph[k]; if (k === 'copertina') delete ph.copertinaOriginale;
    return { ...p, photos: ph, coverUrl: p.coverUrl === gone ? undefined : p.coverUrl };
  });

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <Pressable onPress={onBack} style={s.linkBtn}><Text style={s.linkText}>‹ Scheda</Text></Pressable>
      <View style={{ paddingHorizontal: 16 }}>
        <Text style={s.eyebrow}>FOTOGRAFIE</Text>
        <Text style={[s.h1, { fontSize: 26, marginTop: 4 }]}>Gestisci fotografie</Text>
        <Text style={[s.small, { marginTop: 6 }]}>Le foto restano sul telefono. La copertina scelta è quella mostrata nella scheda.</Text>
        {msg ? <Text style={s.warn} onPress={() => setMsg(null)}>{msg}</Text> : null}
      </View>
      {SLOTS.map(x => {
        const uri = uriOf(x.k);
        const isCover = Boolean(uri) && uri === it.coverUrl;
        return (
          <View key={x.k} style={[s.slot, { alignItems: 'flex-start' }]}>
            <View style={[s.slotThumb, { width: 84, height: 120, backgroundColor: C.bg }]}>
              {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <Text style={{ color: C.soft, fontWeight: '700' }}>{x.n}</Text>}
            </View>
            <View style={{ flex: 1, gap: 8 }}>
              <Text style={{ color: C.ink, fontSize: 16, fontWeight: '700' }}>{x.n}  {x.title}</Text>
              <Text style={[s.small, { color: isCover ? C.ok : C.soft }]}>{isCover ? 'Copertina della scheda' : uri ? 'Acquisita' : 'Nessuna foto'}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
                <Pressable onPress={() => replace(x.k, 'camera')} hitSlop={8}><Text style={s.linkText}>{uri ? 'Sostituisci' : 'Scatta'}</Text></Pressable>
                <Pressable onPress={() => replace(x.k, 'galleria')} hitSlop={8}><Text style={s.linkText}>Galleria</Text></Pressable>
                {uri && !isCover ? <Pressable onPress={() => setIt(p => ({ ...p, coverUrl: uri }))} hitSlop={8}><Text style={s.linkText}>Usa come copertina</Text></Pressable> : null}
                {x.k === 'copertina' && photos.copertinaOriginale && it.coverUrl !== photos.copertinaOriginale ? (
                  <Pressable onPress={() => setIt(p => ({ ...p, coverUrl: photos.copertinaOriginale }))} hitSlop={8}><Text style={s.linkText}>Usa foto non ritagliata</Text></Pressable>
                ) : null}
                {uri ? <Pressable onPress={() => remove(x.k)} hitSlop={8}><Text style={[s.linkText, { color: C.danger }]}>Elimina</Text></Pressable> : null}
              </View>
            </View>
          </View>
        );
      })}
      <View style={{ paddingHorizontal: 16 }}>
        <Pressable style={[s.btn, !changed && { opacity: 0.4 }]} disabled={!changed} onPress={() => onSave({ ...it, updatedAt: new Date().toISOString() })}>
          <Text style={s.btnText}>Salva modifiche</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

/* ===== src/screens.tsx ===== */
// Schermate dal concept "Premium Editorial": Home, Libreria (4 viste), Serie, Scheda volume, Profilo.

















const kindLabel = (k: ItemKind) => KINDS.find(x => x.k === k)?.label ?? k;
const CONDITION_LABEL: Record<Condition, string> = { nuovo: 'Nuovo', ottimo: 'Ottimo', buono: 'Buono', discreto: 'Discreto', rovinato: 'Rovinato' };
const READ_LABEL: Record<ReadStatus, string> = { da_leggere: 'Da leggere', in_lettura: 'In lettura', letto: 'Letto' };
const BINDING_LABEL: Record<string, string> = { brossura: 'Brossura', cartonato: 'Cartonato', spillato: 'Spillato', tankobon: 'Tankobon', deluxe: 'Deluxe', tascabile: 'Tascabile', altro: 'Altro' };

function matches(i: LibraryItem, q: string) {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  return [i.title, i.originalTitle, i.series, i.publisher, i.imprint, i.edition, i.location, i.code, i.isbn13, i.isbn10, ...(i.genres ?? []), ...authorNames(i)]
    .some(f => f?.toLowerCase().includes(t));
}

/* ---------------- Home ---------------- */

/**
 * P000-C06 — stato del pannello «La collezione in numeri» (privacy economica).
 * Predefinito (C06): chiuso all'avvio e mai salvato; si apre solo con la freccia; si chiude con la freccia, lasciando la Home
 * (il componente si smonta) e quando l'app non è più in primo piano. Cambiare tema restando in Home non lo tocca.
 * P000-C07: con «Ricorda l'ultima scelta» si salva solo l'ultima azione volontaria e la si ripristina in Home.
 * Gli importi restano montati solo mentre il pannello è aperto o si sta chiudendo.
 */
function useEconomicPanel() {
  // P000-C07: modalità di privacy dalle preferenze. 'nascosti' = comportamento C06; 'ricorda' = ultima scelta volontaria.
  const { prefs, ready, setPrefs } = usePreferences();
  const remember = prefs.economicPrivacy === 'ricorda';
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [height, setHeight] = useState(0);
  const progress = useRef(new Animated.Value(0)).current;
  const reduceMotion = useRef(false);
  // Valori correnti per il gestore di AppState (registrato una volta sola).
  const want = useRef(false);
  want.current = remember && prefs.economicPanelOpen;
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(v => { reduceMotion.current = v; }).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', v => { reduceMotion.current = v; });
    return () => sub.remove();
  }, []);
  const closeNow = useCallback(() => { progress.stopAnimation(); progress.setValue(0); setOpen(false); setMounted(false); }, [progress]);
  const openNow = useCallback(() => { progress.stopAnimation(); setMounted(true); setOpen(true); progress.setValue(1); }, [progress]);
  // Modalità «ricorda»: all'arrivo in Home (e quando le preferenze sono pronte) si ripristina la scelta autorizzata.
  const restored = useRef(false);
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    if (want.current) openNow();
  }, [ready, openNow]);
  useEffect(() => {
    // In background gli importi si nascondono SEMPRE, senza toccare la scelta memorizzata; al ritorno si ripristina.
    const sub = AppState.addEventListener('change', next => {
      if (next !== 'active') closeNow();
      else if (want.current) openNow();
    });
    return () => sub.remove();
  }, [closeNow, openNow]);
  const toggle = useCallback(() => {
    const next = !open;
    setOpen(next);
    if (next) setMounted(true);
    // Solo le azioni volontarie vengono memorizzate, e solo se l'utente lo ha autorizzato in Profilo › Privacy.
    if (remember) setPrefs({ economicPanelOpen: next }).catch(() => undefined);
    Animated.timing(progress, {
      toValue: next ? 1 : 0, duration: reduceMotion.current ? 0 : PANEL_ANIMATION_MS,
      easing: Easing.bezier(0.2, 0, 0, 1), useNativeDriver: false,
    }).start(({ finished }) => { if (finished && !next) setMounted(false); });
  }, [open, progress, remember, setPrefs]);
  return { open, mounted, height, setHeight, progress, toggle };
}

/** Etichetta accessibile della card volume: titolo, numero (se c'è) e tipologia. */
const volumeLabel = (i: LibraryItem) => [i.title, i.issueNumber != null ? `volume ${i.issueNumber}` : null, kindLabel(i.kind)].filter(Boolean).join(', ');

/**
 * Card volume approvata in C03 (Home, «Aggiunti recentemente») e riusata dalla griglia della Libreria (R03 v0.0.2).
 * Supporto Crystal Clear (margine 4 dp); copertina intera e centrata nell'area fissa 2:3, sopra il vetro e senza filtri;
 * titolo bibliografico fino a 2 righe; «Vol. N · Tipologia» in un solo testo (senza numero: solo la tipologia).
 * coverWidth: 96 nella Home (C03); nella griglia la larghezza della colonna, stesse proporzioni.
 */
function VolumeCard({ item: i, coverWidth = COVER_SUPPORT.coverWidth }: { item: LibraryItem; coverWidth?: number }) {
  const { t } = useGlass();
  const tx = useGlassText();
  const ty = useType();
  const coverShadow = { boxShadow: `0px 3px 8px ${t.dark ? 'rgba(0,0,0,0.35)' : 'rgba(32,33,36,0.18)'}`, borderRadius: 5 };
  return (
    <GlassCard style={{ padding: COVER_SUPPORT.inset, width: coverWidth + COVER_SUPPORT.inset * 2, flexGrow: 1 }}>
      <Cover item={i} width={coverWidth} radius={COVER_SUPPORT.coverRadius} natural frame={coverShadow} />
      <TextGuard maxTop={COVER_SUPPORT.gap - 2} style={{ marginTop: COVER_SUPPORT.gap, paddingHorizontal: COVER_SUPPORT.textInset, paddingBottom: COVER_SUPPORT.textInset }}>
        {/* C03-R03: titolo bibliografico fino a 2 righe, senza righe vuote riservate; le card della riga hanno comunque la stessa altezza (si allineano alla più alta). */}
        <Text numberOfLines={COVER_SUPPORT.titleLines} maxFontSizeMultiplier={TYPE.volumeTitle.maxScale} style={{ ...ty.volumeTitle, ...tx.ink, position: 'relative' }}>{i.title}</Text>
        {/* Numero e categoria nello stesso testo («Vol. 2 · Manga»); va a capo solo se non ci sta. */}
        <Text numberOfLines={2} maxFontSizeMultiplier={TYPE.metaCompact.maxScale} style={{ ...ty.metaCompact, ...tx.soft, marginTop: 2, position: 'relative' }}>{[i.issueNumber != null ? `Vol. ${i.issueNumber}` : null, kindLabel(i.kind)].filter(Boolean).map(x => x!.replace(/ /g, '\u00A0')).join('\u00A0· ')}</Text>
      </TextGuard>
    </GlassCard>
  );
}

/** C07-R04: filtro della vista Serie della Libreria, usato dai collegamenti della Home. */
type SeriesFilter = 'complete' | 'da_completare';

function Home({ items, onOpen, onOpenSeries, onSearch, onScan, onOpenLibrary, onOpenSeriesList, navSpace }: {
  items: LibraryItem[]; onOpen: (i: LibraryItem) => void; onOpenSeries: (key: string) => void; onSearch: (q: string) => void; onScan: () => void;
  /** R04: la voce Serie non è più nella barra; le statistiche portano a Libreria › vista Serie (con il filtro che ne conserva il significato). */
  onOpenLibrary: () => void; onOpenSeriesList: (filter?: SeriesFilter) => void;
  /** Ingombro reale della barra flottante (misurato), per lo spazio finale di scorrimento. */
  navSpace?: number;
}) {
  // P000 Champagne Crystal: stessi contenuti e stesso ordine della Home approvata, con materiali in vetro.
  // P000-C06: distanze dalla scala centralizzata (src/layout.ts), safe area dinamica, pannello statistico espandibile.
  const { t } = useGlass();
  const tx = useGlassText();
  const ty = useType();
  const insets = useInsets();
  const L = HOME_LAYOUT;
  const [q, setQ] = useState('');
  const [coverNote, setCoverNote] = useState(false);
  const series = useMemo(() => buildSeries(items), [items]);
  const st = useMemo(() => collectionStats(items, series), [items, series]);
  const recent = useMemo(() => [...items].sort((a, b) => b.addedAt.localeCompare(a.addedAt)).slice(0, 12), [items]);
  const toComplete = series.filter(x => !x.complete && x.total > 1).slice(0, 4);
  const stats: [string, string, () => void][] = [
    [String(st.volumes), 'Volumi', onOpenLibrary], [String(st.series), 'Serie', () => onOpenSeriesList()], [String(st.complete), 'Serie complete', () => onOpenSeriesList('complete')],
  ];
  // P000-C05: tipografia dai token (src/typography.ts); qui solo colore e posizione.
  const meta = { ...ty.meta, ...tx.soft };
  const M = TYPE.meta.maxScale;
  const coverShadow = { boxShadow: `0px 3px 8px ${t.dark ? 'rgba(0,0,0,0.35)' : 'rgba(32,33,36,0.18)'}`, borderRadius: 5 };
  const econ = useEconomicPanel();
  // Margini negativi: area di tocco 48 dp senza far crescere la riga (alta quanto il testo).
  const touchPull = (lineHeight: number) => -(TOUCH_MIN - lineHeight) / 2;
  const money = (label: string, v: number | null, accent = false, info?: React.ReactNode) => (
    <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: L.panelRowGap }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
        <Text style={meta} maxFontSizeMultiplier={M}>{label}</Text>
        {info}
      </View>
      <Text maxFontSizeMultiplier={TYPE.money.maxScale} style={[ty.money, accent ? tx.accent : tx.ink, { marginLeft: SPACE.s, flexShrink: 0 }]}>{v == null ? '—' : formatEuro(v).replace(/ /g, '\u00A0')}</Text>
    </View>
  );
  // HOME-C01: la spiegazione del valore di copertina si apre dall'icona informativa (testo invariato).
  const coverInfo = (
    <Pressable onPress={() => setCoverNote(v => !v)} hitSlop={{ top: 12, bottom: 12, left: 6, right: 12 }}
      accessibilityRole="button" accessibilityLabel="Che cos'è il valore di copertina" accessibilityState={{ expanded: coverNote }} aria-expanded={coverNote}
      style={{ width: 36, height: TOUCH_MIN, marginVertical: touchPull(TYPE.money.lineHeight), alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: tx.soft.color, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: tx.soft.color, fontSize: 11, fontWeight: '700', lineHeight: 13 }}>i</Text>
      </View>
    </Pressable>
  );
  // C06-001: freccia all'estremità destra dell'intestazione; giù = chiuso, su = aperto.
  const chevron = (
    <Pressable onPress={econ.toggle} accessibilityRole="button" accessibilityLabel={econ.open ? 'Nascondi dati economici' : 'Mostra dati economici'}
      accessibilityState={{ expanded: econ.open }} aria-expanded={econ.open}
      style={({ pressed }) => ({ width: TOUCH_MIN, height: TOUCH_MIN, marginVertical: touchPull(TYPE.section.lineHeight), marginRight: -SPACE.m, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
      <TextGuard wall>
        <Animated.View style={{ width: 12, height: 12, marginTop: -4, borderRightWidth: 2, borderBottomWidth: 2, borderColor: tx.wallAccent.color as string,
          transform: [{ rotate: econ.progress.interpolate({ inputRange: [0, 1], outputRange: ['45deg', '225deg'] }) }, { translateX: econ.progress.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }, { translateY: econ.progress.interpolate({ inputRange: [0, 1], outputRange: [0, -3] }) }] }} />
      </TextGuard>
    </Pressable>
  );
  const head = (title: string, trailing?: React.ReactNode) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginHorizontal: L.screen, marginTop: L.sectionGap, marginBottom: L.titleGap }}>
      <TextGuard wall style={{ flexShrink: 1 }}><Text maxFontSizeMultiplier={TYPE.section.maxScale} style={{ ...ty.section, ...tx.wallInk, position: 'relative' }}>{title}</Text></TextGuard>
      {trailing}
    </View>
  );
  const bottomSpace = (navSpace ?? navFootprint(insets.bottom)) + L.scrollEnd;

  return (
    <ScrollView contentContainerStyle={{ paddingTop: insets.top, paddingBottom: bottomSpace }} keyboardShouldPersistTaps="handled">
      <View style={{ paddingHorizontal: L.screen, paddingTop: L.logoTop, paddingBottom: L.logoBottom, justifyContent: 'center' }}>
        <BrandLogo color={t.ink} />
      </View>
      <GlassSearch value={q} onChange={setQ} onSubmit={() => onSearch(q)} onScan={onScan} placeholder="Cerca titolo, autore, ISBN…" scanIcon={<BarcodeIcon color={t.accent} />} />

      {head('La collezione in numeri', chevron)}
      {/* Un solo pannello Crystal Balanced (una BlurView): la parte economica si apre al suo interno. */}
      <GlassPanel style={{ marginHorizontal: L.screen, padding: L.panelPadding }}>
        <View style={{ flexDirection: 'row' }}>
          {stats.map(([n, label, go]) => (
            <Pressable key={label} onPress={go} style={{ flex: 1, minHeight: TOUCH_MIN }} accessibilityLabel={`${label}: ${n}`}>
              <Text maxFontSizeMultiplier={TYPE.stat.maxScale} style={{ ...ty.stat, ...tx.ink }}>{n}</Text>
              <Text style={meta} maxFontSizeMultiplier={M}>{label}</Text>
            </Pressable>
          ))}
        </View>
        {/* C06-002: da chiuso gli importi non sono nemmeno montati (né visibili né letti dai lettori di schermo). */}
        <Animated.View style={{ height: econ.progress.interpolate({ inputRange: [0, 1], outputRange: [0, econ.height] }), opacity: econ.progress, overflow: 'hidden' }}
          importantForAccessibility={econ.open ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!econ.open} aria-hidden={!econ.open}>
          {econ.mounted ? (
            <View onLayout={e => econ.setHeight(e.nativeEvent.layout.height)} style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
              <View style={{ height: 1, backgroundColor: t.border, marginTop: L.panelRowGap, opacity: 0.8 }} />
              {money('Valore di copertina', st.coverValue, true, coverInfo)}
              {coverNote ? <Text maxFontSizeMultiplier={M} style={{ ...meta, marginTop: SPACE.xs }}>Somma dei prezzi stampati sui volumi: non è il valore di mercato.</Text> : null}
              {money(st.paidCount ? `Speso (${st.paidCount} ${st.paidCount === 1 ? 'prezzo confermato' : 'prezzi confermati'})` : 'Speso (nessun prezzo confermato)', st.paidCount ? st.paid : null)}
              {st.marketCount ? money(`Valore di mercato (${st.marketCount} ${st.marketCount === 1 ? 'stima' : 'stime'} tue)`, st.market) : null}
            </View>
          ) : null}
        </Animated.View>
      </GlassPanel>

      {head('Aggiunti recentemente', items.length ? <SectionLink label="Vedi tutti" onPress={onOpenLibrary} /> : undefined)}
      {items.length === 0 ? (
        <GlassPanel style={{ marginHorizontal: L.screen, padding: SPACE.m, flexDirection: 'row', gap: SPACE.l, alignItems: 'center' }}>
          <Pressable onPress={onScan} accessibilityLabel="Aggiungi volume"
            style={{ width: 96, height: 144, borderRadius: 6, borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.border, alignItems: 'center', justifyContent: 'center', gap: 4 }}>
            <Text style={{ ...tx.accent, fontSize: 28, fontWeight: '300' }}>+</Text>
            <Text maxFontSizeMultiplier={M} style={{ ...meta, textAlign: 'center' }}>Aggiungi{'\n'}volume</Text>
          </Pressable>
          <Text maxFontSizeMultiplier={TYPE.body.maxScale} style={{ ...ty.body, ...tx.soft, flex: 1 }}>Inquadra il codice a barre sul retro di un libro, manga o fumetto. Senza codice puoi usare le foto.</Text>
        </GlassPanel>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: L.cardGap, paddingHorizontal: L.screen, paddingTop: L.rowShadowTop, paddingBottom: L.rowShadowBottom }} style={{ marginTop: -L.rowShadowTop, marginBottom: -L.rowShadowBottom }}>
          {recent.map(i => (
            <Pressable key={i.id} onPress={() => onOpen(i)} style={{ alignSelf: 'stretch' }} accessibilityLabel={volumeLabel(i)}>
              <VolumeCard item={i} />
            </Pressable>
          ))}
        </ScrollView>
      )}

      {toComplete.length > 0 && head('Serie da completare', <SectionLink label="Vedi tutte" onPress={() => onOpenSeriesList('da_completare')} />)}
      <View style={{ gap: L.cardGap }}>
      {toComplete.map(x => {
        const pct = Math.round(x.progress * 100);
        const first = [...x.items].sort((a, b) => (a.issueNumber ?? 0) - (b.issueNumber ?? 0))[0];
        return (
          <Pressable key={x.key} onPress={() => onOpenSeries(x.key)} style={{ marginHorizontal: L.screen }}>
            <GlassSeries style={{ flexDirection: 'row', gap: 14, alignItems: 'center', padding: SPACE.m }}>
              <View style={{ ...coverShadow, borderRadius: 4 }}><Cover item={first} width={46} radius={4} /></View>
              <TextGuard style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={TYPE.seriesTitle.maxScale} style={{ ...ty.seriesTitle, ...tx.ink }} numberOfLines={1}>{x.name}</Text>
                {x.publisher ? <Text maxFontSizeMultiplier={M} style={meta} numberOfLines={1}>{x.publisher}</Text> : null}
                <Text maxFontSizeMultiplier={TYPE.link.maxScale} style={{ ...ty.link, ...tx.accent, marginTop: 4 }}>{x.ownedCount} / {x.total}{x.totalKnown ? '' : '+'} volumi · {x.totalKnown ? `${pct}%` : 'totale non noto'}</Text>
                <View style={{ height: 4, backgroundColor: t.border, borderRadius: 2, overflow: 'hidden', marginTop: 6 }}>
                  <View style={{ height: 4, width: `${Math.max(pct, 2)}%`, backgroundColor: t.accent, borderRadius: 2 }} />
                </View>
                {/* Riga più bassa del blocco: velo proprio, centrato sul testo (l'ellisse del blocco si attenua negli angoli). */}
                {x.totalKnown && x.missing.length ? <TextGuard style={{ alignSelf: 'flex-start', marginTop: 4 }}><Text maxFontSizeMultiplier={M} style={{ ...meta, position: 'relative' }}>{`${x.missing.length} mancanti`}</Text></TextGuard> : null}
              </TextGuard>
            </GlassSeries>
          </Pressable>
        );
      })}
      </View>
    </ScrollView>
  );
}

function SeriesProgress({ x }: { x: Series }) {
  const { s, C } = useUI();
  const pct = Math.round(x.progress * 100);
  return (
    <View>
      <Text style={s.cardTitle}>{x.name}</Text>
      <Text style={[s.small, { color: C.accent, fontWeight: '700' }]}>
        {x.ownedCount} / {x.total}{x.totalKnown ? '' : '+'} volumi • {x.totalKnown ? `${pct}% ${x.complete ? 'completata' : 'completato'}` : 'totale non noto: completezza non verificabile'}
      </Text>
      <View style={[s.meter, { height: 8 }]}><View style={[s.meterFill, { height: 8, width: `${pct}%` }]} /></View>
    </View>
  );
}

/* ---------------- Libreria ---------------- */

type View4 = 'griglia' | 'elenco' | 'serie' | 'scaffali';
const VIEWS: { k: View4; label: string }[] = [{ k: 'griglia', label: 'Griglia' }, { k: 'elenco', label: 'Elenco' }, { k: 'serie', label: 'Serie' }, { k: 'scaffali', label: 'Scaffali' }];

function Library({ items, initialQuery, initialView, initialSeriesFilter, navKey, onExport, onOpen, onOpenSeries, navSpace }: {
  items: LibraryItem[]; initialQuery?: string; onOpen: (i: LibraryItem) => void; onOpenSeries: (key: string) => void;
  /** R04: vista e filtro di partenza (collegamenti della Home); navKey cambia a ogni nuovo collegamento. */
  initialView?: View4; initialSeriesFilter?: SeriesFilter; navKey?: number;
  /** R04: esportazione JSON (collezione + Wishlist in sezioni separate), preparata dall'app. */
  onExport?: () => void;
  /** Ingombro reale della barra flottante (R03: la Libreria usa la stessa barra della Home). */
  navSpace?: number;
}) {
  // P000-C07-R03 Library Glass: stessa struttura, stesse viste e stessi filtri; cambia solo il materiale (Champagne Crystal).
  const { t } = useGlass();
  const tx = useGlassText();
  const ty = useType();
  const insets = useInsets();
  const { width } = useWindowDimensions();
  const L = LIBRARY_LAYOUT;
  const [q, setQ] = useState(initialQuery ?? '');
  const [view, setView] = useState<View4>(initialView ?? 'griglia');
  const [seriesFilter, setSeriesFilter] = useState<SeriesFilter | undefined>(initialSeriesFilter);
  useEffect(() => { if (navKey === undefined) return; setView(initialView ?? 'griglia'); setSeriesFilter(initialSeriesFilter); }, [navKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState<ItemKind | undefined>();
  const [read, setRead] = useState<ReadStatus | undefined>();
  const [cond, setCond] = useState<Condition | undefined>();
  const [showFilters, setShowFilters] = useState(false);
  useEffect(() => { if (initialQuery !== undefined) setQ(initialQuery); }, [initialQuery]);

  const usedKinds = useMemo(() => KINDS.filter(k => items.some(i => i.kind === k.k)), [items]);
  const shown = useMemo(() => items
    .filter(i => (!kind || i.kind === kind) && (!read || i.readStatus === read) && (!cond || i.condition === cond) && matches(i, q))
    .sort((a, b) => (a.series ?? a.title).localeCompare(b.series ?? b.title) || (a.issueNumber ?? 0) - (b.issueNumber ?? 0)), [items, kind, read, cond, q]);
  const allSeries = useMemo(() => buildSeries(shown), [shown]);
  const series = useMemo(() => allSeries.filter(x => !seriesFilter || (seriesFilter === 'complete' ? x.complete : !x.complete)), [allSeries, seriesFilter]);

  const exportJson = onExport ?? (() => Share.share({ message: JSON.stringify(items, null, 2), title: 'Libreria digitale' }).catch(() => undefined));
  const cols = width > 700 ? 5 : 3;
  const cw = Math.floor((width - L.screen * 2 - (cols - 1) * L.gridGap) / cols);
  const filtersOn = [kind, read, cond].filter(Boolean).length;
  const meta = { ...ty.meta, ...tx.soft };
  const M = TYPE.meta.maxScale;
  const coverShadow = { boxShadow: `0px 3px 8px ${t.dark ? 'rgba(0,0,0,0.35)' : 'rgba(32,33,36,0.18)'}`, borderRadius: 5 };
  const bottomSpace = (navSpace ?? navFootprint(insets.bottom)) + L.scrollEnd;

  const header = (
    <View style={{ paddingTop: insets.top + L.headerTop }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: L.screen, paddingBottom: L.headerBottom }}>
        <TextGuard wall style={{ flexShrink: 1 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TYPE.pageTitle.maxScale} style={{ ...ty.pageTitle, ...tx.wallInk, position: 'relative' }}>Libreria</Text>
        </TextGuard>
        <SectionLink label="Esporta" onPress={exportJson} />
      </View>
      <GlassSearch value={q} onChange={setQ} placeholder="Cerca titolo, autore, editore, collana, ISBN…" />
      {/* Un solo pannello Crystal Balanced per viste e filtri: una sfocatura per tutto il blocco. */}
      <GlassPanel style={{ marginHorizontal: L.screen, marginTop: L.blockGap, paddingVertical: SPACE.s }}>
        <GlassChips label="Vista" value={view} options={VIEWS} onChange={v => v && setView(v)} />
        {view === 'serie' && <GlassChips label="Serie" value={seriesFilter} options={[{ k: 'complete' as const, label: 'Complete' }, { k: 'da_completare' as const, label: 'Da completare' }]} allowClear onChange={setSeriesFilter} />}
        <GlassChips label="Tipologia" value={kind} options={usedKinds.length ? usedKinds : KINDS} allowClear onChange={setKind} />
        <Pressable onPress={() => setShowFilters(f => !f)} accessibilityRole="button" accessibilityState={{ expanded: showFilters }} aria-expanded={showFilters}
          style={({ pressed }) => ({ minHeight: TOUCH_MIN, justifyContent: 'center', paddingHorizontal: L.panelPad, alignSelf: 'flex-start', opacity: pressed ? 0.6 : 1 })}>
          <Text maxFontSizeMultiplier={TYPE.link.maxScale} style={{ ...ty.link, ...tx.accent }}>{showFilters ? 'Nascondi filtri' : `Filtri${filtersOn ? ` (${filtersOn})` : ''}: lettura, condizioni`}</Text>
        </Pressable>
        {showFilters && (
          <>
            <GlassChips label="Lettura" value={read} options={Object.entries(READ_LABEL).map(([k, label]) => ({ k: k as ReadStatus, label }))} allowClear onChange={setRead} />
            <GlassChips label="Condizioni" value={cond} options={Object.entries(CONDITION_LABEL).map(([k, label]) => ({ k: k as Condition, label }))} allowClear onChange={setCond} />
          </>
        )}
      </GlassPanel>
      <TextGuard wall style={{ alignSelf: 'flex-start', marginHorizontal: L.screen, marginTop: L.blockGap, marginBottom: L.blockGap }}>
        <Text maxFontSizeMultiplier={M} style={{ ...ty.meta, ...tx.wallInk, position: 'relative' }}>{shown.length} {shown.length === 1 ? 'volume' : 'volumi'}</Text>
      </TextGuard>
    </View>
  );
  const emptyBox = (text: string) => (
    <GlassPanel style={{ marginHorizontal: L.screen, padding: SPACE.xl }}>
      <Text maxFontSizeMultiplier={TYPE.body.maxScale} style={{ ...ty.body, ...tx.soft, textAlign: 'center' }}>{text}</Text>
    </GlassPanel>
  );
  const empty = emptyBox(items.length ? 'Nessun volume con questi filtri.' : 'La libreria è vuota. Tocca + per aggiungere un volume.');
  // Ogni card in vetro è una sfocatura: la lista monta solo poche schermate attorno a quella visibile (default RN: 21).
  const listProps = { ListHeaderComponent: header, contentContainerStyle: { paddingBottom: bottomSpace }, keyboardShouldPersistTaps: 'handled' as const,
    windowSize: 5, initialNumToRender: 12, maxToRenderPerBatch: 12, removeClippedSubviews: Platform.OS === 'android' };

  if (view === 'griglia') {
    // R03 v0.0.2 (R03-D3 approvato): stessa card della Home (VolumeCard), larga quanto la colonna.
    const coverW = cw - COVER_SUPPORT.inset * 2;
    return (
      <FlatList key={`g${cols}`} data={shown} numColumns={cols} keyExtractor={i => i.id} ListEmptyComponent={empty} {...listProps}
        columnWrapperStyle={{ gap: L.gridGap, paddingHorizontal: L.screen }} contentContainerStyle={{ paddingBottom: bottomSpace, gap: L.gridGap }}
        renderItem={({ item }) => (
          <Pressable onPress={() => onOpen(item)} style={{ width: cw }} accessibilityLabel={volumeLabel(item)}>
            <VolumeCard item={item} coverWidth={coverW} />
          </Pressable>
        )} />
    );
  }
  if (view === 'elenco') {
    return (
      <FlatList key="e" data={shown} keyExtractor={i => i.id} ListEmptyComponent={empty} {...listProps}
        ItemSeparatorComponent={() => <View style={{ height: L.rowGap }} />}
        renderItem={({ item }) => (
          <Pressable onPress={() => onOpen(item)} style={{ marginHorizontal: L.screen }} accessibilityLabel={volumeLabel(item)}>
            <GlassSeries style={{ flexDirection: 'row', gap: SPACE.m, alignItems: 'center', padding: SPACE.m }}>
              <View style={{ ...coverShadow, borderRadius: 4 }}><Cover item={item} width={44} radius={4} natural /></View>
              <TextGuard style={{ flex: 1 }}>
                <Text numberOfLines={2} maxFontSizeMultiplier={TYPE.seriesTitle.maxScale} style={{ ...ty.seriesTitle, ...tx.ink }}>{item.title}{item.issueNumber != null && !/\d\s*$/.test(item.title) ? ` n. ${item.issueNumber}` : ''}</Text>
                <Text numberOfLines={1} maxFontSizeMultiplier={M} style={{ ...meta, marginTop: 2 }}>{[kindLabel(item.kind), authorNames(item).slice(0, 2).join(', '), item.publisher].filter(Boolean).join(' · ')}</Text>
                <Text maxFontSizeMultiplier={M} style={{ ...meta, marginTop: 2 }}>Scheda {dnaCompleteness(item)}%{item.location ? ` · ${item.location}` : ''}</Text>
              </TextGuard>
            </GlassSeries>
          </Pressable>
        )} />
    );
  }
  if (view === 'serie') {
    return (
      <FlatList key="s" data={series} keyExtractor={x => x.key} {...listProps}
        ListEmptyComponent={emptyBox(seriesFilter && allSeries.length ? (seriesFilter === 'complete' ? 'Nessuna serie completa con totale noto.' : 'Nessuna serie da completare.') : 'Nessuna serie: compila "Serie" e "Numero" nelle schede.')}
        ItemSeparatorComponent={() => <View style={{ height: L.rowGap }} />}
        renderItem={({ item: x }) => {
          const pct = Math.round(x.progress * 100);
          return (
            <Pressable onPress={() => onOpenSeries(x.key)} style={{ marginHorizontal: L.screen }} accessibilityLabel={`Serie ${x.name}, ${x.ownedCount} di ${x.total} volumi`}>
              <GlassSeries style={{ padding: SPACE.l }}>
                <TextGuard>
                  <Text numberOfLines={1} maxFontSizeMultiplier={TYPE.seriesTitle.maxScale} style={{ ...ty.seriesTitle, ...tx.ink }}>{x.name}</Text>
                  <Text maxFontSizeMultiplier={TYPE.link.maxScale} style={{ ...ty.link, ...tx.accent, marginTop: 4 }}>
                    {x.ownedCount} / {x.total}{x.totalKnown ? '' : '+'} volumi · {x.totalKnown ? `${pct}% ${x.complete ? 'completata' : 'completato'}` : 'totale non noto'}
                  </Text>
                </TextGuard>
                <View style={{ height: 4, backgroundColor: t.border, borderRadius: 2, overflow: 'hidden', marginTop: 8 }}>
                  <View style={{ height: 4, width: `${Math.max(pct, 2)}%`, backgroundColor: t.accent, borderRadius: 2 }} />
                </View>
              </GlassSeries>
            </Pressable>
          );
        }} />
    );
  }
  // Scaffali: dorsi colorati su ripiani, come una libreria fisica (invariati); i ripiani stanno in un unico pannello Crystal.
  const innerW = width - L.screen * 2 - SPACE.m * 2;
  const perShelf = Math.max(6, Math.floor((innerW + 3) / 33));
  const shelves: LibraryItem[][] = [];
  for (let i = 0; i < shown.length; i += perShelf) shelves.push(shown.slice(i, i + perShelf));
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }} keyboardShouldPersistTaps="handled">
      {header}
      {shown.length === 0 ? empty : (
        <GlassPanel style={{ marginHorizontal: L.screen, paddingHorizontal: SPACE.m, paddingTop: SPACE.m, paddingBottom: SPACE.s }}>
          {shelves.map((row, r) => (
            <View key={r}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, minHeight: 150 }}>
                {row.map(i => {
                  const h = 118 + ((i.pages ?? 200) % 5) * 7;
                  return (
                    <Pressable key={i.id} onPress={() => onOpen(i)} accessibilityLabel={volumeLabel(i)}
                      style={{ width: 30, height: h, borderRadius: 3, backgroundColor: coverColor((i.series || i.title).toUpperCase()), alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                      <Text numberOfLines={1} style={{ color: '#fff', fontSize: 10, fontWeight: '700', width: h - 16, textAlign: 'center', transform: [{ rotate: '-90deg' }] }}>
                        {i.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              <View style={{ height: 6, borderRadius: 3, backgroundColor: t.accent, opacity: 0.85, marginBottom: SPACE.m, boxShadow: `0px 2px 4px ${t.dark ? 'rgba(0,0,0,0.4)' : 'rgba(32,33,36,0.2)'}` }} />
            </View>
          ))}
        </GlassPanel>
      )}
    </ScrollView>
  );
}

/* ---------------- Serie (dettaglio) ---------------- */

/** C07-R04 · Riquadro di un numero della serie: colore semantico + icona (check, cuore, più), leggibile anche senza colore. */
function NumberCell({ n, state, selected, badge, onPress }: { n: number; state: SemanticState; selected: boolean; badge?: string; onPress: () => void }) {
  const { C } = useUI();
  const pair = semanticPair(C.dark, state);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} aria-selected={selected}
      accessibilityLabel={`Numero ${n}, ${SEMANTIC_LABEL[state].toLowerCase()}${badge ? `, ${badge}` : ''}${selected ? ', selezionato' : ''}`}
      style={{ width: 52, minHeight: 56, borderRadius: 10, borderWidth: selected ? 2.5 : 1, borderColor: selected ? C.ink : pair.text + '55', backgroundColor: pair.surface, alignItems: 'center', justifyContent: 'center', paddingVertical: 4 }}>
      <Text style={{ fontSize: 17, fontWeight: '700', color: pair.text }}>{n}</Text>
      <StateIcon name={SEMANTIC_ICON[state]} color={pair.text} size={12} />
      {badge ? <Text style={{ fontSize: 10, fontWeight: '700', color: pair.text }}>{badge}</Text> : null}
    </Pressable>
  );
}

function SeriesScreen({ items, wishes, seriesKey, onOpen, onBack, onAdd, onAddWishes, onOpenWish }: {
  items: LibraryItem[]; wishes: WishlistItem[]; seriesKey?: string; onOpen: (i: LibraryItem) => void; onBack: () => void; onAdd: () => void;
  /** Aggiunge alla Wishlist i numeri scelti (mai in automatico). */
  onAddWishes: (key: string, numbers: number[]) => Promise<{ added: number; skipped: number } | null>;
  onOpenWish: (id: string) => void;
}) {
  const { s, C } = useUI();
  const all = useMemo(() => buildSeries(items), [items]);
  const [picked, setPicked] = useState<number | null>(null);
  const [multi, setMulti] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const [confirmAll, setConfirmAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setPicked(null); setMulti(false); setChosen([]); setConfirmAll(false); setMsg(null); }, [seriesKey]);
  // La chiave può essere quella di un nome lungo unito alla serie con il nome breve: si cerca anche tra i volumi.
  const x = all.find(a => a.key === seriesKey) ?? all.find(a => a.items.some(i => { const n = seriesName(i); return n !== null && normSeries(n) === seriesKey; }));
  const myWishes = useMemo(() => (x ? wishesOfSeries(x, wishes) : []), [x, wishes]);

  if (!x) {
    return (
      <ScrollView contentContainerStyle={{ paddingBottom: 28 }}>
        <Pressable onPress={onBack} style={s.linkBtn}><Text style={s.linkText}>‹ Indietro</Text></Pressable>
        <Text style={s.empty}>Serie non trovata: potrebbe essere stata rinominata o non avere più volumi.</Text>
      </ScrollView>
    );
  }
  const wishedByNum = new Map<number, WishlistItem[]>();
  for (const w of myWishes) if (w.issueNumber != null) wishedByNum.set(w.issueNumber, [...(wishedByNum.get(w.issueNumber) ?? []), w]);
  const nums = Array.from({ length: Math.max(x.total, 1) }, (_, k) => k + 1);
  const copies = picked != null ? x.owned.get(picked) ?? [] : [];
  const pickedWishes = picked != null ? wishedByNum.get(picked) ?? [] : [];
  const stateOf = (n: number): SemanticState => (x.owned.has(n) ? 'owned' : wishedByNum.has(n) ? 'wished' : 'missing');
  const addable = addableMissing(x, wishes);
  const add = async (numbers: number[]) => {
    if (busy || !numbers.length) return;
    setBusy(true);
    const r = await onAddWishes(x.key, numbers);
    setBusy(false);
    if (!r) { setMsg('Wishlist non aggiornata: salvataggio non riuscito. Nessun desiderio è stato aggiunto.'); return; }
    setMsg(`${r.added} ${r.added === 1 ? 'desiderio aggiunto' : 'desideri aggiunti'}${r.skipped ? ` (${r.skipped} già presenti)` : ''}.`);
    setChosen([]); setMulti(false); setConfirmAll(false);
  };
  const tap = (n: number) => {
    if (multi) { if (stateOf(n) === 'missing') setChosen(c => (c.includes(n) ? c.filter(k => k !== n) : [...c, n].sort((a, b) => a - b))); return; }
    setPicked(picked === n ? null : n);
  };
  const badge = (n: number) => {
    const list = x.owned.get(n);
    if (x.toVerify.includes(n)) return 'verifica';
    if (x.duplicates.includes(n) && list) return `×${list.length}`;
    if (x.variants.includes(n)) return 'variant';
    return undefined;
  };
  const listNums = (l: number[]) => (l.length ? l.join(', ') : 'nessuno');
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 28 }}>
      <Pressable onPress={onBack} style={s.linkBtn} accessibilityLabel="Indietro"><Text style={s.linkText}>‹ Indietro</Text></Pressable>
      <View style={[s.card, { marginTop: 0 }]}>
        <Text style={s.eyebrow}>{kindLabel(x.kind).toUpperCase()}{x.publisher ? ` / ${x.publisher.toUpperCase()}` : ''}</Text>
        <Text style={[s.h1, { fontSize: 26, marginTop: 4 }]}>{x.name}</Text>
        <SeriesProgress x={{ ...x, name: '' }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 }}>
          {nums.map(n => <NumberCell key={n} n={n} state={stateOf(n)} badge={badge(n)} selected={multi ? chosen.includes(n) : picked === n} onPress={() => tap(n)} />)}
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>
          {(['owned', 'wished', 'missing'] as SemanticState[]).map(st => (
            <View key={st} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <StateIcon name={SEMANTIC_ICON[st]} color={semanticPair(C.dark, st).text} size={12} />
              <Text style={s.small}>{SEMANTIC_LABEL[st]}</Text>
            </View>
          ))}
          <Text style={s.small}>×2 doppione · variant · verifica</Text>
        </View>
        {!x.totalKnown && <Text style={[s.small, { marginTop: 6 }]}>Totale non noto: la serie non risulta completa anche senza lacune. Per vedere i volumi dopo l'ultimo, compila "Su un totale di" in una scheda della serie.</Text>}

        {/* R04 §7: aggiunta esplicita dei mancanti, singola, multipla o totale (con conferma e numeri elencati). */}
        <View style={{ marginTop: 14, gap: 8 }}>
          {multi ? (
            <>
              <Text style={s.small}>Tocca i numeri mancanti da desiderare. Scelti: {listNums(chosen)}</Text>
              <View style={[s.rowBtns, { flexWrap: 'wrap' }]}>
                <Pressable style={[s.btn, s.btnGhost]} onPress={() => { setMulti(false); setChosen([]); }}><Text style={s.btnGhostText}>Annulla</Text></Pressable>
                <Pressable style={[s.btn, !chosen.length && { opacity: 0.5 }]} disabled={!chosen.length || busy} onPress={() => add(chosen)}><Text style={s.btnText}>Aggiungi {chosen.length || ''} alla Wishlist</Text></Pressable>
              </View>
            </>
          ) : addable.numbers.length ? (
            <View style={[s.rowBtns, { flexWrap: 'wrap' }]}>
              <Pressable style={[s.btn, s.btnGhost]} onPress={() => { setMulti(true); setPicked(null); setConfirmAll(false); }}><Text style={s.btnGhostText}>Scegli i mancanti</Text></Pressable>
              <Pressable style={[s.btn, s.btnGhost]} onPress={() => setConfirmAll(true)}><Text style={s.btnGhostText}>Tutti i mancanti ({addable.numbers.length})</Text></Pressable>
            </View>
          ) : null}
          {confirmAll && (
            <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, gap: 6 }} accessibilityLiveRegion="polite">
              <Text style={s.cardTitle}>Aggiungere {addable.numbers.length} desideri?</Text>
              <Text style={s.body16}>Numeri: {listNums(addable.numbers)}</Text>
              {addable.warning ? <Text style={[s.small, { color: C.danger }]}>{addable.warning}</Text> : null}
              <Text style={s.small}>I desideri non entrano nelle statistiche né nel completamento della collezione.</Text>
              <View style={[s.rowBtns, { flexWrap: 'wrap' }]}>
                <Pressable style={[s.btn, s.btnGhost]} onPress={() => setConfirmAll(false)}><Text style={s.btnGhostText}>Annulla</Text></Pressable>
                <Pressable style={s.btn} disabled={busy} onPress={() => add(addable.numbers)}><Text style={s.btnText}>Conferma</Text></Pressable>
              </View>
            </View>
          )}
          {msg ? <Text style={s.info} onPress={() => setMsg(null)}>{msg}</Text> : null}
        </View>
      </View>

      {picked != null && !multi && (
        <View style={s.card}>
          {copies.length ? copies.map(c => (
            <Pressable key={c.id} onPress={() => onOpen(c)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 8 }}>
              <Cover item={c} width={44} radius={4} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>{c.title}</Text>
                <Text style={s.rowSub}>{[identityLabel(c), c.condition ? CONDITION_LABEL[c.condition] : null].filter(Boolean).join(' · ')}</Text>
              </View>
            </Pressable>
          )) : null}
          {pickedWishes.map(w => (
            <Pressable key={w.id} onPress={() => onOpenWish(w.id)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', marginBottom: 8 }} accessibilityLabel={`Desiderio: ${w.title}, apri nella Wishlist`}>
              <StateIcon name="heart" color={semanticPair(C.dark, 'wished').text} size={18} />
              <View style={{ flex: 1 }}>
                <Text style={s.rowTitle}>Desiderato · {identityLabel(w)}</Text>
                <Text style={s.rowSub}>Apri nella Wishlist</Text>
              </View>
            </Pressable>
          ))}
          {!copies.length && !pickedWishes.length ? (
            <>
              <Text style={s.cardTitle}>Numero {picked}: mancante</Text>
              <View style={[s.rowBtns, { flexWrap: 'wrap' }]}>
                <Pressable style={[s.btn, s.btnGhost]} onPress={onAdd}><Text style={s.btnGhostText}>Scansiona</Text></Pressable>
                <Pressable style={s.btn} disabled={busy} onPress={() => add([picked])}><Text style={s.btnText}>Aggiungi alla Wishlist</Text></Pressable>
              </View>
            </>
          ) : null}
        </View>
      )}

      <View style={s.card}>
        <Text style={s.cardTitle}>Controllo della raccolta</Text>
        <Text style={s.body16}>Posseduti: {x.ownedCount}{x.total ? ` su ${x.total}${x.totalKnown ? '' : '+'}` : ''}</Text>
        <Text style={s.body16}>Desiderati: {listNums([...wishedByNum.keys()].sort((a, b) => a - b))}</Text>
        <Text style={s.body16}>Altri mancanti: {listNums(x.missing.filter(n => !wishedByNum.has(n)))}</Text>
        <Text style={s.body16}>Doppioni: {listNums(x.duplicates)}{x.unverifiedDuplicates.length ? ` (identità non verificata: ${x.unverifiedDuplicates.join(', ')})` : ''}</Text>
        <Text style={s.body16}>Variant: {listNums(x.variants)}</Text>
        {x.toVerify.length ? <Text style={s.body16}>Da verificare: {listNums(x.toVerify)} (stesso codice, descrizioni variant diverse)</Text> : null}
      </View>
    </ScrollView>
  );
}

/* ---------------- Scheda volume ---------------- */

function VolumeDetail({ item, onEdit, onAcquire, onManagePhotos, onBack, onOpenSeries }: {
  item: LibraryItem; onEdit: () => void; onAcquire: () => void; onManagePhotos: () => void; onBack: () => void; onOpenSeries: (key: string) => void;
}) {
  const { s, C } = useUI();
  const insets = useInsets();
  const [tab, setTab] = useState<'dettagli' | 'edizione' | 'trama' | 'note'>('dettagli');
  const [menu, setMenu] = useState(false);
  const authors = authorNames(item);
  const { pct, missing } = completeness(item);
  const serie = seriesName(item);
  const kv = (k: string, v?: string | number | null, id: string = k, copy = false) => (v === undefined || v === null || v === '' ? null : (
    <View key={id} style={s.kv}><Text style={s.kvKey}>{k}</Text><Text selectable={copy} style={s.kvVal}>{String(v)}</Text></View>
  ));
  const people = item.contributors ?? [];
  const roleLabel = (r: string) => (r === 'autore' ? 'Autore' : r === 'autore_originale' ? 'Opera originale' : r.charAt(0).toUpperCase() + r.slice(1));
  const quick: [string, string | undefined, string][] = [
    ['Formato', item.binding ? BINDING_LABEL[item.binding] : undefined, 'Da definire'],
    ['Condizioni', item.condition ? CONDITION_LABEL[item.condition] : undefined, 'Non valutate'],
    ['Lettura', item.readStatus ? READ_LABEL[item.readStatus] : undefined, 'Non impostata'],
  ];
  const TABS4 = [{ k: 'dettagli' as const, label: 'Dettagli' }, { k: 'edizione' as const, label: 'Edizione' }, { k: 'trama' as const, label: 'Trama' }, { k: 'note' as const, label: 'Note' }];
  const MENU: { label: string; sub: string; go: () => void }[] = [
    { label: 'Acquisizione fotografica', sub: 'Completa automaticamente i dati', go: onAcquire },
    { label: 'Modifica manuale', sub: 'Inserisci o correggi le informazioni', go: onEdit },
    { label: 'Gestisci fotografie', sub: 'Visualizza o sostituisci le immagini', go: onManagePhotos },
  ];
  return (
    <>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Pressable onPress={onBack} style={[s.linkBtn, { paddingHorizontal: 16 }]} accessibilityLabel="Indietro"><Text style={[s.linkText, { fontSize: 22 }]}>‹</Text></Pressable>
          <Pressable onPress={() => setMenu(true)} style={[s.linkBtn, { paddingHorizontal: 16 }]}><Text style={s.linkText}>Modifica</Text></Pressable>
        </View>

        <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 16 }}>
          <Cover item={item} width={116} />
          <View style={{ flex: 1 }}>
            <Text style={s.eyebrow}>{kindLabel(item.kind).toUpperCase()}</Text>
            <Text style={[s.h1, { fontSize: 23, marginTop: 4 }]}>{item.series && item.issueNumber != null ? item.series : item.title}</Text>
            {item.subtitle?.trim() ? <Text numberOfLines={2} style={{ color: C.ink, fontSize: 15, fontStyle: 'italic', marginTop: 4 }}>{item.subtitle.trim()}</Text> : null}
            {item.issueNumber != null ? <Text style={{ color: C.accent, fontSize: 16, marginTop: 4 }}>Volume {item.issueNumber}</Text> : null}
            {authors.length ? <Text style={[s.small, { fontSize: 15, marginTop: 6 }]}>{authors.slice(0, 3).join(', ')}</Text> : null}
            <Text style={{ color: C.ok, fontWeight: '700', marginTop: 8 }}>In collezione</Text>
            {serie ? <Pressable onPress={() => onOpenSeries(normSeries(serie))} hitSlop={8} style={{ marginTop: 8 }}><Text style={s.linkText}>Vai alla serie ›</Text></Pressable> : null}
          </View>
        </View>

        <View style={{ paddingHorizontal: 16, marginTop: 16 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={s.small}>Completezza scheda</Text><Text style={[s.small, { color: C.ink, fontWeight: '700' }]}>{pct}%</Text>
          </View>
          <View style={[s.meter, { height: 3 }]}><View style={[s.meterFill, { height: 3, width: `${pct}%` }]} /></View>
          {missing.length ? <Text style={[s.small, { marginTop: 4 }]}>Manca: {missing.join(', ')}</Text> : null}
        </View>

        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 14 }}>
          {quick.map(([k, v, none]) => (
            <View key={k} style={s.stat}>
              <Text style={s.small}>{k}</Text>
              <Text style={{ color: v ? C.ink : C.soft, fontWeight: v ? '700' : '400', fontSize: 14 }}>{v ?? none}</Text>
            </View>
          ))}
        </View>

        <View style={s.tabBar} accessibilityRole="tablist">
          {TABS4.map(t => (
            <Pressable key={t.k} onPress={() => setTab(t.k)} style={[s.tabItem, tab === t.k && s.tabItemOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === t.k }}>
              <Text style={[s.tabItemText, tab === t.k && s.tabItemTextOn]}>{t.label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ paddingHorizontal: 16 }}>
          {tab === 'dettagli' && [
            kv('ISBN-13', item.isbn13, 'isbn', true), kv('ISBN-10', item.isbn10, 'isbn10', true), kv('ISSN', item.issn, 'issn', true),
            kv('Codice', !item.isbn13 && !item.issn && item.code ? `${item.code}${item.addon ? ` + ${item.addon}` : ''}` : undefined, 'code', true),
            kv('Titolo', item.series && item.issueNumber != null ? item.title : undefined), kv('Sottotitolo', item.subtitle), kv('Titolo originale', item.originalTitle),
            ...people.map((p, k) => kv(roleLabel(p.role).replace('_', ' '), p.name, `p${k}`)),
            kv('Editore', item.publisher), kv('Collana', item.imprint), kv('Generi', item.genres?.join(', ')), kv('Pagine', item.pages), kv('Lingua', item.language),
          ]}
          {tab === 'edizione' && [
            kv('Edizione', item.edition), kv('Prima edizione', item.isFirstEdition === undefined ? undefined : item.isFirstEdition ? 'Sì' : 'No'),
            kv('Stampa', item.printing ? (item.printing === 1 ? 'Prima stampa' : `Ristampa ${item.printing - 1}`) : undefined),
            kv('Variant', item.isVariant ? item.variantDescription || 'Sì' : undefined), kv('Canale', item.channel), kv('Colore', item.color?.replace(/_/g, ' ')),
            kv('Prezzo di copertina', item.price), kv('Uscita edizione', item.publishedDate), kv('Prima pubblicazione', item.firstPublishedDate),
            kv('Finito di stampare', item.printedDate), kv('Data di copertina', item.coverDate), kv('Dimensioni', item.dimensions),
          ]}
          {tab === 'trama' && (
            <View style={{ paddingVertical: 14 }}>
              <Text style={s.label}>Sinossi ufficiale</Text>
              <Text style={[s.body16, !item.plot && { color: C.soft }]}>{item.plot || 'Non disponibile. Si può leggere dal retro con "Modifica › Acquisizione fotografica".'}</Text>
            </View>
          )}
          {tab === 'note' && (
            <View style={{ paddingVertical: 14 }}>
              <Text style={s.label}>Note personali</Text>
              <Text style={[s.body16, !item.notes && { color: C.soft }]}>{item.notes || 'Nessuna nota.'}</Text>
            </View>
          )}
          {(tab === 'dettagli' || tab === 'edizione') && <Text style={[s.small, { paddingVertical: 10 }]}>Sono mostrati solo i campi compilati.</Text>}
        </View>

        <Text style={s.sectionLabel}>La mia copia</Text>
        <View style={{ paddingHorizontal: 16 }}>
          <View style={s.kv}><Text style={s.kvKey}>Acquisto</Text><Text style={[s.kvVal, !item.purchasePrice && { color: C.soft, fontWeight: '400' }]}>
            {item.purchasePrice ? [formatEuro(euro(item.purchasePrice)), item.purchaseDate, item.purchaseSource].filter(Boolean).join(' · ') : 'Non registrato'}</Text></View>
          <View style={s.kv}><Text style={s.kvKey}>Valore stimato</Text><Text style={[s.kvVal, !item.estimatedValue && { color: C.soft, fontWeight: '400' }]}>
            {item.estimatedValue ? formatEuro(euro(item.estimatedValue)) : 'Non disponibile'}</Text></View>
          <View style={s.kv}><Text style={s.kvKey}>Posizione</Text><Text style={[s.kvVal, !item.location && { color: C.soft, fontWeight: '400' }]}>{item.location || 'Non indicata'}</Text></View>
          {item.rating ? <View style={s.kv}><Text style={s.kvKey}>Voto</Text><Text style={[s.kvVal, { color: C.accent }]}>{'★'.repeat(item.rating)}</Text></View> : null}
        </View>
      </ScrollView>

      <Modal visible={menu} transparent animationType="slide" onRequestClose={() => setMenu(false)} statusBarTranslucent>
        <Pressable style={s.sheetBg} onPress={() => setMenu(false)}>
          <Pressable style={[s.sheet, { paddingBottom: 16 + insets.bottom }]} onPress={() => undefined}>
            <View style={s.sheetHandle} />
            <Text style={[s.h2, { marginBottom: 6 }]}>Modifica</Text>
            {MENU.map((m, i) => (
              <Pressable key={m.label} onPress={() => { setMenu(false); m.go(); }} style={[s.sheetItem, i === MENU.length - 1 && { borderBottomWidth: 0 }]}>
                <Text style={{ color: C.ink, fontSize: 16, fontWeight: '700' }}>{m.label}</Text>
                <Text style={s.small}>{m.sub}</Text>
              </Pressable>
            ))}
            <Pressable onPress={() => setMenu(false)} style={{ paddingVertical: 14, alignItems: 'center' }}><Text style={s.linkText}>Annulla</Text></Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

/* Profilo e impostazioni: src/profile.tsx (P000-C07). */

/** Logo EX LIBRIS nell'header della Home: proporzioni originali, altezza contenuta; se non carica resta il nome scritto. */
function BrandLogo({ color }: { color: string }) {
  const ty = useType();
  const [failed, setFailed] = useState(false);
  const ratio = LOGO.width && LOGO.height ? LOGO.width / LOGO.height : 0;
  if (failed || !ratio) return <Text maxFontSizeMultiplier={TYPE.pageTitle.maxScale} style={{ ...ty.pageTitle, color }} accessibilityRole="header">{BRAND_NAME}</Text>;
  return (
    <Image source={logoSource()} onError={() => setFailed(true)} resizeMode="contain" accessibilityRole="header" accessibilityLabel={BRAND_NAME}
      style={{ height: LOGO.headerHeight, width: LOGO.headerHeight * ratio, maxWidth: '70%' }} />
  );
}

/* ===== src/wishlistUI.tsx ===== */
// P000-C07-R04 · Wishlist System: schermata Wishlist (Champagne Crystal), dettaglio, inserimento manuale e ricerca,
// scelta dopo la scansione (quattro scenari) e verifica dell'identità prima del trasferimento in Libreria.














const kindName = (k: ItemKind) => KINDS.find(x => x.k === k)?.label ?? k;
const SOURCE_NAME: Record<string, string> = { google_books: 'Google Books', open_library: 'Open Library', openbd: 'openBD', archivio_comune: 'Archivio comune', serie_memorizzata: 'Serie memorizzata', ai_copertina: 'AI (copertina)', ai_colophon: 'AI (crediti)', manuale: 'Inserimento manuale' };
const wishNumberLine = (w: WishlistItem) => [w.issueNumber != null ? `Vol. ${w.issueNumber}` : null, kindName(w.kind)].filter(Boolean).join(' · ');

/** Etichetta di stato con colore semantico e icona (leggibile anche senza colore). */
function SemanticPill({ state, label, dark }: { state: SemanticState; label?: string; dark: boolean }) {
  const pair = semanticPair(dark, state);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: pair.surface, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 }}>
      <StateIcon name={SEMANTIC_ICON[state]} color={pair.text} size={11} />
      <Text style={{ color: pair.text, fontSize: 12, lineHeight: 16, fontWeight: '700' }}>{label ?? SEMANTIC_LABEL[state]}</Text>
    </View>
  );
}

/* ---------------- Schermata Wishlist ---------------- */

type WishlistStatus = { state: 'loading' } | { state: 'ok' } | { state: 'error'; message: string };
type WishView = 'volumi' | 'serie';

function WishlistScreen({ wishes, items, status, onOpenWish, onAdd, onOpenSeries, navSpace }: {
  wishes: WishlistItem[]; items: LibraryItem[]; status: WishlistStatus;
  onOpenWish: (id: string) => void; onAdd: () => void; onOpenSeries: (key: string) => void; navSpace?: number;
}) {
  const { t } = useGlass();
  const tx = useGlassText();
  const ty = useType();
  const insets = useInsets();
  const L = LIBRARY_LAYOUT;
  const [q, setQ] = useState('');
  const [view, setView] = useState<WishView>('volumi');
  const pending = useMemo(() => linkedWishIds(items), [items]);
  const collectionSeries = useMemo(() => buildSeries(items), [items]);
  const shown = useMemo(() => wishes.filter(w => wishMatchesQuery(w, q))
    .sort((a, b) => (a.series ?? a.title).localeCompare(b.series ?? b.title) || (a.issueNumber ?? 0) - (b.issueNumber ?? 0)), [wishes, q]);
  const grouped = useMemo(() => buildWishSeries(shown, collectionSeries), [shown, collectionSeries]);
  const allGroups = useMemo(() => buildWishSeries(wishes, collectionSeries), [wishes, collectionSeries]);
  const meta = { ...ty.meta, ...tx.soft };
  const M = TYPE.meta.maxScale;
  const coverShadow = { boxShadow: `0px 3px 8px ${t.dark ? 'rgba(0,0,0,0.35)' : 'rgba(32,33,36,0.18)'}`, borderRadius: 5 };
  const bottomSpace = (navSpace ?? navFootprint(insets.bottom)) + L.scrollEnd;
  const summary = `${wishes.length} ${wishes.length === 1 ? 'volume desiderato' : 'volumi desiderati'} · ${allGroups.groups.length} ${allGroups.groups.length === 1 ? 'serie di interesse' : 'serie di interesse'}`;

  const header = (
    <View style={{ paddingTop: insets.top + L.headerTop }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: L.screen, paddingBottom: L.headerBottom }}>
        <TextGuard wall style={{ flexShrink: 1 }}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={TYPE.pageTitle.maxScale} style={{ ...ty.pageTitle, ...tx.wallInk, position: 'relative' }}>Wishlist</Text>
        </TextGuard>
        <SectionLink label="Aggiungi" onPress={onAdd} />
      </View>
      <GlassSearch value={q} onChange={setQ} placeholder="Cerca nei desideri: titolo, serie, autore, codice…" />
      <GlassPanel style={{ marginHorizontal: L.screen, marginTop: L.blockGap, paddingVertical: SPACE.s }}>
        <GlassChips label="Vista" value={view} options={[{ k: 'volumi' as const, label: 'Volumi' }, { k: 'serie' as const, label: 'Serie' }]} onChange={v => v && setView(v)} />
        <View style={{ paddingHorizontal: L.panelPad, paddingVertical: SPACE.xs, gap: SPACE.xs }}>
          <Text maxFontSizeMultiplier={M} style={{ ...ty.meta, ...tx.ink }}>{summary}</Text>
          <Text maxFontSizeMultiplier={M} style={meta}>I desideri non entrano nelle statistiche, nel valore né nel completamento della collezione.</Text>
        </View>
      </GlassPanel>
      {status.state === 'error' ? (
        <GlassPanel style={{ marginHorizontal: L.screen, marginTop: L.blockGap, padding: SPACE.m }}>
          <Text accessibilityRole="alert" maxFontSizeMultiplier={TYPE.body.maxScale} style={{ ...ty.body, ...tx.ink }}>{status.message}</Text>
        </GlassPanel>
      ) : null}
      <TextGuard wall style={{ alignSelf: 'flex-start', marginHorizontal: L.screen, marginTop: L.blockGap, marginBottom: L.blockGap }}>
        <Text maxFontSizeMultiplier={M} style={{ ...ty.meta, ...tx.wallInk, position: 'relative' }}>
          {view === 'volumi' ? `${shown.length} ${shown.length === 1 ? 'desiderio' : 'desideri'}` : `${grouped.groups.length} serie${grouped.singles.length ? ` · ${grouped.singles.length} volumi singoli` : ''}`}
        </Text>
      </TextGuard>
    </View>
  );
  const box = (text: string, action?: { label: string; go: () => void }) => (
    <GlassPanel style={{ marginHorizontal: L.screen, padding: SPACE.xl, gap: SPACE.m, alignItems: 'center' }}>
      <Text maxFontSizeMultiplier={TYPE.body.maxScale} style={{ ...ty.body, ...tx.soft, textAlign: 'center' }}>{text}</Text>
      {action ? <SectionLink label={action.label} onPress={action.go} /> : null}
    </GlassPanel>
  );
  const empty = status.state === 'loading'
    ? <GlassPanel style={{ marginHorizontal: L.screen, padding: SPACE.xl }}><ActivityIndicator color={t.accent} accessibilityLabel="Caricamento della Wishlist" /></GlassPanel>
    : wishes.length
      ? box('Nessun desiderio corrisponde alla ricerca.')
      : box('La Wishlist è vuota. Aggiungi un desiderio dalla ricerca, a mano, dopo una scansione o dai numeri mancanti di una serie.', { label: 'Aggiungi un desiderio', go: onAdd });
  const listProps = { ListHeaderComponent: header, contentContainerStyle: { paddingBottom: bottomSpace }, keyboardShouldPersistTaps: 'handled' as const,
    windowSize: 5, initialNumToRender: 12, maxToRenderPerBatch: 12, removeClippedSubviews: Platform.OS === 'android', ItemSeparatorComponent: () => <View style={{ height: L.rowGap }} /> };

  const row = (w: WishlistItem) => (
    <Pressable onPress={() => onOpenWish(w.id)} style={{ marginHorizontal: L.screen }} accessibilityLabel={`${w.title}${w.issueNumber != null ? `, volume ${w.issueNumber}` : ''}, ${pending.has(w.id) ? 'acquisito, rimozione in sospeso' : 'desiderato'}`}>
      <GlassSeries style={{ flexDirection: 'row', gap: SPACE.m, alignItems: 'center', padding: SPACE.m }}>
        <View style={{ ...coverShadow, borderRadius: 4 }}><Cover item={w} width={44} radius={4} natural /></View>
        <TextGuard style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={2} maxFontSizeMultiplier={TYPE.seriesTitle.maxScale} style={{ ...ty.seriesTitle, ...tx.ink }}>{w.title}</Text>
          <Text numberOfLines={1} maxFontSizeMultiplier={M} style={meta}>{[wishNumberLine(w), authorNames(w as unknown as LibraryItem).slice(0, 2).join(', ')].filter(Boolean).join(' · ')}</Text>
          {w.variantKind === 'variant' || w.printing && w.printing > 1 ? <Text numberOfLines={1} maxFontSizeMultiplier={M} style={meta}>{identityLabel(w)}</Text> : null}
          <View style={{ marginTop: 4 }}>
            {pending.has(w.id) ? <SemanticPill dark={t.dark} state="owned" label="Acquisito · rimozione in sospeso" /> : <SemanticPill dark={t.dark} state="wished" />}
          </View>
        </TextGuard>
      </GlassSeries>
    </Pressable>
  );

  if (view === 'volumi') {
    return <FlatList key="wv" data={shown} keyExtractor={w => w.id} ListEmptyComponent={empty} {...listProps} renderItem={({ item }) => row(item)} />;
  }
  type SerieRow = { kind: 'serie'; g: (typeof grouped.groups)[number] } | { kind: 'singoli'; list: WishlistItem[] };
  const data: SerieRow[] = [...grouped.groups.map(g => ({ kind: 'serie' as const, g })), ...(grouped.singles.length ? [{ kind: 'singoli' as const, list: grouped.singles }] : [])];
  return (
    <FlatList key="ws" data={data} keyExtractor={r => (r.kind === 'serie' ? r.g.key : 'singoli')} ListEmptyComponent={empty} {...listProps}
      renderItem={({ item: r }) => {
        if (r.kind === 'singoli') return (
          <View style={{ marginHorizontal: L.screen }}>
            <GlassSeries style={{ padding: SPACE.l, gap: SPACE.s }}>
              <TextGuard><Text maxFontSizeMultiplier={TYPE.seriesTitle.maxScale} style={{ ...ty.seriesTitle, ...tx.ink }}>Volumi singoli</Text></TextGuard>
              {r.list.map(w => (
                <Pressable key={w.id} onPress={() => onOpenWish(w.id)} style={{ minHeight: TOUCH_MIN, justifyContent: 'center' }} accessibilityLabel={`${w.title}, desiderato`}>
                  <Text numberOfLines={1} maxFontSizeMultiplier={TYPE.link.maxScale} style={{ ...ty.link, ...tx.accent }}>{w.title}</Text>
                </Pressable>
              ))}
            </GlassSeries>
          </View>
        );
        const g = r.g;
        const wished = g.wishes.map(w => w.issueNumber).filter((x): x is number => x != null);
        return (
          <Pressable onPress={() => (g.owned ? onOpenSeries(g.owned.key) : onOpenWish(g.wishes[0].id))} style={{ marginHorizontal: L.screen }}
            accessibilityLabel={`Serie ${g.name}: ${g.wishes.length} desiderati${g.owned ? `, ${g.owned.ownedCount} posseduti` : ''}`}>
            <GlassSeries style={{ padding: SPACE.l, gap: SPACE.s }}>
              <TextGuard style={{ gap: 2 }}>
                <Text numberOfLines={1} maxFontSizeMultiplier={TYPE.seriesTitle.maxScale} style={{ ...ty.seriesTitle, ...tx.ink }}>{g.name}</Text>
                <Text maxFontSizeMultiplier={M} style={meta}>{g.owned ? `${g.owned.ownedCount} / ${g.owned.total}${g.owned.totalKnown ? '' : '+'} volumi in collezione` : 'Nessun volume in collezione'}</Text>
              </TextGuard>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <SemanticPill dark={t.dark} state="wished" label={`Desiderati: ${wished.length ? wished.join(', ') : g.wishes.length}`} />
                {g.owned ? <SemanticPill dark={t.dark} state="owned" label={`Posseduti: ${g.owned.ownedCount}`} /> : null}
                {g.otherMissing.length ? <SemanticPill dark={t.dark} state="missing" label={`Altri mancanti: ${g.otherMissing.length > 8 ? `${g.otherMissing.slice(0, 8).join(', ')}…` : g.otherMissing.join(', ')}`} /> : null}
              </View>
            </GlassSeries>
          </Pressable>
        );
      }} />
  );
}

/* ---------------- Dettaglio del desiderio ---------------- */

function WishDetail({ wish, items, onBack, onAcquire, onEdit, onRemove, onOpenSeries }: {
  wish: WishlistItem; items: LibraryItem[]; onBack: () => void; onAcquire: () => void; onEdit: () => void;
  onRemove: () => Promise<string | null>; onOpenSeries: (key: string) => void;
}) {
  const { s, C } = useUI();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const linkedCopy = items.find(i => i.fromWishId === wish.id);
  const series = useMemo(() => buildSeries(items), [items]);
  const sName = seriesName(wish);
  const owned = sName ? series.find(x => x.items.some(i => seriesName(i)?.toLowerCase() === sName.toLowerCase()) || x.name.toLowerCase() === sName.toLowerCase()) : undefined;
  const kv = (k: string, v?: string | number | null) => (v === undefined || v === null || v === '' ? null : (
    <View key={k} style={s.kv}><Text style={s.kvKey}>{k}</Text><Text selectable style={s.kvVal}>{String(v)}</Text></View>
  ));
  const remove = async () => {
    if (busy) return;
    setBusy(true); setErr(null);
    const e = await onRemove();
    setBusy(false);
    if (e) setErr(e);
  };
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <Pressable onPress={onBack} style={[s.linkBtn, { paddingHorizontal: 16 }]} accessibilityLabel="Indietro"><Text style={[s.linkText, { fontSize: 22 }]}>‹</Text></Pressable>
      <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 16 }}>
        <Cover item={wish} width={116} natural />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={s.eyebrow}>{kindName(wish.kind).toUpperCase()}</Text>
          <Text style={[s.h1, { fontSize: 23 }]}>{wish.title}</Text>
          {wish.subtitle ? <Text style={{ color: C.ink, fontSize: 15, fontStyle: 'italic' }}>{wish.subtitle}</Text> : null}
          {wish.issueNumber != null ? <Text style={{ color: C.accent, fontSize: 16 }}>Volume {wish.issueNumber}{wish.totalInSeries ? ` di ${wish.totalInSeries}` : ''}</Text> : null}
          {authorNames(wish as unknown as LibraryItem).length ? <Text style={[s.small, { fontSize: 15 }]}>{authorNames(wish as unknown as LibraryItem).slice(0, 3).join(', ')}</Text> : null}
          <View style={{ marginTop: 6 }}>
            {linkedCopy ? <SemanticPill dark={C.dark} state="owned" label="Acquisito · rimozione in sospeso" /> : <SemanticPill dark={C.dark} state="wished" />}
          </View>
          {owned ? <Pressable onPress={() => onOpenSeries(owned.key)} hitSlop={8} style={{ marginTop: 8 }}><Text style={s.linkText}>Vai alla serie ›</Text></Pressable> : null}
        </View>
      </View>

      {linkedCopy ? (
        <Text style={[s.info, { marginHorizontal: 16, marginTop: 14 }]}>
          Questo desiderio è già stato acquisito («{linkedCopy.title}» è in collezione). La rimozione non è stata salvata: verrà ritentata automaticamente all'avvio e al ritorno nell'app. Non può essere acquisito di nuovo.
        </Text>
      ) : null}

      <View style={{ paddingHorizontal: 16, marginTop: 12 }}>
        {[
          kv('Serie', wish.series), kv('Identità', identityLabel(wish)), kv('Edizione', wish.edition),
          kv('Codice', wish.code ? `${wish.code}${wish.addon ? ` + ${wish.addon}` : ''}${wish.codeVerified ? '' : ' (non verificato)'}` : 'Nessun codice: l\'edizione si verifica quando lo acquisisci'),
          kv('Editore', wish.publisher), kv('Collana', wish.imprint), kv('Lingua', wish.language),
          kv('Dati da', wish.dataSource ? `${SOURCE_NAME[wish.dataSource] ?? wish.dataSource}${wish.source === 'ricerca' ? ' (edizione e variant non verificate)' : ''}` : SOURCE_NAME.manuale),
          kv('Aggiunto il', new Date(wish.addedAt).toLocaleDateString('it-IT')),
        ]}
      </View>

      <View style={{ paddingHorizontal: 16, marginTop: 16, gap: 8 }}>
        <Pressable style={[s.btn, linkedCopy && { opacity: 0.45 }]} disabled={Boolean(linkedCopy)} onPress={onAcquire} accessibilityState={{ disabled: Boolean(linkedCopy) }}>
          <Text style={s.btnText}>Acquisisci</Text>
        </Pressable>
        <Pressable style={[s.btn, s.btnGhost]} onPress={onEdit}><Text style={s.btnGhostText}>Modifica il desiderio</Text></Pressable>
        {confirm ? (
          <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 12, gap: 8 }}>
            <Text style={s.cardTitle}>Rimuovere questo desiderio?</Text>
            <Text style={s.small}>La collezione non cambia.</Text>
            <View style={[s.rowBtns, { flexWrap: 'wrap' }]}>
              <Pressable style={[s.btn, s.btnGhost]} onPress={() => setConfirm(false)}><Text style={s.btnGhostText}>Annulla</Text></Pressable>
              <Pressable style={[s.btn, { backgroundColor: C.danger }]} disabled={busy} onPress={remove}><Text style={s.btnText}>Rimuovi</Text></Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={[s.btn, s.btnGhost]} onPress={() => setConfirm(true)}><Text style={[s.btnGhostText, { color: C.danger }]}>Rimuovi dalla Wishlist</Text></Pressable>
        )}
        {err ? <Text style={s.warn} accessibilityRole="alert">{err}</Text> : null}
      </View>
    </ScrollView>
  );
}

/* ---------------- Inserimento manuale e ricerca online ---------------- */

type VariantChoice = 'standard' | 'variant' | 'nd';

/**
 * Nuovo desiderio (o modifica). Inserimento manuale sempre disponibile, anche senza ISBN; ricerca facoltativa per titolo e autore
 * su Google Books e Open Library: i risultati precompilano il modulo ma edizione e variant restano da verificare.
 */
function WishForm({ initial, title = 'Nuovo desiderio', allowSearch = true, makeId, onSave, onCancel }: {
  initial?: WishlistItem; title?: string; allowSearch?: boolean; makeId: () => string;
  onSave: (w: WishlistItem) => Promise<string | null>; onCancel: () => void;
}) {
  const { s, C } = useUI();
  const now = () => new Date().toISOString();
  const [w, setW] = useState<WishlistItem>(initial ?? { id: makeId(), kind: 'manga', title: '', source: 'manuale', addedAt: now() });
  const [authors, setAuthors] = useState((initial?.contributors ?? []).map(c => c.name).join(', '));
  const [codeText, setCodeText] = useState(initial?.code ? `${initial.code}${initial.addon ? ` ${initial.addon}` : ''}` : '');
  const [variant, setVariant] = useState<VariantChoice>(initial?.variantKind ?? 'nd');
  const [err, setErr] = useState<string | null>(null);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  // Ricerca online
  const [qTitle, setQTitle] = useState('');
  const [qAuthor, setQAuthor] = useState('');
  const [searching, setSearching] = useState(false);
  const [found, setFound] = useState<LookupResult[] | null>(null);
  const [searchNote, setSearchNote] = useState<string | null>(null);

  const set = <K extends keyof WishlistItem>(k: K, v: WishlistItem[K]) => setW(cur => ({ ...cur, [k]: v }));
  const num = (v: string) => { const n = parseInt(v.replace(/\D/g, ''), 10); return Number.isFinite(n) && n > 0 ? n : undefined; };

  const search = async () => {
    if (searching || (!qTitle.trim() && !qAuthor.trim())) return;
    setSearching(true); setSearchNote(null); setFound(null);
    try {
      const r = await searchByText(qTitle, qAuthor);
      setFound(r.results);
      const notes = [
        r.offline ? 'Nessuna connessione: la ricerca online non è disponibile. Puoi inserire il desiderio a mano.' : '',
        r.rateLimited ? 'Il servizio ha risposto «troppe richieste» (HTTP 429): riprova tra qualche minuto.' : '',
        !r.offline ? r.errors.filter(e => !/429/.test(e)).join(' · ') : '',
        !r.results.length && !r.offline ? 'Nessun risultato. Prova con meno parole o inserisci il desiderio a mano.' : '',
      ].filter(Boolean);
      setSearchNote(notes.join('\n') || null);
    } catch (e) {
      setSearchNote(`Ricerca non riuscita: ${(e as Error).message}`);
    } finally { setSearching(false); }
  };

  const pick = (r: LookupResult) => {
    const base = wishFromLookup(r, w.id, w.addedAt, w.kind);
    setW(base);
    setAuthors((base.contributors ?? []).map(c => c.name).join(', '));
    setCodeText(base.code ?? '');
    setVariant('nd');
    setFound(null);
    setSearchNote('Dati della fonte inseriti nel modulo. Controlla edizione, numero e variant prima di salvare: la ricerca non li garantisce.');
  };

  const save = async () => {
    if (saving.current) return;
    setErr(null);
    if (!w.title.trim()) { setErr('Indica almeno il titolo.'); return; }
    const out: WishlistItem = { ...w, contributors: authors.split(',').map(n => n.trim()).filter(Boolean).map(name => ({ name, role: 'autore' as const })), updatedAt: initial ? now() : undefined };
    const raw = codeText.trim();
    if (raw) {
      const [main, add] = raw.split(/\s+/);
      const p = parseCode(main, add ? { addon: add } : undefined);
      if (p.category === 'INVALID') { setErr(`Codice non valido: ${p.note}`); return; }
      const changed = p.main !== w.code || (p.addon ?? '') !== (w.addon ?? '');
      Object.assign(out, { code: p.main, addon: p.addon, category: p.category, isbn13: p.isbn13 ?? (changed ? undefined : w.isbn13), isbn10: p.isbn10 ?? (changed ? undefined : w.isbn10), issn: p.issn,
        // Digitato o letto e con controllo superato: verificato. Arrivato da una ricerca e non modificato: resta non verificato.
        codeVerified: changed || w.source !== 'ricerca' ? true : w.codeVerified });
    } else {
      for (const k of ['code', 'addon', 'category', 'isbn13', 'isbn10', 'issn', 'codeVerified'] as const) delete out[k];
    }
    out.variantKind = variant === 'nd' ? undefined : variant as VariantKind;
    saving.current = true; setBusy(true);
    const e = await onSave(sanitizeWish(out));
    saving.current = false; setBusy(false);
    if (e) setErr(e);
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled">
        <View style={s.header}>
          <Pressable onPress={onCancel} style={s.linkBtn}><Text style={s.linkText}>Annulla</Text></Pressable>
          <Text style={s.h2}>{title}</Text>
          <Pressable onPress={save} style={s.linkBtn} disabled={busy}><Text style={s.linkText}>{busy ? 'Salvo…' : 'Salva'}</Text></Pressable>
        </View>

        {allowSearch && (
          <View style={s.card}>
            <Text style={s.cardTitle}>Cerca online per titolo e autore</Text>
            <Text style={s.small}>Google Books e Open Library. Il testo cercato viene inviato a questi servizi; nessun altro dato.</Text>
            <TextInput value={qTitle} onChangeText={setQTitle} placeholder="Titolo" placeholderTextColor={C.soft} style={[s.input, { marginHorizontal: 0 }]} accessibilityLabel="Titolo da cercare" returnKeyType="search" onSubmitEditing={search} />
            <TextInput value={qAuthor} onChangeText={setQAuthor} placeholder="Autore (facoltativo)" placeholderTextColor={C.soft} style={[s.input, { marginHorizontal: 0 }]} accessibilityLabel="Autore da cercare" returnKeyType="search" onSubmitEditing={search} />
            <Pressable style={[s.btn, searching && { opacity: 0.6 }]} onPress={search} disabled={searching}>{searching ? <ActivityIndicator color={C.onAccent} /> : <Text style={s.btnText}>Cerca</Text>}</Pressable>
            {searchNote ? <Text style={[s.small, { marginTop: 8 }]} accessibilityLiveRegion="polite">{searchNote}</Text> : null}
            {found?.map((r, k) => (
              <Pressable key={`${r.source}-${k}`} onPress={() => pick(r)} style={{ flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 8, borderTopWidth: k ? 1 : 0, borderColor: C.line }}
                accessibilityLabel={`${r.title}, ${SOURCE_NAME[r.source]}: usa questo risultato`}>
                <Cover item={{ title: r.title ?? '', coverUrl: r.coverUrl }} width={40} radius={3} natural />
                <View style={{ flex: 1 }}>
                  <Text style={s.rowTitle} numberOfLines={2}>{r.title}{r.subtitle ? `: ${r.subtitle}` : ''}</Text>
                  <Text style={s.rowSub} numberOfLines={2}>{[(r.contributors ?? []).map(c => c.name).slice(0, 2).join(', '), r.publisher, r.publishedDate ?? r.firstPublishedDate, r.isbn13 ? `ISBN ${r.isbn13}` : 'senza ISBN', SOURCE_NAME[r.source]].filter(Boolean).join(' · ')}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}

        <View style={s.card}>
          <Text style={s.cardTitle}>{allowSearch ? 'Oppure inserisci a mano' : 'Dati del desiderio'}</Text>
          <Text style={s.small}>Basta il titolo: codice, numero e variant aiutano a riconoscerlo quando lo trovi.</Text>
          <Field label="Titolo *" value={w.title} onChange={v => set('title', v)} />
          <Field label="Serie" value={w.series} onChange={v => set('series', v || undefined)} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Field label="Numero" value={w.issueNumber} onChange={v => set('issueNumber', num(v))} numeric /></View>
            <View style={{ flex: 1 }}><Field label="Su un totale di" value={w.totalInSeries} onChange={v => set('totalInSeries', num(v))} numeric /></View>
          </View>
          <Field label="Autori (separati da virgola)" value={authors} onChange={setAuthors} />
          <Field label="Editore" value={w.publisher} onChange={v => set('publisher', v || undefined)} />
          <Text style={s.label}>Tipologia</Text>
          <Chips value={w.kind} options={KINDS} onChange={k => k && set('kind', k)} />
          <Field label="Codice ISBN / EAN / UPC (supplemento dopo uno spazio)" value={codeText} onChange={setCodeText} placeholder="facoltativo" />
          <Text style={s.label}>Variant</Text>
          <Chips value={variant} options={[{ k: 'nd' as const, label: 'Non indicata' }, { k: 'standard' as const, label: 'Standard' }, { k: 'variant' as const, label: 'Variant' }]} onChange={v => v && setVariant(v)} />
          {variant === 'variant' ? <Field label="Descrizione della variant" value={w.variantLabel} onChange={v => set('variantLabel', v || undefined)} placeholder="es. Variant cover Lucca 2026" /> : null}
          <Field label="Edizione" value={w.edition} onChange={v => set('edition', v || undefined)} placeholder="facoltativo" />
          <Field label="Stampa n. (1 = prima stampa)" value={w.printing} onChange={v => set('printing', num(v))} numeric />
          {err ? <Text style={[s.warn, { marginHorizontal: 0 }]} accessibilityRole="alert">{err}</Text> : null}
          <Pressable style={[s.btn, busy && { opacity: 0.6 }]} onPress={save} disabled={busy}><Text style={s.btnText}>{busy ? 'Salvo…' : 'Salva nella Wishlist'}</Text></Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/* ---------------- Scelta dopo l'identificazione (quattro scenari) ---------------- */

interface ChoiceHandlers {
  onAddToLibrary: () => void;
  onAddToWishlist: () => void;
  onOpenCopy: (i: LibraryItem) => void;
  onAddCopy: (g: OwnedGroup) => void;
  onOtherVariant: () => void;
  onWishOtherVariant: (g: OwnedGroup) => void;
  onOpenWish: (w: WishlistItem) => void;
  onAcquireWish: (w: WishlistItem) => void;
  onEnterAddon?: () => void;
  onTreatAsNew: () => void;
  onCancel: () => void;
}

/**
 * A nuovo (miniatura, dati, due destinazioni) · B posseduto (identità e copie) · C desiderato · D incerto (verifica manuale).
 * Se il codice è sia posseduto sia desiderato si vedono entrambe le sezioni. Nessuna fusione automatica.
 */
function AcquireChoice({ check, preview, info, h }: { check: CheckResult; preview?: LibraryItem; info?: string; h: ChoiceHandlers }) {
  const { s, C } = useUI();
  const pairOwned = semanticPair(C.dark, 'owned'), pairWished = semanticPair(C.dark, 'wished');
  const head = (state: SemanticState, text: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
      <StateIcon name={SEMANTIC_ICON[state]} color={semanticPair(C.dark, state).text} size={14} />
      <Text style={[s.eyebrow, { color: semanticPair(C.dark, state).text }]}>{text}</Text>
    </View>
  );
  const wishRow = (x: WishedHit) => (
    <View key={x.wish.id} style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 8, marginTop: 8, gap: 6 }}>
      <Text style={s.rowTitle}>{x.wish.title}{x.wish.issueNumber != null ? ` · Vol. ${x.wish.issueNumber}` : ''}</Text>
      <Text style={s.rowSub}>{identityLabel(x.wish)}{x.wish.code ? '' : ' · senza codice'}{x.pending ? ' · già acquisito, rimozione in sospeso' : ''}</Text>
      <View>
        <Pressable style={[s.btn, s.btnGhost]} onPress={() => h.onOpenWish(x.wish)}><Text style={s.btnGhostText}>Visualizza nella Wishlist</Text></Pressable>
        <Pressable style={[s.btn, x.pending && { opacity: 0.45 }]} disabled={x.pending} accessibilityState={{ disabled: x.pending }} onPress={() => h.onAcquireWish(x.wish)}><Text style={s.btnText}>Acquisisci questo desiderio</Text></Pressable>
      </View>
    </View>
  );
  const groupRow = (g: OwnedGroup) => (
    <View key={g.key} style={{ borderTopWidth: 1, borderColor: C.line, paddingTop: 8, marginTop: 8, gap: 6 }}>
      <Text style={s.rowTitle}>{g.label}</Text>
      <Text style={s.rowSub}>{g.items.length} {g.items.length === 1 ? 'copia' : 'copie'}{g.verified ? '' : ' · identità non verificata'}</Text>
      <View>
        <Pressable style={[s.btn, s.btnGhost]} onPress={() => h.onOpenCopy(g.items[0])}><Text style={s.btnGhostText}>Visualizza la copia</Text></Pressable>
        <Pressable style={s.btn} onPress={() => h.onAddCopy(g)}><Text style={s.btnText}>Un'altra copia uguale</Text></Pressable>
      </View>
      <Pressable onPress={() => h.onWishOtherVariant(g)} style={{ paddingVertical: 6 }}><Text style={s.linkText}>Aggiungi alla Wishlist una variant diversa</Text></Pressable>
    </View>
  );
  const copies = check.owned.reduce((n, g) => n + g.items.length, 0);
  return (
    <View>
      {check.scenario === 'incerto' && (
        <View style={[s.card, { borderColor: C.danger, borderWidth: 1 }]} accessibilityLiveRegion="polite">
          <Text style={s.eyebrow}>IDENTITÀ DA VERIFICARE</Text>
          {check.reasons.map(r => <Text key={r} style={s.body16}>{r}</Text>)}
          <Text style={[s.small, { marginTop: 6 }]}>Scegli tu: apri una copia o un desiderio qui sotto, correggi il codice, oppure tratta il volume come nuovo. Nulla viene unito in automatico.</Text>
          <View style={[s.rowBtns, { marginTop: 8, flexWrap: 'wrap' }]}>
            {h.onEnterAddon ? <Pressable style={[s.btn, s.btnGhost]} onPress={h.onEnterAddon}><Text style={s.btnGhostText}>Indica il numero</Text></Pressable> : null}
            <Pressable style={s.btn} onPress={h.onTreatAsNew}><Text style={s.btnText}>È un volume nuovo</Text></Pressable>
          </View>
        </View>
      )}
      {preview && (
        <View style={[s.card, { flexDirection: 'row', gap: 14 }]}>
          <Cover item={preview} width={72} radius={4} natural />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.eyebrow}>{check.scenario === 'nuovo' ? 'NUOVO VOLUME' : 'VOLUME IDENTIFICATO'}</Text>
            <Text style={s.cardTitle} numberOfLines={3}>{preview.title || 'Titolo non trovato'}</Text>
            <Text style={s.small}>{[preview.issueNumber != null ? `Vol. ${preview.issueNumber}` : null, kindName(preview.kind), preview.publisher].filter(Boolean).join(' · ')}</Text>
            <Text style={s.small}>{preview.code ? `${preview.code}${preview.addon ? ` + ${preview.addon}` : ''}` : 'Senza codice'}{preview.isVariant ? ' · variant da descrivere' : ''}</Text>
          </View>
        </View>
      )}
      {preview && (check.scenario === 'nuovo' || check.scenario === 'incerto') && (
        <View style={{ marginHorizontal: 16 }}>
          <Pressable style={s.btn} onPress={h.onAddToLibrary}><Text style={s.btnText}>Aggiungi alla Libreria</Text></Pressable>
          <Pressable style={[s.btn, { backgroundColor: pairWished.surface, borderWidth: 1, borderColor: pairWished.text }]} onPress={h.onAddToWishlist}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' }}>
              <StateIcon name="heart" color={pairWished.text} size={14} /><Text style={{ color: pairWished.text, fontWeight: '700', fontSize: 15 }}>Aggiungi alla Wishlist</Text>
            </View>
          </Pressable>
        </View>
      )}
      {info && preview ? <Text style={[s.small, { marginHorizontal: 16, marginTop: 8 }]}>{info}</Text> : null}
      {check.owned.length > 0 && (
        <View style={[s.card, { borderLeftWidth: 4, borderLeftColor: pairOwned.text }]}>
          {head('owned', `GIÀ NELLA TUA COLLEZIONE · ${copies} ${copies === 1 ? 'COPIA' : 'COPIE'}`)}
          {check.owned.map(groupRow)}
          <Pressable onPress={h.onOtherVariant} style={{ paddingVertical: 10 }}><Text style={s.linkText}>È un'altra variant (nuova identità)</Text></Pressable>
        </View>
      )}
      {check.wished.length > 0 && (
        <View style={[s.card, { borderLeftWidth: 4, borderLeftColor: pairWished.text }]}>
          {head('wished', 'GIÀ NELLA WISHLIST')}
          {check.wished.map(wishRow)}
          <Pressable onPress={h.onOtherVariant} style={{ paddingVertical: 10 }}><Text style={s.linkText}>Identifica un'altra variant</Text></Pressable>
        </View>
      )}
      <Pressable onPress={h.onCancel} style={{ padding: 12, alignItems: 'center' }}><Text style={s.small}>Annulla e scansiona un altro volume</Text></Pressable>
    </View>
  );
}

/* ---------------- Verifica dell'identità finale prima del trasferimento (R04-D1) ---------------- */

function TransferVerify({ item, wish, check, busy, onConfirmLink, onSaveUnlinked, onBack }: {
  item: LibraryItem; wish: WishlistItem; check: FinalCheckResult; busy: boolean;
  onConfirmLink: () => void; onSaveUnlinked: () => void; onBack: () => void;
}) {
  const { s, C } = useUI();
  const rowCmp = (label: string, a?: string | number, b?: string | number) => (
    <View key={label} style={{ flexDirection: 'row', borderTopWidth: 1, borderColor: C.line, paddingVertical: 8, gap: 8 }}>
      <Text style={[s.small, { width: 84 }]}>{label}</Text>
      <Text style={[s.body16, { flex: 1, fontSize: 14 }]}>{a ?? '—'}</Text>
      <Text style={[s.body16, { flex: 1, fontSize: 14, color: String(a ?? '') !== String(b ?? '') ? C.danger : C.ink }]}>{b ?? '—'}</Text>
    </View>
  );
  const code = (c?: string, a?: string) => (c ? `${c}${a ? ` + ${a}` : ''}` : undefined);
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      <Pressable onPress={onBack} style={s.linkBtn}><Text style={s.linkText}>‹ Torna all'acquisizione</Text></Pressable>
      <View style={s.card}>
        <Text style={s.eyebrow}>{check.result === 'divergente' ? 'LA COPIA NON CORRISPONDE AL DESIDERIO' : 'CORRISPONDENZA DA CONFERMARE'}</Text>
        {check.notes.map(n => <Text key={n} style={s.body16}>{n}</Text>)}
        <View style={{ flexDirection: 'row', marginTop: 10, gap: 8 }}>
          <Text style={[s.small, { width: 84 }]} />
          <Text style={[s.small, { flex: 1, fontWeight: '700' }]}>Desiderio</Text>
          <Text style={[s.small, { flex: 1, fontWeight: '700' }]}>Copia</Text>
        </View>
        {rowCmp('Titolo', wish.title, item.title)}
        {rowCmp('Serie', wish.series, item.series)}
        {rowCmp('Numero', wish.issueNumber, item.issueNumber)}
        {rowCmp('Codice', code(wish.code, wish.addon), code(item.code, item.addon))}
        {rowCmp('Variant', identityLabel(wish), identityLabel(item))}
        {rowCmp('Edizione', wish.edition, item.edition)}
      </View>
      <View style={{ marginHorizontal: 16, gap: 8 }}>
        {check.result === 'incerta' ? (
          <Pressable style={[s.btn, busy && { opacity: 0.6 }]} disabled={busy} onPress={onConfirmLink}><Text style={s.btnText}>Confermo: è questo desiderio</Text></Pressable>
        ) : null}
        <Pressable style={[s.btn, s.btnGhost, busy && { opacity: 0.6 }]} disabled={busy} onPress={onSaveUnlinked}><Text style={s.btnGhostText}>Salva la copia e conserva il desiderio</Text></Pressable>
        <Pressable style={[s.btn, s.btnGhost]} onPress={onBack}><Text style={s.btnGhostText}>Torna a modificare</Text></Pressable>
        <Text style={s.small}>Il desiderio viene rimosso solo dopo che la copia è stata salvata e solo con la tua conferma.</Text>
      </View>
    </ScrollView>
  );
}

/* ===== src/profile.tsx ===== */
/**
 * P000-C07 — Profile & Settings System. Il Profilo è una pagina di accesso a sottosezioni (Aspetto, Privacy,
 * Archivio comune, Informazioni, Diagnostica solo in sviluppo), tutte nel Design System Champagne Crystal:
 * pannelli Crystal Balanced con divisori sottili, anteprime su supporti Crystal Clear, barra flottante C04.
 * Le preferenze passano tutte da preferences.tsx; qui non si legge né si scrive l'archivio direttamente.
 * Architettura modulare: una nuova sottosezione = una voce in PROFILE_SECTIONS + un componente.
 */












type ProfileSection = 'main' | 'aspetto' | 'pacchetti' | 'privacy' | 'archivio' | 'informazioni' | 'diagnostica';
type IconName = 'aspetto' | 'privacy' | 'archivio' | 'informazioni' | 'diagnostica';

/** Voci del Profilo, per gruppo. La Diagnostica esiste solo negli ambienti di sviluppo (__DEV__): nelle build di produzione non è raggiungibile. */
const PROFILE_SECTIONS: { group: 'Impostazioni' | 'Applicazione'; key: Exclude<ProfileSection, 'main' | 'pacchetti'>; icon: IconName; title: string; subtitle?: string; devOnly?: boolean }[] = [
  { group: 'Impostazioni', key: 'aspetto', icon: 'aspetto', title: 'Aspetto', subtitle: 'Tema, sfondi e trasparenze' },
  { group: 'Impostazioni', key: 'privacy', icon: 'privacy', title: 'Privacy', subtitle: 'Visibilità dei dati economici' },
  { group: 'Impostazioni', key: 'archivio', icon: 'archivio', title: 'Archivio comune', subtitle: 'Condivisione dei dati bibliografici' },
  { group: 'Applicazione', key: 'informazioni', icon: 'informazioni', title: 'Informazioni' },
  { group: 'Applicazione', key: 'diagnostica', icon: 'diagnostica', title: 'Diagnostica', subtitle: 'Solo nella versione di sviluppo', devOnly: true },
];
const isDev = typeof __DEV__ !== 'undefined' && __DEV__;
const visibleSections = () => PROFILE_SECTIONS.filter(x => !x.devOnly || isDev);

/* ---------------- Icone lineari (disegnate con View, come quelle della barra) ---------------- */

function SettingsIcon({ name, color }: { name: IconName; color: string }) {
  const b = { borderColor: color, borderWidth: 2 } as const;
  const box = { width: PROFILE_LAYOUT.iconBox, height: PROFILE_LAYOUT.iconBox, alignItems: 'center' as const, justifyContent: 'center' as const };
  if (name === 'aspetto') return (
    <View style={box}><View style={[b, { width: 20, height: 20, borderRadius: 10, overflow: 'hidden', alignItems: 'flex-end' }]}><View style={{ width: 8, height: 16, backgroundColor: color }} /></View></View>
  );
  if (name === 'privacy') return (
    <View style={box}><View style={[b, { width: 22, height: 14, borderRadius: 11, alignItems: 'center', justifyContent: 'center' }]}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }} /></View></View>
  );
  if (name === 'archivio') return (
    <View style={[box, { gap: 2 }]}>{[18, 20, 16].map((w, i) => <View key={i} style={[b, { width: w, height: 6, borderRadius: 2 }]} />)}</View>
  );
  if (name === 'informazioni') return (
    <View style={box}><View style={[b, { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 2 }]}>
      <View style={{ width: 2, height: 2, backgroundColor: color }} /><View style={{ width: 2, height: 7, backgroundColor: color }} />
    </View></View>
  );
  return (
    <View style={[box, { flexDirection: 'row', alignItems: 'flex-end', gap: 3, paddingBottom: 3 }]}>{[8, 16, 11, 5].map((h, i) => <View key={i} style={{ width: 2, height: h, backgroundColor: color, borderRadius: 1 }} />)}</View>
  );
}

function Chevron({ color, dir = 'right' }: { color: string; dir?: 'right' | 'left' }) {
  return <View style={{ width: 9, height: 9, borderColor: color, ...(dir === 'right' ? { borderRightWidth: 2, borderTopWidth: 2, marginRight: 3 } : { borderLeftWidth: 2, borderBottomWidth: 2, marginLeft: 3 }), transform: [{ rotate: '45deg' }] }} />;
}

/* ---------------- Componenti del sistema impostazioni ---------------- */

function GroupTitle({ title, action }: { title: string; action?: { label: string; onPress: () => void } }) {
  const tx = useGlassText(); const ty = useType();
  return (
    <View style={{ marginHorizontal: PROFILE_LAYOUT.screen, marginTop: PROFILE_LAYOUT.groupGap, marginBottom: PROFILE_LAYOUT.titleGap, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: SPACE.m }}>
      <TextGuard wall style={{ flexShrink: 1 }}><Text accessibilityRole="header" maxFontSizeMultiplier={TYPE.section.maxScale} style={{ ...ty.section, ...tx.wallInk, position: 'relative' }}>{title}</Text></TextGuard>
      {/* R01: collegamento testuale come «Vedi tutti» della Home (HOME-C02), area di tocco ≥ 48 dp. */}
      {action ? <SectionLink label={action.label} onPress={action.onPress} /> : null}
    </View>
  );
}

/** Un pannello Crystal Balanced per gruppo; le righe sono separate da divisori sottili allineati al testo. */
function SettingsGroup({ children }: { children: React.ReactNode }) {
  const { t } = useGlass();
  const rows = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  return (
    <GlassPanel style={{ marginHorizontal: PROFILE_LAYOUT.screen, paddingVertical: SPACE.xs }}>
      {rows.map((r, i) => (
        <View key={i}>
          {i > 0 ? <View style={{ height: 1, backgroundColor: t.border, opacity: 0.8, marginLeft: PROFILE_LAYOUT.rowPadH, marginRight: PROFILE_LAYOUT.rowPadH }} /> : null}
          {r}
        </View>
      ))}
    </GlassPanel>
  );
}

function RowText({ title, subtitle }: { title: string; subtitle?: string }) {
  const tx = useGlassText(); const ty = useType();
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text maxFontSizeMultiplier={TYPE.volumeTitle.maxScale} style={{ ...ty.volumeTitle, ...tx.ink }}>{title}</Text>
      {subtitle ? <Text maxFontSizeMultiplier={TYPE.meta.maxScale} style={{ ...ty.meta, ...tx.soft }}>{subtitle}</Text> : null}
    </View>
  );
}

const rowStyle = (pressed: boolean) => ({
  flexDirection: 'row' as const, alignItems: 'center' as const, gap: PROFILE_LAYOUT.iconGap, minHeight: PROFILE_LAYOUT.rowMin,
  paddingHorizontal: PROFILE_LAYOUT.rowPadH, paddingVertical: PROFILE_LAYOUT.rowPadV, opacity: pressed ? 0.6 : 1,
});

/** Riga di navigazione: l'intera riga è selezionabile. */
function NavRow({ icon, title, subtitle, onPress }: { icon: IconName; title: string; subtitle?: string; onPress: () => void }) {
  const { m } = useGlass();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title} style={({ pressed }) => rowStyle(pressed)}>
      <SettingsIcon name={icon} color={m.text.accent} />
      <RowText title={title} subtitle={subtitle} />
      <Chevron color={m.text.soft} />
    </Pressable>
  );
}

function Radio({ on }: { on: boolean }) {
  const { m } = useGlass();
  return (
    <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? m.text.accent : m.text.soft, alignItems: 'center', justifyContent: 'center' }}>
      {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: m.text.accent }} /> : null}
    </View>
  );
}

/** Opzione a scelta singola (radio): stato dichiarato ai lettori di schermo. */
function ChoiceRow({ title, subtitle, selected, onPress }: { title: string; subtitle?: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} aria-checked={selected} accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      style={({ pressed }) => rowStyle(pressed)}>
      <RowText title={title} subtitle={subtitle} />
      <Radio on={selected} />
    </Pressable>
  );
}

function SwitchRow({ title, subtitle, value, onChange }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { m, t } = useGlass();
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} accessibilityLabel={title}
      style={({ pressed }) => rowStyle(pressed)}>
      <RowText title={title} subtitle={subtitle} />
      {/* activeThumbColor: solo anteprima web (react-native-web), così il cursore resta nei colori approvati. */}
      <Switch value={value} onValueChange={onChange} trackColor={{ false: t.border, true: m.text.accent }} thumbColor={t.dark ? '#F4F4F2' : '#FFFFFF'}
        {...({ activeThumbColor: t.dark ? '#F4F4F2' : '#FFFFFF' } as object)} accessibilityElementsHidden importantForAccessibility="no" />
    </Pressable>
  );
}

/** Testo libero dentro un pannello (note e spiegazioni). */
function PanelNote({ children, tone = 'soft' }: { children: React.ReactNode; tone?: 'soft' | 'ink' }) {
  const tx = useGlassText(); const ty = useType();
  return (
    <View style={{ paddingHorizontal: PROFILE_LAYOUT.rowPadH, paddingVertical: PROFILE_LAYOUT.rowPadV }}>
      <Text maxFontSizeMultiplier={TYPE.body.maxScale} style={{ ...ty.body, ...(tone === 'ink' ? tx.ink : tx.soft) }}>{children}</Text>
    </View>
  );
}

/** Riga etichetta → valore (Informazioni, Diagnostica). */
function InfoRow({ label, value }: { label: string; value: string }) {
  const tx = useGlassText(); const ty = useType();
  return (
    <View style={{ flexDirection: 'row', gap: SPACE.m, paddingHorizontal: PROFILE_LAYOUT.rowPadH, paddingVertical: PROFILE_LAYOUT.rowPadV, minHeight: TOUCH_MIN, alignItems: 'center' }}>
      <Text maxFontSizeMultiplier={TYPE.meta.maxScale} style={{ ...ty.meta, ...tx.soft, flex: 1 }}>{label}</Text>
      <Text maxFontSizeMultiplier={TYPE.meta.maxScale} style={{ ...ty.link, ...tx.ink, flex: 1.4, textAlign: 'right' }}>{value}</Text>
    </View>
  );
}

/** Messaggio di errore di salvataggio: compare solo se la preferenza NON è stata memorizzata. */
function SaveError({ show }: { show: boolean }) {
  const tx = useGlassText(); const ty = useType();
  if (!show) return null;
  return (
    <View style={{ marginHorizontal: PROFILE_LAYOUT.screen, marginTop: SPACE.s }}>
      <TextGuard wall><Text accessibilityLiveRegion="polite" style={{ ...ty.meta, ...tx.wallInk, position: 'relative' }}>Non è stato possibile salvare la scelta: resta quella di prima. Riprova.</Text></TextGuard>
    </View>
  );
}

/** Salvataggio con esito: la scelta resta solo se memorizzata davvero. */
function useSaver() {
  const { setPrefs } = usePreferences();
  const [failed, setFailed] = useState(false);
  const save = async (patch: Parameters<typeof setPrefs>[0]) => setFailed(!(await setPrefs(patch)));
  return { failed, save };
}

/* ---------------- Contenitore: header, scorrimento, Indietro ---------------- */

function ScreenFrame({ title, onBack, backTo = 'Profilo', navSpace, children }: { title: string; onBack?: () => void; backTo?: string; navSpace?: number; children: React.ReactNode }) {
  const tx = useGlassText(); const ty = useType();
  const insets = useInsets();
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + PROFILE_LAYOUT.headerTop, paddingBottom: (navSpace ?? navFootprint(insets.bottom)) + PROFILE_LAYOUT.scrollEnd }}
        keyboardShouldPersistTaps="handled">
        <View style={{ paddingHorizontal: PROFILE_LAYOUT.screen, paddingBottom: PROFILE_LAYOUT.headerBottom }}>
          {onBack ? (
            <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={backTo === 'Profilo' ? 'Indietro, torna al Profilo' : `Indietro, torna a ${backTo}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: SPACE.s, minHeight: TOUCH_MIN, alignSelf: 'flex-start', paddingRight: SPACE.m, marginLeft: -SPACE.xs, opacity: pressed ? 0.6 : 1 })}>
              <Chevron color={tx.wallAccent.color as string} dir="left" />
              <TextGuard wall><Text style={{ ...ty.link, ...tx.wallAccent, position: 'relative' }}>{backTo}</Text></TextGuard>
            </Pressable>
          ) : null}
          <TextGuard wall style={{ alignSelf: 'flex-start' }}>
            <Text accessibilityRole="header" maxFontSizeMultiplier={TYPE.pageTitle.maxScale} style={{ ...ty.pageTitle, ...tx.wallInk, position: 'relative' }}>{title}</Text>
          </TextGuard>
        </View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ProfileScreen({ fontInfo, navSpace }: { fontInfo: string; navSpace?: number }) {
  const [section, setSection] = useState<ProfileSection>('main');
  // R01: l'archivio dei pacchetti è una sottosezione di Aspetto; Indietro (anche quello di Android) torna lì.
  const parent = (x: ProfileSection): ProfileSection => (x === 'pacchetti' ? 'aspetto' : 'main');
  const back = () => setSection(parent);
  // Indietro di Android: da una sottosezione torna al livello superiore (le preferenze sono già salvate a ogni scelta).
  useEffect(() => {
    if (section === 'main') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setSection(parent); return true; });
    return () => sub.remove();
  }, [section]);
  const frame = (title: string, body: React.ReactNode, backTo = 'Profilo') => <ScreenFrame key={section} title={title} onBack={back} backTo={backTo} navSpace={navSpace}>{body}</ScreenFrame>;
  if (section === 'aspetto') return frame('Aspetto', <AppearanceSection onShowAll={() => setSection('pacchetti')} />);
  if (section === 'pacchetti') return frame('Pacchetti grafici', <PackArchiveSection />, 'Aspetto');
  if (section === 'privacy') return frame('Privacy', <PrivacySection />);
  if (section === 'archivio') return frame('Archivio comune', <ArchiveSection />);
  if (section === 'informazioni') return frame('Informazioni', <InfoSection />);
  if (section === 'diagnostica' && isDev) return frame('Diagnostica', <DiagnosticsSection fontInfo={fontInfo} />);
  return (
    <ScreenFrame title="Profilo" navSpace={navSpace}>
      <ProfileIdentity />
      {(['Impostazioni', 'Applicazione'] as const).map(g => (
        <View key={g}>
          <GroupTitle title={g} />
          <SettingsGroup>
            {visibleSections().filter(x => x.group === g).map(x => <NavRow key={x.key} icon={x.icon} title={x.title} subtitle={x.subtitle} onPress={() => setSection(x.key)} />)}
          </SettingsGroup>
        </View>
      ))}
    </ScreenFrame>
  );
}

/** Identità: solo identificativa. Nessun account, nome o indirizzo inventato. */
function ProfileIdentity() {
  const { m } = useGlass();
  return (
    <GlassPanel style={{ marginHorizontal: PROFILE_LAYOUT.screen, flexDirection: 'row', alignItems: 'center', gap: SPACE.l, padding: PROFILE_LAYOUT.panelPadding }}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
        style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: m.text.accent, alignItems: 'center', justifyContent: 'center' }}>
        <NavIcon name="profilo" color={m.text.accent} />
      </View>
      <RowText title="Il mio profilo" subtitle="La mia biblioteca personale" />
    </GlassPanel>
  );
}

/* ---------------- Aspetto ---------------- */

function AppearanceSection({ onShowAll }: { onShowAll: () => void }) {
  const { prefs } = usePreferences();
  const { opaqueReason, t } = useGlass();
  const tx = useGlassText(); const ty = useType();
  const { failed, save } = useSaver();
  const themes: { k: ThemePref; title: string; subtitle?: string }[] = [
    { k: 'chiaro', title: 'Chiaro' }, { k: 'scuro', title: 'Scuro' },
    { k: 'auto', title: 'Come il telefono', subtitle: `Segue il tema del telefono (ora ${t.dark ? 'scuro' : 'chiaro'})` },
  ];
  const materials: { k: MaterialMode; title: string; subtitle: string }[] = [
    { k: 'auto', title: 'Champagne Crystal', subtitle: 'Materiale in vetro, dove il telefono lo supporta.' },
    { k: 'opaco', title: 'Riduci trasparenze', subtitle: 'Superfici piene: stessa disposizione, stessi testi.' },
  ];
  const deviceNote = opaqueReason === 'dispositivo' ? 'Su questo dispositivo il vetro non è disponibile: si usa sempre il materiale opaco.'
    : opaqueReason === 'sistema' ? 'Le impostazioni di accessibilità del telefono chiedono di ridurre le trasparenze: si usa il materiale opaco.' : null;
  const active = activePack(prefs.wallpaperId);
  return (
    <View>
      <GroupTitle title="Tema" />
      <SettingsGroup>
        {themes.map(x => <ChoiceRow key={x.k} title={x.title} subtitle={x.subtitle} selected={prefs.theme === x.k} onPress={() => save({ theme: x.k })} />)}
      </SettingsGroup>

      {/* R01: qui solo il pacchetto attivo; l'elenco completo sta in «Mostra tutti», così Aspetto non si allunga con il catalogo. */}
      <GroupTitle title="Pacchetti grafici" action={{ label: 'Mostra tutti', onPress: onShowAll }} />
      <SettingsGroup>
        <View accessible accessibilityLabel={`Pacchetto attivo: ${active.name}, varianti chiara e scura`}
          style={{ paddingHorizontal: PROFILE_LAYOUT.rowPadH, paddingVertical: PROFILE_LAYOUT.rowPadV, gap: SPACE.m }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
            <RowText title={active.name} subtitle={packDescription(active)} />
            <Text style={{ ...ty.link, ...tx.accent }}>Attivo</Text>
          </View>
          <PackThumbs pack={active} active size="large" />
        </View>
        <PanelNote>Il tema sceglie da solo la variante chiara o scura del pacchetto.</PanelNote>
      </SettingsGroup>

      <GroupTitle title="Materiale dell'interfaccia" />
      <SettingsGroup>
        {materials.map(x => <ChoiceRow key={x.k} title={x.title} subtitle={x.subtitle} selected={prefs.materialMode === x.k} onPress={() => save({ materialMode: x.k })} />)}
        {deviceNote ? <PanelNote tone="ink">{deviceNote}</PanelNote> : null}
      </SettingsGroup>
      <SaveError show={failed} />
    </View>
  );
}

/* ---------------- Pacchetti grafici (R01) ---------------- */

/** Le due varianti affiancate di un unico pacchetto. In evidenza la variante in uso, se il pacchetto è attivo.
 *  Proporzione fissa delle miniature: ogni sfondo viene ritagliato al centro, qualunque sia la proporzione del file. */
function PackThumbs({ pack, active, size }: { pack: WallpaperEntry; active: boolean; size: 'large' | 'compact' }) {
  const { t } = useGlass();
  const tx = useGlassText(); const ty = useType();
  const win = useWindowDimensions();
  const thumbW = Math.floor((Math.min(win.width, 520) - 2 * PROFILE_LAYOUT.screen - 2 * PROFILE_LAYOUT.rowPadH - SPACE.m) / 2) - 2 * SPACE.xs;
  const thumbH = Math.round(thumbW * (size === 'large' ? 0.9 : 0.56));
  return (
    <View style={{ flexDirection: 'row', gap: SPACE.m }}>
      {([false, true] as const).map(d => {
        const inUse = active && d === t.dark;
        return (
          <GlassCard key={String(d)} style={{ padding: SPACE.xs, flex: 1, alignItems: 'center' }}>
            <View style={{ width: thumbW, height: thumbH, borderRadius: 8, overflow: 'hidden', borderWidth: inUse ? 2 : 0, borderColor: tx.accent.color as string }}>
              <Wallpaper id={pack.id as WallpaperId} dark={d} width={thumbW} height={thumbH} veil={false} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', paddingHorizontal: SPACE.xs, paddingTop: SPACE.s, paddingBottom: SPACE.xs }}>
              <Text style={{ ...ty.meta, ...tx.ink }}>{d ? 'Scuro' : 'Chiaro'}</Text>
              {inUse ? <Text style={{ ...ty.link, ...tx.accent }}>In uso</Text> : null}
            </View>
          </GlassCard>
        );
      })}
    </View>
  );
}

/** Archivio dei pacchetti: il catalogo (WALLPAPERS) è separato dalla preferenza (wallpaperId).
 *  Si sceglie sempre l'intero pacchetto; il tema decide la variante. Un solo pannello con divisori, anche con decine di pacchetti. */
function PackArchiveSection() {
  const { prefs } = usePreferences();
  const tx = useGlassText(); const ty = useType();
  const { failed, save } = useSaver();
  const current = activePack(prefs.wallpaperId).id;
  const packs = packCatalog(WALLPAPERS as readonly WallpaperEntry[]);
  return (
    <View>
      <GroupTitle title={`${packs.length} ${packs.length === 1 ? 'pacchetto disponibile' : 'pacchetti disponibili'}`} />
      <SettingsGroup>
        {packs.map(w => {
          const on = current === w.id;
          return (
            <Pressable key={w.id} onPress={() => { if (!on) save({ wallpaperId: w.id as WallpaperId }); }} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on}
              accessibilityLabel={`Pacchetto ${w.name}, ${on ? 'attivo' : 'disponibile'}, varianti chiara e scura`}
              style={({ pressed }) => ({ paddingHorizontal: PROFILE_LAYOUT.rowPadH, paddingVertical: PROFILE_LAYOUT.rowPadV, gap: SPACE.m, opacity: pressed ? 0.6 : 1 })}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.m }}>
                <RowText title={w.name} subtitle={packDescription(w)} />
                <Text style={{ ...ty.meta, ...(on ? tx.accent : tx.soft) }}>{on ? 'Attivo' : 'Disponibile'}</Text>
                <Radio on={on} />
              </View>
              <PackThumbs pack={w} active={on} size="compact" />
            </Pressable>
          );
        })}
        <PanelNote>Scegli un pacchetto: il tema usa da solo la sua variante chiara o scura.</PanelNote>
      </SettingsGroup>
      <SaveError show={failed} />
    </View>
  );
}

/* ---------------- Privacy ---------------- */

function PrivacySection() {
  const { prefs } = usePreferences();
  const { failed, save } = useSaver();
  const modes: { k: EconomicPrivacy; title: string; subtitle: string }[] = [
    { k: 'nascosti', title: 'Nascosti all\'apertura', subtitle: 'Predefinita. Gli importi compaiono solo quando apri il pannello e si nascondono lasciando la Home o l\'app.' },
    { k: 'ricorda', title: 'Ricorda l\'ultima scelta', subtitle: 'Il pannello resta come l\'hai lasciato, anche dopo il riavvio. Quando l\'app va in background gli importi si nascondono comunque.' },
  ];
  return (
    <View>
      <GroupTitle title="Dati economici" />
      <SettingsGroup>
        {/* Cambiando modalità si azzera l'ultima scelta memorizzata: conta solo quella fatta dopo. */}
        {modes.map(x => <ChoiceRow key={x.k} title={x.title} subtitle={x.subtitle} selected={prefs.economicPrivacy === x.k} onPress={() => { if (prefs.economicPrivacy !== x.k) save({ economicPrivacy: x.k, economicPanelOpen: false }); }} />)}
        <PanelNote>Questa impostazione controlla la visibilità del valore della collezione e delle spese personali nella Home. Non modifica né elimina i dati registrati e non sostituisce una protezione tramite autenticazione.</PanelNote>
      </SettingsGroup>
      <SaveError show={failed} />
    </View>
  );
}

/* ---------------- Archivio comune ---------------- */

const SHARED_LIST = ['ISBN, ISSN e codici dell\'edizione', 'Titolo, sottotitolo e serie', 'Autori e altri contributori', 'Editore, collana ed edizione', 'Prezzo di copertina', 'Altri dati bibliografici (formato, pagine, lingua, date, generi, trama)', 'Copertina editoriale: solo l\'indirizzo dell\'immagine pubblicata da Open Library, Google Books o openBD. Se manca, si condividono solo i dati'];
const PRIVATE_LIST = ['Prezzo pagato e valore stimato', 'Condizioni della copia', 'Valutazione personale', 'Stato di lettura', 'Posizione del volume', 'Note personali', 'Tutte le fotografie scattate con il telefono, anche la copertina ritagliata'];

function ArchiveSection() {
  const { prefs } = usePreferences();
  const { failed, save } = useSaver();
  const tx = useGlassText(); const ty = useType();
  // Elenco in un'unica riga del pannello (nessun divisore tra le voci).
  const list = (items: string[]) => (
    <View style={{ paddingHorizontal: PROFILE_LAYOUT.rowPadH, paddingVertical: PROFILE_LAYOUT.rowPadV, gap: SPACE.s }}>
      {items.map(x => (
        <View key={x} style={{ flexDirection: 'row', gap: SPACE.s }}>
          <Text style={{ ...ty.body, ...tx.accent }}>·</Text>
          <Text maxFontSizeMultiplier={TYPE.body.maxScale} style={{ ...ty.body, ...tx.ink, flex: 1 }}>{x}</Text>
        </View>
      ))}
    </View>
  );
  return (
    <View>
      <GroupTitle title="Contribuisci all'archivio" />
      <SettingsGroup>
        <PanelNote tone="ink">Aiuta EX LIBRIS a costruire un catalogo bibliografico sempre più completo.</PanelNote>
        <SwitchRow title="Condividi i dati bibliografici" subtitle="Quando salvi un volume con codice, i suoi dati bibliografici vanno all'archivio comune." value={prefs.shareEnabled} onChange={v => save({ shareEnabled: v })} />
      </SettingsGroup>
      <SaveError show={failed} />
      <GroupTitle title="Cosa si condivide" />
      <SettingsGroup>{list(SHARED_LIST)}</SettingsGroup>
      <GroupTitle title="Cosa resta sul telefono" />
      <SettingsGroup>{list(PRIVATE_LIST)}</SettingsGroup>
    </View>
  );
}

/* ---------------- Informazioni ---------------- */

function InfoSection() {
  const { t } = useGlass();
  return (
    <View>
      <GroupTitle title="EX LIBRIS" />
      <SettingsGroup>
        <View style={{ alignItems: 'center', paddingVertical: SPACE.l }}><BrandLogo color={t.ink} /></View>
        <InfoRow label="Nome" value={BRAND_NAME} />
        <InfoRow label="Versione" value={APP_VERSION} />
        {isDev ? <InfoRow label="Versione di sviluppo" value={DEV_REVISION} /> : null}
        <InfoRow label="Ambiente" value={isDev ? 'Sviluppo (Expo Go / Snack)' : 'Produzione'} />
      </SettingsGroup>
    </View>
  );
}

/* ---------------- Diagnostica (solo sviluppo) ---------------- */

function DiagnosticsSection({ fontInfo }: { fontInfo: string }) {
  const { settings, setSettings } = usePreferences();
  const { opaque, opaqueReason, t, wallpaper } = useGlass();
  const tx = useGlassText(); const ty = useType();
  const { s } = useUI();
  const insets = useInsets();
  const win = useWindowDimensions();
  const [gemini, setGemini] = useState(settings.geminiKey ?? '');
  const [url, setUrl] = useState(settings.supabaseUrl ?? '');
  const [key, setKey] = useState(settings.supabaseKey ?? '');
  const [msg, setMsg] = useState<string | null>(null);
  if (!isDev) return null;
  const inputStyle = { ...ty.search, lineHeight: undefined, color: tx.ink.color, borderWidth: 1, borderColor: t.border, borderRadius: 12, paddingHorizontal: SPACE.m, minHeight: TOUCH_MIN, marginHorizontal: PROFILE_LAYOUT.rowPadH, marginBottom: SPACE.m };
  const label = (x: string) => <Text style={{ ...ty.meta, ...tx.soft, marginHorizontal: PROFILE_LAYOUT.rowPadH, marginTop: SPACE.m, marginBottom: SPACE.xs }}>{x}</Text>;
  // Stessa procedura di prima (salvataggio + prova di collegamento), ora limitata ai soli campi tecnici.
  const saveTech = async () => {
    const ok = await setSettings({ geminiKey: gemini.trim() || undefined, supabaseUrl: url.trim() || undefined, supabaseKey: key.trim() || undefined });
    if (!ok) { setMsg('Configurazione NON salvata: errore di memorizzazione.'); return; }
    if (!(await catalogConfigured())) { setMsg('Configurazione salvata. Archivio comune non collegato.'); return; }
    try { await catalogLookup('0000000000000'); setMsg('Configurazione salvata. Archivio comune collegato correttamente.'); }
    catch (e) { setMsg(`Salvata, ma l'archivio comune non risponde: ${(e as Error).message}`); }
  };
  const masked = (v?: string) => (v ? `impostata (${v.length} caratteri, nascosta)` : 'non impostata');
  const material = opaque ? `Opaco (${opaqueReason === 'preferenza' ? 'scelta in Aspetto' : opaqueReason === 'sistema' ? 'accessibilità del sistema' : 'dispositivo non compatibile'})` : 'Champagne Crystal (vetro)';
  return (
    <View>
      <GroupTitle title="Configurazione di prova" />
      <SettingsGroup>
        <View>
          <PanelNote>Valori tecnici per le prove. Le chiavi restano su questo telefono e non vengono mostrate per intero.</PanelNote>
          {label(`Chiave Gemini: ${masked(settings.geminiKey)}`)}
          <TextInput value={gemini} onChangeText={setGemini} placeholder="Incolla qui la chiave" placeholderTextColor={tx.soft.color as string} autoCapitalize="none" autoCorrect={false} secureTextEntry style={inputStyle} />
          {label('Project URL (vuoto = archivio del progetto)')}
          <TextInput value={url} onChangeText={setUrl} placeholder="Project URL" placeholderTextColor={tx.soft.color as string} autoCapitalize="none" autoCorrect={false} keyboardType="url" style={inputStyle} />
          {label(`Publishable key: ${settings.supabaseKey ? masked(settings.supabaseKey) : 'predefinita del progetto'}`)}
          <TextInput value={key} onChangeText={setKey} placeholder="Publishable key" placeholderTextColor={tx.soft.color as string} autoCapitalize="none" autoCorrect={false} secureTextEntry style={inputStyle} />
          <Pressable style={[s.btn, { marginHorizontal: PROFILE_LAYOUT.rowPadH, marginBottom: SPACE.m }]} onPress={saveTech} accessibilityRole="button"><Text style={s.btnText}>Salva configurazione di prova</Text></Pressable>
          {msg ? <PanelNote tone="ink">{msg}</PanelNote> : null}
        </View>
      </SettingsGroup>
      <GroupTitle title="Stato tecnico" />
      <SettingsGroup>
        <InfoRow label="Caratteri" value={fontInfo} />
        <InfoRow label="Blur reale supportato" value={realBlurAvailable(Platform.OS, Platform.Version) ? 'sì' : 'no (Android < 12)'} />
        <InfoRow label="Materiale in uso" value={material} />
        <InfoRow label="Sfondo" value={`${wallpaper} · variante ${t.dark ? 'scura' : 'chiara'}`} />
        <InfoRow label="Piattaforma" value={`${Platform.OS} ${String(Platform.Version ?? '')}`.trim()} />
        <InfoRow label="Safe area (alto / basso)" value={`${Math.round(insets.top)} / ${Math.round(insets.bottom)} dp`} />
        <InfoRow label="Finestra" value={`${Math.round(win.width)} × ${Math.round(win.height)} dp`} />
      </SettingsGroup>
    </View>
  );
}

/* ===== App.tsx ===== */
type Tab = 'home' | 'libreria' | 'aggiungi' | 'wishlist' | 'profilo';
type Overlay =
  | { name: 'volume'; id: string }
  | { name: 'scheda'; item: LibraryItem; isNew: boolean; parsed?: ParsedCode; info?: string; wishId?: string }
  | { name: 'acquisizione'; item: LibraryItem; isNew: boolean; parsed?: ParsedCode; info?: string; wishId?: string }
  | { name: 'foto'; id: string }
  // C07-R04: dettaglio serie (non più una voce della barra), desiderio, modulo desiderio, verifica prima del trasferimento.
  | { name: 'serie'; key: string; back: Overlay | null }
  | { name: 'desiderio'; id: string; back: Overlay | null }
  | { name: 'desiderio-modulo'; initial?: WishlistItem; back: Overlay | null; title?: string; allowSearch?: boolean }
  | { name: 'verifica'; item: LibraryItem; wishId: string; parsed?: ParsedCode; info?: string };

export default function App() {
  return (
    <SafeAreaProvider>
      <PreferencesProvider>
        <AppShell />
      </PreferencesProvider>
    </SafeAreaProvider>
  );
}

/** P000-C07: tema, pacchetto grafico e materiale arrivano dalle preferenze centralizzate (src/preferences.tsx). */
function AppShell() {
  const scheme = useColorScheme();
  const { prefs } = usePreferences();
  // P000-C05: i font si caricano senza bloccare l'avvio; finché non sono pronti si usa il font di sistema.
  const fonts = useAppFonts();
  // «Come il telefono» segue le variazioni del tema di sistema (useColorScheme si aggiorna da solo).
  const palette = prefs.theme === 'chiaro' || (prefs.theme === 'auto' && scheme === 'light') ? LIGHT : DARK;
  return (
    <ThemeProvider value={palette}>
      <GlassProvider dark={palette.dark} wallpaper={prefs.wallpaperId} mode={prefs.materialMode} fonts={fonts.status}>
        <Main fontInfo={fontStatusLabel(fonts)} />
      </GlassProvider>
    </ThemeProvider>
  );
}

function Main({ fontInfo }: { fontInfo: string }) {
  const glass = useGlass();
  const { prefs } = usePreferences();
  const gtx = useGlassText();
  const ty = useType();
  const win = useWindowDimensions();
  const { s, C } = useUI();
  const insets = useInsets();
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [wishes, setWishes] = useState<WishlistItem[]>([]);
  const [wishStatus, setWishStatus] = useState<WishlistStatus>({ state: 'loading' });
  const [tab, setTab] = useState<Tab>('home');
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [libNav, setLibNav] = useState<{ view?: 'serie'; filter?: SeriesFilter; key: number }>({ key: 0 });
  const [query, setQuery] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | null>(null);
  const [transferBusy, setTransferBusy] = useState(false);
  // C06: ingombro reale della barra flottante, misurato al primo layout.
  const [navSpace, setNavSpace] = useState<number | undefined>();

  // C07-R04: collezione e Wishlist passano da code di scrittura serializzate (niente scritture obsolete o fuori ordine).
  const itemsStore = useRef(new SerialStore<LibraryItem[]>([], saveItems, setItems)).current;
  const wishStore = useRef(new SerialStore<WishlistItem[]>([], saveWishlist, setWishes)).current;
  const wishWritable = useRef(false);
  const wishBackups = useRef<string[]>([]);
  const loaded = useRef({ items: false, wishes: false });
  const saving = useRef(false);

  /** Rimozioni in sospeso: solo con una copia salvata che richiama il desiderio e identità non divergente. */
  const reconcile = useCallback(async () => {
    if (!loaded.current.items || !loaded.current.wishes || !wishWritable.current) return;
    const { remove } = reconcileWishlist(itemsStore.current, wishStore.current);
    if (!remove.length) return;
    try {
      await wishStore.commit(cur => cur.filter(w => !remove.includes(w.id)));
      setNotice(`${remove.length === 1 ? 'Un desiderio già acquisito è stato rimosso' : `${remove.length} desideri già acquisiti sono stati rimossi`} dalla Wishlist.`);
    } catch { /* si riprova al prossimo avvio o ritorno in primo piano */ }
  }, [itemsStore, wishStore]);

  useEffect(() => {
    loadItems().then(v => { itemsStore.reset(v); loaded.current.items = true; reconcile(); });
    loadWishlist().then(r => {
      wishBackups.current = r.backups;
      wishStore.reset(r.items);
      wishWritable.current = r.status === 'ok' || r.writable;
      loaded.current.wishes = true;
      if (r.status === 'ok') setWishStatus({ state: 'ok' });
      else if (r.status === 'corrupt') setWishStatus({ state: 'error', message: r.writable
        ? `La Wishlist salvata non era leggibile (${r.error}). Il contenuto originale è conservato a parte e incluso nell'esportazione JSON; la lista riparte vuota.`
        : `La Wishlist salvata non è leggibile (${r.error}). Per non perdere dati non viene modificata: esporta i dati e contatta l'assistenza.` });
      else setWishStatus({ state: 'error', message: `Wishlist non disponibile: ${r.error}. Per sicurezza non viene modificata; riapri l'app.` });
      reconcile();
    });
    const sub = AppState.addEventListener('change', st => { if (st === 'active') reconcile(); });
    return () => sub.remove();
  }, [itemsStore, wishStore, reconcile]);

  const persist = useCallback((next: LibraryItem[]) => { itemsStore.optimistic(() => next).catch(() => undefined); }, [itemsStore]);

  /** Scrittura della Wishlist: attesa, con messaggio d'errore (null = riuscita). */
  const commitWishes = useCallback(async (change: (cur: WishlistItem[]) => WishlistItem[]): Promise<string | null> => {
    if (!wishWritable.current) return 'La Wishlist non è modificabile finché non viene letta correttamente.';
    try { await wishStore.commit(change); return null; } catch (e) { return `Wishlist non salvata: ${(e as Error).message}`; }
  }, [wishStore]);

  const onSave = async (input: LibraryItem, parsed?: ParsedCode) => {
    // Se il volume appartiene a una serie già in collezione, i campi comuni ancora vuoti si completano da soli.
    const { item, filled } = inheritFromSeries(input, itemsStore.current);
    const isNew = !itemsStore.current.some(i => i.id === item.id);
    const notes: string[] = [];
    if (filled.length) notes.push(`Completato con i dati della serie: ${filled.map(k => INHERIT_LABEL[k] ?? k).join(', ')}.`);
    // R04: nuovo controllo dopo eventuali modifiche dei dati. Nessuna rimozione automatica.
    if (isNew) {
      const possible = checkVolume(item, [], wishStore.current).wished.filter(x => !x.pending);
      if (possible.length) notes.push(`Possibile corrispondenza con ${possible.length === 1 ? 'un desiderio' : `${possible.length} desideri`} della Wishlist: verificalo tu, nulla è stato rimosso.`);
    }
    if (notes.length) setNotice(notes.join('\n'));
    persist(isNew ? [item, ...itemsStore.current] : itemsStore.current.map(i => (i.id === item.id ? item : i)));
    await afterSave(item, parsed);
  };

  /** Dopo un salvataggio in collezione: memoria della serie da edicola, scheda, contributo facoltativo (solo dati dell'opera). */
  const afterSave = async (item: LibraryItem, parsed?: ParsedCode, opts: { share?: boolean } = {}) => {
    const issn = item.issn ?? parsed?.issn;
    if (issn && (item.series || item.title)) {
      await rememberSeries(issn, {
        title: item.series || item.title, publisher: item.publisher, imprint: item.imprint, kind: item.kind,
        binding: item.binding, contributors: item.contributors,
      }).catch(() => undefined);
    }
    setOverlay({ name: 'volume', id: item.id });
    // Contribuisce all'archivio comune (solo dati dell'opera/edizione: sharedPart esclude fromWishId), senza bloccare l'app.
    // R04: nessun contributo automatico per le copie acquisite dalla Wishlist (i loro dati possono venire da un desiderio non verificato).
    if (opts.share === false || !prefs.shareEnabled || !item.code || !(await catalogConfigured())) return;
    contribute(item)
      .then(n => setNotice(`"${item.title}" inviato all'archivio comune${n > 1 ? `: ora lo completano ${n} persone` : ''}.`))
      .catch(e => setNotice(`Archivio comune non aggiornato: ${(e as Error).message}`));
  };

  /** C07-R04 · Acquisizione di un desiderio: verifica dell'identità finale, poi copia (attesa) e solo dopo rimozione (attesa). */
  const acquireFromWish = async (input: LibraryItem, wishId: string, parsed?: ParsedCode, info?: string, confirmed?: 'link' | 'unlinked') => {
    if (saving.current) return; // doppio tap
    const wish = wishStore.current.find(w => w.id === wishId);
    const { item } = inheritFromSeries(input, itemsStore.current);
    if (!wish) { setNotice('Il desiderio non è più nella Wishlist: la copia viene salvata come nuova.'); await onSave({ ...item, fromWishId: undefined }, parsed); return; }
    if (!confirmed) {
      const check = finalCheck(item, wish);
      if (check.result !== 'coerente') { setOverlay({ name: 'verifica', item, wishId, parsed, info }); return; }
    }
    saving.current = true; setTransferBusy(true);
    const link = confirmed !== 'unlinked';
    const r = await transferWish({ copy: item, wishId, items: itemsStore, wishes: wishStore, link }).finally(() => { saving.current = false; setTransferBusy(false); });
    if (r.status === 'copia-non-salvata') {
      setNotice(`Copia NON salvata (${r.error}). Il desiderio è intatto: riprova, la copia manterrà lo stesso identificativo.`);
      setOverlay({ name: 'acquisizione', item: input, isNew: true, parsed, info, wishId });
      return;
    }
    if (r.status === 'desiderio-assente') { await onSave(item, parsed); return; }
    setNotice(r.status === 'rimozione-in-sospeso'
      ? `Copia salvata. La rimozione del desiderio non è riuscita (${r.error}): resta segnato come acquisito e verrà rimosso automaticamente.`
      : link ? 'Acquisito dalla Wishlist: copia salvata e desiderio rimosso.' : 'Copia salvata; il desiderio resta nella Wishlist.');
    await afterSave(link ? { ...item, fromWishId: wishId } : item, parsed, { share: false });
  };

  const openVolume = (i: LibraryItem) => setOverlay({ name: 'volume', id: i.id });
  const openSeries = (key: string) => setOverlay(cur => ({ name: 'serie', key, back: cur?.name === 'serie' ? cur.back : cur }));
  const openWish = (id: string) => setOverlay(cur => ({ name: 'desiderio', id, back: cur?.name === 'desiderio' ? cur.back : cur }));
  const go = (t: Tab) => { setOverlay(null); if (t !== 'libreria') setQuery(undefined); setTab(t); };
  const openSeriesList = (filter?: SeriesFilter) => { setOverlay(null); setQuery(undefined); setLibNav(n => ({ view: 'serie', filter, key: n.key + 1 })); setTab('libreria'); };
  const startWishAcquisition = (w: WishlistItem) => {
    const item = itemFromWish(w, newId(), new Date().toISOString());
    setOverlay({ name: 'acquisizione', item, isNew: true, wishId: w.id, info: 'Acquisizione dalla Wishlist: verifica edizione e variant prima di salvare. Il desiderio si rimuove solo dopo il salvataggio della copia.' });
  };
  const exportAll = async () => {
    // Esportazione JSON: la collezione resta nel formato di sempre (sezione items); Wishlist ed eventuali copie illeggibili a parte.
    const backups = await readWishlistBackups(wishBackups.current);
    const payload = { format: 'ex-libris/export', version: 2, exportedAt: new Date().toISOString(), items: itemsStore.current, wishlist: wishStore.current,
      ...(backups.length ? { wishlistUnreadableBackups: backups } : {}) };
    Share.share({ message: JSON.stringify(payload, null, 2), title: 'EX LIBRIS — esportazione' }).catch(() => undefined);
  };
  const addSeriesWishes = async (key: string, numbers: number[]) => {
    const series = buildSeries(itemsStore.current).find(x => x.key === key);
    if (!series) return null;
    let result = { added: 0, skipped: 0 };
    const err = await commitWishes(cur => {
      const fresh = missingToWishes(series, numbers, cur, newId, new Date().toISOString());
      const r = addWishes(cur, fresh);
      result = { added: r.added.length, skipped: numbers.length - r.added.length };
      return r.added.length ? r.list : cur;
    });
    return err ? null : result;
  };
  const saveWishForm = async (w: WishlistItem, back: Overlay | null): Promise<string | null> => {
    let dup: WishlistItem | undefined;
    const exists = wishStore.current.some(x => x.id === w.id);
    const err = await commitWishes(cur => {
      if (exists) return upsertWish(cur, { ...w, updatedAt: new Date().toISOString() });
      const r = addWishes(cur, [w]);
      if (!r.added.length) { dup = r.skipped[0] && cur.find(x => sameWish(x, w)); return cur; }
      return r.list;
    });
    if (err) return err;
    if (dup) return `È già nella Wishlist: «${dup.title}»${dup.issueNumber != null ? ` n. ${dup.issueNumber}` : ''}.`;
    setNotice(exists ? 'Desiderio aggiornato.' : `«${w.title}» aggiunto alla Wishlist.`);
    setOverlay(exists ? { name: 'desiderio', id: w.id, back } : back);
    return null;
  };

  let content: React.ReactNode;
  if (overlay?.name === 'scheda') {
    const o = overlay;
    content = (
      <Editor
        key={o.item.id}
        initial={o.item} isNew={o.isNew} parsed={o.parsed} info={o.info}
        onSave={(i, p) => (o.wishId ? acquireFromWish(i, o.wishId, p ?? o.parsed, o.info) : onSave(i, p))}
        onCancel={() => setOverlay(o.isNew ? null : { name: 'volume', id: o.item.id })}
        onDelete={() => { persist(itemsStore.current.filter(i => i.id !== o.item.id)); setOverlay(null); }}
      />
    );
  } else if (overlay?.name === 'volume') {
    const it = items.find(i => i.id === overlay.id);
    content = it
      ? <VolumeDetail item={it} onBack={() => setOverlay(null)} onOpenSeries={openSeries}
          onEdit={() => setOverlay({ name: 'scheda', item: it, isNew: false })}
          onAcquire={() => setOverlay({ name: 'acquisizione', item: it, isNew: false })}
          onManagePhotos={() => setOverlay({ name: 'foto', id: it.id })} />
      : null;
  } else if (overlay?.name === 'acquisizione') {
    const o = overlay;
    content = (
      <Acquisition key={o.item.id} item={o.item} isNew={o.isNew} info={o.info} collection={items}
        onDone={i => (o.wishId ? acquireFromWish(i, o.wishId, o.parsed, o.info) : onSave(i, o.parsed))}
        onManual={i => setOverlay({ name: 'scheda', item: i, isNew: o.isNew, parsed: o.parsed, info: o.info, wishId: o.wishId })}
        onCancel={() => setOverlay(o.wishId ? { name: 'desiderio', id: o.wishId, back: null } : o.isNew ? null : { name: 'volume', id: o.item.id })} />
    );
  } else if (overlay?.name === 'foto') {
    const it = items.find(i => i.id === overlay.id);
    content = it ? <PhotoManager item={it} onSave={i => onSave(i)} onBack={() => setOverlay({ name: 'volume', id: it.id })} /> : null;
  } else if (overlay?.name === 'serie') {
    const o = overlay;
    content = <SeriesScreen items={items} wishes={wishes} seriesKey={o.key} onOpen={openVolume} onBack={() => setOverlay(o.back)} onAdd={() => go('aggiungi')}
      onAddWishes={addSeriesWishes} onOpenWish={openWish} />;
  } else if (overlay?.name === 'desiderio') {
    const o = overlay;
    const w = wishes.find(x => x.id === o.id);
    content = w ? (
      <WishDetail wish={w} items={items} onBack={() => setOverlay(o.back)} onAcquire={() => startWishAcquisition(w)}
        onEdit={() => setOverlay({ name: 'desiderio-modulo', initial: w, back: o.back, title: 'Modifica desiderio', allowSearch: false })}
        onOpenSeries={openSeries}
        onRemove={async () => { const e = await commitWishes(cur => removeWish(cur, w.id)); if (!e) { setNotice(`«${w.title}» rimosso dalla Wishlist.`); setOverlay(o.back); } return e; }} />
    ) : (
      <View style={{ padding: 16 }}><Text style={s.empty}>Desiderio non più presente nella Wishlist.</Text><Pressable onPress={() => setOverlay(o.back)}><Text style={s.linkText}>‹ Indietro</Text></Pressable></View>
    );
  } else if (overlay?.name === 'desiderio-modulo') {
    const o = overlay;
    content = <WishForm key={o.initial?.id ?? 'nuovo'} initial={o.initial} title={o.title} allowSearch={o.allowSearch !== false} makeId={newId}
      onSave={w => saveWishForm(w, o.back)} onCancel={() => setOverlay(o.initial && wishStore.current.some(x => x.id === o.initial!.id) ? { name: 'desiderio', id: o.initial.id, back: o.back } : o.back)} />;
  } else if (overlay?.name === 'verifica') {
    const o = overlay;
    const w = wishes.find(x => x.id === o.wishId);
    content = w ? (
      <TransferVerify item={o.item} wish={w} check={finalCheck(o.item, w)} busy={transferBusy}
        onConfirmLink={() => acquireFromWish(o.item, o.wishId, o.parsed, o.info, 'link')}
        onSaveUnlinked={() => acquireFromWish(o.item, o.wishId, o.parsed, o.info, 'unlinked')}
        onBack={() => setOverlay({ name: 'acquisizione', item: o.item, isNew: true, parsed: o.parsed, info: o.info, wishId: o.wishId })} />
    ) : null;
  } else if (tab === 'home') {
    content = <Home items={items} onOpen={openVolume} onOpenSeries={openSeries} onScan={() => go('aggiungi')} onSearch={q => { setQuery(q); setTab('libreria'); }}
      onOpenLibrary={() => go('libreria')} onOpenSeriesList={openSeriesList} navSpace={navSpace} />;
  } else if (tab === 'libreria') {
    content = <Library items={items} initialQuery={query} initialView={libNav.view} initialSeriesFilter={libNav.filter} navKey={libNav.key} onExport={exportAll}
      onOpen={openVolume} onOpenSeries={openSeries} navSpace={navSpace} />;
  } else if (tab === 'aggiungi') {
    content = <Scanner items={items} wishes={wishes} onOpenExisting={openVolume}
      onOpenWish={w => { setTab('wishlist'); setOverlay({ name: 'desiderio', id: w.id, back: null }); }}
      onAddWish={w => setOverlay({ name: 'desiderio-modulo', initial: w, back: null, title: 'Aggiungi alla Wishlist', allowSearch: false })}
      onResult={(item, parsed, info, wishId) => setOverlay({ name: 'acquisizione', item, isNew: true, parsed, info, wishId })} />;
  } else if (tab === 'wishlist') {
    content = <WishlistScreen wishes={wishes} items={items} status={wishStatus} onOpenWish={openWish} onOpenSeries={openSeries} navSpace={navSpace}
      onAdd={() => setOverlay({ name: 'desiderio-modulo', back: null })} />;
  } else {
    content = <ProfileScreen fontInfo={fontInfo} navSpace={navSpace} />;
  }

  const TABS: { k: Tab; label: string; icon?: 'home' | 'libreria' | 'wishlist' | 'profilo' }[] = [
    { k: 'home', label: 'Home', icon: 'home' }, { k: 'libreria', label: 'Libreria', icon: 'libreria' }, { k: 'aggiungi', label: '+' }, { k: 'wishlist', label: 'Wishlist', icon: 'wishlist' }, { k: 'profilo', label: 'Profilo', icon: 'profilo' },
  ];

  const showTabs = !overlay || overlay.name === 'volume' || overlay.name === 'serie' || overlay.name === 'desiderio';
  const onHome = !overlay && tab === 'home';
  // P000-C07: Champagne Crystal (sfondo, area sfocabile, velo, barra flottante) su Home, Profilo, (R03) Libreria e (R04) Wishlist.
  const glassScreen = onHome || (!overlay && (tab === 'profilo' || tab === 'libreria' || tab === 'wishlist'));
  // Voci del footer: identiche ovunque; sulla Home vanno nella barra in vetro flottante (P000).
  const tabItems = (accent: string, accentText: string, soft: string, label?: { on: TextStyle; off: TextStyle }) => TABS.map(t => {
    const active = (!overlay && tab === t.k) || ((overlay?.name === 'volume' || overlay?.name === 'serie') && t.k === 'libreria') || (overlay?.name === 'desiderio' && t.k === 'wishlist');
    return t.k === 'aggiungi' ? (
      <Pressable key={t.k} onPress={() => go('aggiungi')} style={s.tab} accessibilityLabel="Aggiungi un volume">
        <View style={s.tabPlus}><Text style={s.tabPlusText}>+</Text></View>
      </Pressable>
    ) : (
      <Pressable key={t.k} onPress={() => go(t.k)} style={s.tab} accessibilityRole="tab" accessibilityState={{ selected: active }} aria-selected={active}>
        <NavIcon name={t.icon!} color={active ? accent : soft} />
        <Text maxFontSizeMultiplier={label ? TYPE.nav.maxScale : undefined} style={[s.tabText, { color: active ? accentText : soft }, label ? (active ? label.on : label.off) : null]}>{t.label}</Text>
      </Pressable>
    );
  });
  return (
    <View style={[s.root, { paddingTop: glassScreen ? 0 : insets.top, paddingBottom: showTabs ? 0 : insets.bottom }]}>
      <StatusBar style={C.dark ? 'light' : 'dark'} />
      {/* P000-C04: sulla Home sfondo e contenuti stanno in un'unica area sfocabile, letta dalla barra flottante (che resta fuori).
          C06: sulla Home l'area occupa tutto lo schermo; la Home applica da sé l'inset superiore e i contenuti
          che scorrono sotto la barra di stato sfumano nel velo TopScrim. */}
      <BlurStage active={glassScreen} style={{ flex: 1 }}>
        {glassScreen && <Wallpaper id={glass.wallpaper} dark={glass.t.dark} width={win.width} height={Math.max(win.height, 1) + insets.top + insets.bottom} blurSource />}
        {notice && <Text accessibilityLiveRegion="polite" style={[s.info, { marginHorizontal: 16, marginTop: glassScreen ? insets.top : undefined }]} onPress={() => setNotice(null)}>{notice}  (tocca per chiudere)</Text>}
        <View style={s.body}>{content}</View>
        {glassScreen && <TopScrim height={insets.top + HOME_LAYOUT.topScrim} />}
      </BlurStage>
      {showTabs && !glassScreen && (
        <View style={[s.tabs, { paddingBottom: insets.bottom }]} accessibilityRole="tablist">
          {tabItems(C.accent, C.accent, C.soft)}
        </View>
      )}
      {glassScreen && <GlassNavigation bottomInset={insets.bottom} onFootprint={setNavSpace}>{tabItems(glass.m.text.navActive, glass.m.text.navActive, glass.m.text.soft, { on: { ...gtx.navActive, ...ty.nav }, off: { ...gtx.soft, ...ty.nav } })}</GlassNavigation>}
    </View>
  );
}

/* ---------------- Scanner ---------------- */

type ScanOpts = { decided?: boolean; copyOf?: LibraryItem; variant?: boolean; fromWish?: WishlistItem };

function Scanner({ items, wishes, onResult, onOpenExisting, onOpenWish, onAddWish }: {
  items: LibraryItem[]; wishes: WishlistItem[];
  onResult: (i: LibraryItem, p?: ParsedCode, info?: string, wishId?: string) => void; onOpenExisting: (i: LibraryItem) => void;
  onOpenWish: (w: WishlistItem) => void; onAddWish: (w: WishlistItem) => void;
}) {
  // C07-R04: dopo l'identificazione si controllano Libreria e Wishlist (dati locali, anche offline) e si sceglie la destinazione.
  const [decision, setDecision] = useState<{ parsed: ParsedCode; check: CheckResult; preview?: LibraryItem; info?: string } | null>(null);
  const { s, C } = useUI();
  const [perm, requestPerm] = useCameraPermissions();
  const [busy, setBusy] = useState<string | null>(null);
  const [manual, setManual] = useState('');
  const [addon, setAddon] = useState('');
  const [pending, setPending] = useState<ParsedCode | null>(null); // codice che aspetta il numero dell'uscita
  const [msg, setMsg] = useState<string | null>(null);
  const [hasKey, setHasKey] = useState(false);
  const locked = useRef(false);

  useEffect(() => { getVisionKey().then(k => setHasKey(Boolean(k))); }, []);

  const reset = () => { setBusy(null); setPending(null); setAddon(''); setManual(''); locked.current = false; };

  const finish = async (parsed: ParsedCode, opts: ScanOpts = {}) => {
    if (parsed.category === 'INVALID') { setBusy(null); setPending(null); locked.current = false; setMsg(parsed.note); return; }
    // 1) Controllo locale prima del lookup: posseduto, desiderato o incerto → scelta esplicita (nessuna fusione automatica).
    if (!opts.decided) {
      const first = checkCode(parsed, items, wishes);
      if (first.scenario !== 'nuovo') { setDecision({ parsed, check: first }); setPending(null); setAddon(''); setManual(''); return; }
    }
    setDecision(null);
    setBusy('Cerco i dati…');
    const { results, errors, sharedBy } = await lookup(parsed);
    const now = new Date().toISOString();
    const dup = opts.copyOf;
    let item: LibraryItem = opts.fromWish ? itemFromWish(opts.fromWish, newId(), now) : {
      id: newId(), kind: parsed.guessedKind, title: '', issueNumber: parsed.issueNumber,
      code: parsed.main, addon: parsed.addon, category: parsed.category, isbn13: parsed.isbn13, isbn10: parsed.isbn10, issn: parsed.issn,
      channel: parsed.category === 'IT_NEWSSTAND_ISSN' ? 'edicola' : undefined,
      source: results[0]?.source ?? 'manuale', addedAt: now,
    };
    if (opts.fromWish) item = { ...item, code: parsed.main, addon: parsed.addon, category: parsed.category, isbn13: parsed.isbn13 ?? item.isbn13, isbn10: parsed.isbn10 ?? item.isbn10, issn: parsed.issn ?? item.issn, issueNumber: item.issueNumber ?? parsed.issueNumber };
    for (const r of results) item = fillEmpty(item, r);
    if (dup) {
      // Nuova copia della stessa identità: riusa i dati dell'opera, dell'edizione e della variant, mai quelli personali.
      const { id: _i, addedAt: _a, updatedAt: _u, condition: _c, readStatus: _r, rating: _ra, purchaseDate: _pd, purchaseSource: _ps, purchasePrice: _pp,
        estimatedValue: _e, location: _l, notes: _n, photos: _ph, source: _s, sources: _ss, fromWishId: _fw, ...bib } = dup;
      item = fillEmpty(item, { ...bib, source: 'manuale' });
      item.isVariant = dup.isVariant; item.variantDescription = dup.variantDescription;
    }
    if (opts.variant) { item.isVariant = true; item.variantDescription = undefined; }
    if (results.length && !opts.fromWish) {
      const all = results.flatMap(r => r.categories ?? []);
      const refined = refineKind(parsed, { publisher: [item.publisher, item.imprint].filter(Boolean).join(' '), categories: all, title: item.title });
      item.kind = bestKind(results.find(r => r.kind)?.kind, refined);
    }
    // Serie già in collezione con il nome breve: si riusa quello (es. "Zombie 100" invece del titolo completo).
    if (item.series) item.series = matchExistingSeries(item.series, item, items);
    // Volume di una serie già in collezione: eredita i dati comuni (editore, autori, tipologia, totale…).
    const inherited = inheritFromSeries(item, items);
    item = inherited.item;
    const info = [
      parsed.note,
      sharedBy ? `Trovato nell'archivio comune: scheda completata da ${sharedBy} ${sharedBy === 1 ? 'persona' : 'persone'}.` : '',
      results.length ? `Dati da ${results.map(r => SOURCE_LABEL[r.source]).join(' + ')}. Completezza scheda ${dnaCompleteness(item)}%. Con le foto completi edizione, stampa e sinossi.` : 'Nessun dato trovato online: acquisisci le foto o continua senza.',
      inherited.filled.length ? `Completato con i dati della serie: ${inherited.filled.map(k => INHERIT_LABEL[k] ?? k).join(', ')}.` : '',
      dup ? `Nuova copia di "${dup.title}" (${identityLabel(dup)}): la scheda si compila dai dati che hai già.` : '',
      opts.variant ? 'Nuova variant: indica la descrizione della variant nella scheda.' : '',
      opts.fromWish ? 'Acquisizione dalla Wishlist: il desiderio si rimuove solo dopo il salvataggio della copia e la verifica dell\'identità.' : '',
      errors.length ? `Errori: ${errors.join('; ')}` : '',
    ].filter(Boolean).join('\n');
    reset();
    // Copia esplicita, nuova variant scelta dall'utente o acquisizione di un desiderio: si va diretti all'acquisizione.
    if (dup || opts.fromWish || opts.variant) { onResult(item, parsed, info, opts.fromWish?.id); return; }
    // 2) Secondo controllo dopo l'identificazione (serie e numero, desideri senza codice); poi scenario A con le due destinazioni.
    const second = opts.decided ? { scenario: 'nuovo' as const, owned: [], wished: [], reasons: [] } : checkVolume(item, items, wishes);
    setDecision({ parsed, check: second, preview: item, info });
  };

  const handleCode = (text: string, isQr: boolean) => {
    const parsed = parseCode(text, { isQr });
    // Il supplemento (EAN-2/EAN-5) non viene letto dalla fotocamera: lo chiediamo per periodici e comics USA.
    if ((parsed.category === 'IT_NEWSSTAND_ISSN' || parsed.category === 'USA_COMIC_UPC') && !parsed.addon) { setPending(parsed); return; }
    finish(parsed);
  };

  const onScan = (r: BarcodeScanningResult) => {
    if (locked.current || pending || busy || decision) return;
    locked.current = true;
    handleCode(r.data, r.type === 'qr');
  };

  // Senza codice: si apre l'acquisizione fotografica con una scheda vuota (copertina, retro, crediti).
  const coverPhoto = () => {
    const item: LibraryItem = { id: newId(), kind: 'altro', title: '', source: 'manuale', addedAt: new Date().toISOString() };
    onResult(item, undefined, undefined);
  };

  const d = decision;
  const handlers: ChoiceHandlers | null = d ? {
    onAddToLibrary: () => { if (!d.preview) return; setDecision(null); locked.current = false; onResult(d.preview, d.parsed, d.info); },
    onAddToWishlist: () => { if (!d.preview) return; setDecision(null); locked.current = false; onAddWish(wishFromItem(d.preview, newId(), new Date().toISOString(), 'scansione')); },
    onOpenCopy: i => { setDecision(null); locked.current = false; onOpenExisting(i); },
    onAddCopy: g => finish(d.parsed, { decided: true, copyOf: g.items[0] }),
    onOtherVariant: () => finish(d.parsed, { decided: true, variant: true }),
    onWishOtherVariant: g => { setDecision(null); locked.current = false; onAddWish(wishFromItem(g.items[0], newId(), new Date().toISOString(), 'scansione', { kind: 'variant' })); },
    onOpenWish: w => { setDecision(null); locked.current = false; onOpenWish(w); },
    onAcquireWish: w => {
      if (d.preview) {
        // Volume già identificato: dati letti + dati del desiderio (senza sovrascrivere), id stabile della copia.
        const base = itemFromWish(w, d.preview.id, d.preview.addedAt);
        const merged = fillEmpty({ ...d.preview, isVariant: d.preview.isVariant ?? base.isVariant, variantDescription: d.preview.variantDescription ?? base.variantDescription }, { ...base, source: base.source } as never);
        setDecision(null); locked.current = false; onResult(merged, d.parsed, d.info, w.id);
      } else finish(d.parsed, { decided: true, fromWish: w });
    },
    onEnterAddon: (d.parsed.category === 'IT_NEWSSTAND_ISSN' || d.parsed.category === 'USA_COMIC_UPC') && !d.parsed.addon ? () => { setDecision(null); setPending(d.parsed); } : undefined,
    onTreatAsNew: () => (d.preview ? setDecision({ ...d, check: { scenario: 'nuovo', owned: [], wished: [], reasons: [] } }) : finish(d.parsed, { decided: true })),
    onCancel: () => { setDecision(null); reset(); },
  } : null;

  if (!perm) return <ActivityIndicator style={{ marginTop: 40 }} />;

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        <Text style={[s.h1, { paddingHorizontal: 16, paddingTop: 12 }]}>Aggiungi</Text>
        <Text style={[s.small, { paddingHorizontal: 16 }]}>Inquadra il codice a barre sul retro del volume.</Text>
        {d && handlers ? <AcquireChoice check={d.check} preview={d.preview} info={d.info} h={handlers} /> : null}
        {perm.granted ? (
          <View style={s.camWrap}>
            <CameraView
              style={StyleSheet.absoluteFill}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'qr'] }}
              onBarcodeScanned={pending || busy || decision ? undefined : onScan}
            />
            <View style={s.aim} pointerEvents="none" />
            {busy && <View style={s.busy}><ActivityIndicator color="#fff" /><Text style={s.busyText}>{busy}</Text></View>}
          </View>
        ) : (
          <Pressable style={[s.btn, { marginHorizontal: 16 }]} onPress={requestPerm}><Text style={s.btnText}>Consenti l'uso della fotocamera</Text></Pressable>
        )}

        {msg && <Text style={s.warn} onPress={() => setMsg(null)}>{msg}  (tocca per chiudere)</Text>}

        {pending && (
          <View style={s.card}>
            <Text style={s.cardTitle}>{pending.category === 'IT_NEWSSTAND_ISSN' ? 'Numero dell\'uscita' : 'Supplemento a 5 cifre'}</Text>
            <Text style={s.small}>{pending.note}</Text>
            <TextInput value={addon} onChangeText={setAddon} keyboardType="number-pad" placeholder={pending.category === 'IT_NEWSSTAND_ISSN' ? 'es. 07 o 00712' : 'es. 01211'} placeholderTextColor={C.soft} style={[s.input, { marginHorizontal: 0 }]} autoFocus />
            <View style={s.rowBtns}>
              <Pressable style={[s.btn, s.btnGhost]} onPress={() => finish(pending)}><Text style={s.btnGhostText}>Salta</Text></Pressable>
              <Pressable style={s.btn} onPress={() => finish(parseCode(pending.main, { addon }))}><Text style={s.btnText}>Continua</Text></Pressable>
            </View>
          </View>
        )}

        <View style={s.card}>
          <Text style={s.cardTitle}>Codice a mano</Text>
          <Text style={s.small}>ISBN, EAN o UPC. Puoi aggiungere il numero piccolo dopo uno spazio.</Text>
          <TextInput value={manual} onChangeText={setManual} keyboardType="number-pad" placeholder="es. 9788822627314" placeholderTextColor={C.soft} style={[s.input, { marginHorizontal: 0 }]} accessibilityLabel="Codice a mano" />
          <Pressable style={s.btn} onPress={() => manual.trim() && handleCode(manual, false)}><Text style={s.btnText}>Cerca</Text></Pressable>
        </View>

        <View style={s.card}>
          <Text style={s.cardTitle}>Senza codice? Usa le foto</Text>
          <Text style={s.small}>{hasKey ? 'L\'AI legge titolo, numero, autori ed editore dalla foto.' : 'La foto viene salvata e compili tu i dati. Con la chiave Gemini (Impostazioni) l\'AI li legge da sola.'}</Text>
          <Pressable style={s.btn} onPress={coverPhoto}><Text style={s.btnText}>Inizia con le foto</Text></Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
