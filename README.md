# P000-C00 — Liquid Glass Technical Playground

Ambiente **sperimentale e isolato**. Non fa parte dell'app Libreria Digitale e non va integrato.

- Expo SDK 58 (React Native 0.88, New Architecture)
- `App.tsx`: playground completo (sfondo temporaneo, pannello statistiche, card copertina, ricerca, barra di navigazione flottante, Inter / Inter Tight, chiaro/scuro, cursori blur e opacità, confronto blur reale / simulato / fallback opaco, pannello Diagnostica)
- `singoli/`: prove isolate di una tecnologia per volta
  - T1 expo-blur · T2 expo-font + Inter/Inter Tight · T3 safe-area-context · T4 boxShadow/inset/gradienti (nessuna dipendenza) · T5 immagini come asset
- `assets/`: sfondi di prova 1440×3120 JPEG (~165 KB) e copertina di prova. **Temporanei**: non vanno trasferiti nell'app principale.

Dipendenze: expo-blur ~58.0.6, expo-font ~58.0.12, react-native-safe-area-context ~5.11.1, @expo-google-fonts/inter 0.4.3, @expo-google-fonts/inter-tight 0.4.2.
Non usati per scelta: React Native Skia, expo-glass-effect.
