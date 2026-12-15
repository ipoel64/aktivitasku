import React, { useEffect } from 'react';
import { View, ActivityIndicator, Text } from 'react-native';
import { router } from 'expo-router';

export default function BiodataRedirectScreen() {
  useEffect(() => {
    router.replace('/(tabs)/profile');
  }, []);

  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#ffffff' }}>
      <ActivityIndicator size="large" color="#2563eb" />
      <Text style={{ marginTop: 12, color: '#64748b', fontSize: 13 }}>
        Membuka halaman Profil & Biodata...
      </Text>
    </View>
  );
}
