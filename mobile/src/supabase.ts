import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

// Session storage that never throws: falls back to memory if the native module is unavailable.
const memory = new Map<string, string>();
const storage = {
  async getItem(k: string) { try { return await AsyncStorage.getItem(k); } catch { return memory.get(k) ?? null; } },
  async setItem(k: string, v: string) { try { await AsyncStorage.setItem(k, v); } catch { memory.set(k, v); } },
  async removeItem(k: string) { try { await AsyncStorage.removeItem(k); } catch { memory.delete(k); } },
};

export const supabase = createClient(
  process.env.EXPO_PUBLIC_SUPABASE_URL!,
  process.env.EXPO_PUBLIC_SUPABASE_KEY!,
  { auth: { storage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false } }
);
