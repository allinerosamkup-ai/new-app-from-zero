import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? '';
const supabasePublicKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ||
  import.meta.env.VITE_SUPABASE_ANON_KEY?.trim() ||
  '';

function hasValidHttpUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const supabaseUrl = hasValidHttpUrl(rawSupabaseUrl) ? rawSupabaseUrl : '';

function createOfflineSupabaseClient(): SupabaseClient {
  const unconfiguredError = () =>
    new Error(
      'Supabase não configurado neste ambiente. Defina VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY (ou VITE_SUPABASE_ANON_KEY).',
    );

  const emptyResult = Promise.resolve({ data: null, error: null });
  const queryBuilder: Record<string, unknown> = {
    select: () => queryBuilder,
    insert: () => queryBuilder,
    update: () => queryBuilder,
    upsert: () => queryBuilder,
    delete: () => queryBuilder,
    eq: () => queryBuilder,
    neq: () => queryBuilder,
    in: () => queryBuilder,
    order: () => queryBuilder,
    limit: () => queryBuilder,
    maybeSingle: () => emptyResult,
    single: () => emptyResult,
    then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      emptyResult.then(resolve, reject),
  };

  const mockClient = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({
        data: {
          subscription: {
            id: 'offline-stub',
            unsubscribe: () => {},
          },
        },
      }),
      refreshSession: async () => ({ data: { session: null, user: null }, error: null }),
      signInWithPassword: async () => ({ data: { session: null, user: null }, error: unconfiguredError() }),
      signUp: async () => ({ data: { session: null, user: null }, error: unconfiguredError() }),
      signInWithOAuth: async () => ({ data: { provider: 'google', url: null }, error: unconfiguredError() }),
      signOut: async () => ({ error: null }),
      resetPasswordForEmail: async () => ({ data: null, error: unconfiguredError() }),
      updateUser: async () => ({ data: { user: null }, error: unconfiguredError() }),
    },
    from: () => queryBuilder,
  };

  return mockClient as unknown as SupabaseClient;
}

export const isSupabaseConfigured = Boolean(supabaseUrl && supabasePublicKey);

if (!isSupabaseConfigured) {
  console.warn(
    '[AI Studio] Supabase config ausente (VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY) — usando stub em memória para boot.',
  );
}

export const supabase: SupabaseClient = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublicKey, {
      auth: {
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
      },
    })
  : createOfflineSupabaseClient();

