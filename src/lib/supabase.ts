import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = () => {
  return supabaseUrl !== '' && supabaseAnonKey !== '' && supabaseUrl.startsWith('http');
};

const PLACEHOLDER_URL = 'https://placeholder.supabase.co';
const PLACEHOLDER_KEY = 'placeholder-anon-key';

const url = isSupabaseConfigured() ? supabaseUrl : PLACEHOLDER_URL;
const key = isSupabaseConfigured() ? supabaseAnonKey : PLACEHOLDER_KEY;

export const supabase = createClient(url, key);

// For saving as the page closes. The normal client looks up the session before every request,
// and the page is gone before that finishes, so this one is handed the token in advance.
// keepalive lets the request outlive the page. Browsers limit how much can be sent that way,
// hence the fallback.
let accessToken: string | null = null;
if (isSupabaseConfigured()) {
  supabase.auth.onAuthStateChange((_event, session) => { accessToken = session?.access_token ?? null; });
}
export const supabaseOnExit = createClient(url, key, {
  accessToken: async () => accessToken,
  global: { fetch: (input, init) => fetch(input, { ...init, keepalive: true }).catch(() => fetch(input, init)) },
});
