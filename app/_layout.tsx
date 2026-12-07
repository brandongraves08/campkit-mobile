import { Stack } from 'expo-router';
import { SessionProvider } from '../src/auth/session-context';
import { TripsProvider } from '../src/trips/trips-context';
import { BagsProvider } from '../src/trips/bags-context';

export default function RootLayout() {
  return <SessionProvider><TripsProvider><BagsProvider><Stack screenOptions={{ headerShown: false }} /></BagsProvider></TripsProvider></SessionProvider>;
}
