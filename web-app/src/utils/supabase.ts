import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export const ROOT_DOMAIN = 'budiutomo.id';
export const LANDING_ORIGIN = 'https://budiutomo.id';
export const APP_ORIGIN = 'https://aktivitasku.budiutomo.id';

export function isBudiUtomoDomain(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === ROOT_DOMAIN || host.endsWith(`.${ROOT_DOMAIN}`);
}

export function isLandingHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return host === ROOT_DOMAIN || host === `www.${ROOT_DOMAIN}`;
}

export function isAppSubdomainHost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname.toLowerCase() === `aktivitasku.${ROOT_DOMAIN}`;
}

const COOKIE_CHUNK_SIZE = 3200;

function getCookieRaw(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
  return match ? match[1] : null;
}

function setCookieRaw(name: string, value: string, maxAgeSeconds = 60 * 60 * 24 * 365): void {
  if (typeof document === 'undefined') return;
  const domainAttr = isBudiUtomoDomain() ? `; domain=.${ROOT_DOMAIN}` : '';
  const secureAttr = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${value}${domainAttr}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax${secureAttr}`;
}

function deleteCookieRaw(name: string): void {
  if (typeof document === 'undefined') return;
  const domainAttr = isBudiUtomoDomain() ? `; domain=.${ROOT_DOMAIN}` : '';
  const secureAttr = window.location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${name}=${domainAttr}; path=/; max-age=0; SameSite=Lax${secureAttr}`;
}

const crossSubdomainStorage = {
  getItem(key: string): string | null {
    if (!isBudiUtomoDomain()) {
      return window.localStorage.getItem(key);
    }

    const chunkCountRaw = getCookieRaw(`${key}.chunks`);
    if (chunkCountRaw) {
      const count = parseInt(chunkCountRaw, 10);
      if (!Number.isNaN(count) && count > 0) {
        let combined = '';
        for (let i = 0; i < count; i++) {
          const part = getCookieRaw(`${key}.${i}`);
          if (part === null) return null;
          combined += part;
        }
        try {
          return decodeURIComponent(combined);
        } catch {
          return combined;
        }
      }
    }

    const single = getCookieRaw(key);
    if (single !== null) {
      try {
        return decodeURIComponent(single);
      } catch {
        return single;
      }
    }

    return window.localStorage.getItem(key);
  },

  setItem(key: string, value: string): void {
    if (!isBudiUtomoDomain()) {
      window.localStorage.setItem(key, value);
      return;
    }

    const prevCount = parseInt(getCookieRaw(`${key}.chunks`) || '0', 10) || 0;
    const encoded = encodeURIComponent(value);
    const totalChunks = Math.max(1, Math.ceil(encoded.length / COOKIE_CHUNK_SIZE));

    for (let i = 0; i < totalChunks; i++) {
      const slice = encoded.slice(i * COOKIE_CHUNK_SIZE, (i + 1) * COOKIE_CHUNK_SIZE);
      setCookieRaw(`${key}.${i}`, slice);
    }
    setCookieRaw(`${key}.chunks`, String(totalChunks));

    for (let i = totalChunks; i < prevCount; i++) {
      deleteCookieRaw(`${key}.${i}`);
    }

    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore storage quota errors
    }
  },

  removeItem(key: string): void {
    if (isBudiUtomoDomain()) {
      const prevCount = parseInt(getCookieRaw(`${key}.chunks`) || '0', 10) || 0;
      const limit = Math.max(prevCount, 10);
      for (let i = 0; i < limit; i++) {
        deleteCookieRaw(`${key}.${i}`);
      }
      deleteCookieRaw(`${key}.chunks`);
      deleteCookieRaw(key);
    }
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore
    }
  },
};

const ROLE_STORAGE_KEY = 'BUDI_UTOMO_USER_ROLE';

export function getSharedUserRole(): string | null {
  return crossSubdomainStorage.getItem(ROLE_STORAGE_KEY);
}

export function setSharedUserRole(role: string | null): void {
  if (role) {
    crossSubdomainStorage.setItem(ROLE_STORAGE_KEY, role);
  } else {
    crossSubdomainStorage.removeItem(ROLE_STORAGE_KEY);
  }
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: crossSubdomainStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
