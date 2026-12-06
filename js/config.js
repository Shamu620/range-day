/* Range Day: online leaderboard settings.
   Paste your Supabase project's URL and anon (public) key here to turn on shared scores.
   Find both in Supabase: Project Settings > API (or the "Connect" button).
   Leave them empty and the game still works, with scores kept on each device only.
   The anon key is meant to be public; the database rules in supabase/schema.sql
   only let visitors ADD and READ results, never edit or delete them. */
window.RANGE_CONFIG = {
  SUPABASE_URL: 'https://jcbydqwphzlxzrgzopwz.supabase.co', // e.g. 'https://abcdefghijkl.supabase.co'
  SUPABASE_ANON_KEY: 'sb_publishable_bfzF6GnRXXBBjMkS2O-Vng_nu93-33J',    // e.g. 'eyJhbGciOi...'
  SEASON: 2
};
