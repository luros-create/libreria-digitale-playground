// T8: immagine come asset LOCALE della Snack (require), dichiarata nel link come ASSET.
import { useState } from 'react';
import { Image, Text, View } from 'react-native';

export default function App() {
  const [st, setSt] = useState('in caricamento');
  return (
    <View style={{ flex: 1, backgroundColor: '#111517', paddingTop: 60, paddingHorizontal: 20 }}>
      <Text style={{ color: '#F4F4F2', fontSize: 20, fontWeight: '800' }}>T8 asset locale</Text>
      <Text style={{ color: '#D4AE76', marginTop: 6 }}>require('./assets/bg-dark.jpg'): {st}</Text>
      <Image source={require('./assets/bg-dark.jpg')} resizeMode="cover" onLoad={() => setSt('caricata')}
        onError={e => setSt('errore: ' + e.nativeEvent.error)}
        style={{ marginTop: 16, width: '100%', aspectRatio: 1440 / 3120, borderRadius: 16 }} />
    </View>
  );
}
