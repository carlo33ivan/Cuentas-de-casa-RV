// Pega aquí la URL y la llave pública (anon / publishable) de tu proyecto de Supabase:
// Supabase → Project Settings → API (o Data API).
// La llave anon es pública por diseño; la seguridad la dan las políticas RLS de supabase.sql.
// ¡Nunca pongas aquí la llave service_role / secret!
// Mientras esté vacío, la app funciona solo en este teléfono (modo local).
export const SUPABASE = {
  url: 'https://alawksiimrwnjpfcdxsr.supabase.co',
  anonKey: 'sb_publishable__7jRXzNv-mnUkrxl-1R8Yw_Y9HFGtI7',
};
