// The web build keeps the session where supabase-js does by default, in
// localStorage (the Content-Security-Policy in public/_headers is what guards
// it). The phones use secure storage (authStorage.ts).

export const authStorage = typeof localStorage === 'undefined' ? undefined : localStorage;
