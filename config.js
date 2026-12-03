// Paste your Supabase project's values here (Supabase > Project Settings > API).
// The anon/public key is meant to be public: the database's access rules protect the data.
// NEVER put the "service_role" key here.
window.TRACKER_CONFIG = {
  SUPABASE_URL: "https://oqujxkwcpfygtfbhiysv.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_Fz6cvM3BVwZCqtJbwMG5Aw_o8cz05l4",
  COMPANY_NAME: "THL",
  // Older accounts were made with a name only. Internally each name became a login id like
  // "ravi.kumar@worklog.internal". Don't change this, or those logins stop working.
  LOGIN_DOMAIN: "worklog.internal",
  // true = those older accounts must link and verify a real email before they can continue.
  // Turn on only after the Supabase email settings in README are done, or people get stuck.
  REQUIRE_EMAIL_LINK: true
};
