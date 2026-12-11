import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Si todavía no hay variables de entorno, la app funciona en modo local.
export const supabase = supabaseUrl && supabaseAnonKey
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

export const isSupabaseConfigured = Boolean(supabase);

/** Short-lived memory-only client: do not replace the operational session. */
export function createSupervisorReviewClient(){
 if(!isSupabaseConfigured)throw Error('Supabase no está configurado.');
 return createClient(supabaseUrl,supabaseAnonKey,{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'inventory-supervisor-review-'+crypto.randomUUID()}
 });
}
