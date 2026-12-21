import { supabase } from '../services/supabase';
import { logger } from './logger';

export interface TenantProfile {
  name: string;
  title: string;
  agencyName: string;
  portfolioUrl: string;
  calendlyFallbackUrl: string;
  email?: string;
  phone?: string;
  postalAddress?: string;
}

/** An env value copied from .env.example ("Your Agency", "your-website.com") is not a real value. */
const env = (name: string) => {
  const value = (process.env[name] || '').trim();
  return /\byour[\s_-]?(agency|name|website|company)\b|your-website|your-name/i.test(value) ? '' : value;
};

/** The Dev Scales details. Every field can be changed in Settings; these fill what was never saved. */
export const DEFAULT_PROFILE: TenantProfile = {
  name: env('TENANT_NAME') || 'The Dev Scales',
  title: env('TENANT_TITLE') || 'Lead Developer',
  agencyName: env('TENANT_AGENCY_NAME') || 'The Dev Scales',
  portfolioUrl: env('TENANT_PORTFOLIO_URL') || 'https://thedevscales.online',
  calendlyFallbackUrl: env('TENANT_CALENDLY_URL') || 'https://calendly.com/thedevscales-info/30min',
  email: env('TENANT_EMAIL') || 'info@thedevscales.online',
  phone: env('TENANT_PHONE') || '',
  postalAddress: env('TENANT_POSTAL_ADDRESS') || '',
};

/** Old saved values that are no longer right. They show and send as the current default instead. */
const RETIRED: Partial<Record<keyof TenantProfile, RegExp>> = {
  email: /^support@thedevscales\.online$/i,
  calendlyFallbackUrl: /^https?:\/\/(www\.)?calendly\.com\/thedevscale\/?$/i,
  agencyName: /^the\s?devscale$/i,
};

function current<K extends keyof TenantProfile>(key: K, saved: string | null | undefined, emptyMeansDefault = false): string {
  const fallback = String(DEFAULT_PROFILE[key] ?? '');
  if (saved === null || saved === undefined || (emptyMeansDefault && !saved)) return fallback;
  return RETIRED[key]?.test(saved.trim()) ? fallback : saved;
}

// In-memory cache per user
const profileCache = new Map<string, { profile: TenantProfile; expiry: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

/**
 * Retrieves the tenant profile for a given user.
 * Falls back to environment-based or hardcoded defaults.
 */
export async function getTenantProfile(userId?: string): Promise<TenantProfile> {
  // If no userId, return defaults
  if (!userId) return { ...DEFAULT_PROFILE };

  // Check cache
  const cached = profileCache.get(userId);
  if (cached && cached.expiry > Date.now()) {
    return cached.profile;
  }

  try {
    // Try loading from Supabase user_profiles table (if it exists)
    const { data, error } = await supabase
      .from('user_profiles')
      .select('*')
      .eq('user_id', userId)
      .maybeSingle();

    if (!error && data) {
      const profile: TenantProfile = {
        // An emptied field stays empty: only fields never saved use the defaults.
        name: current('name', data.display_name, true),
        title: current('title', data.title),
        agencyName: current('agencyName', data.agency_name, true),
        portfolioUrl: current('portfolioUrl', data.portfolio_url),
        calendlyFallbackUrl: current('calendlyFallbackUrl', data.calendly_url),
        email: current('email', data.email),
        phone: current('phone', data.phone),
        postalAddress: current('postalAddress', data.postal_address),
      };
      profileCache.set(userId, { profile, expiry: Date.now() + CACHE_TTL_MS });
      return profile;
    }
  } catch (err: any) {
    // Table may not exist yet — that's fine, use defaults
    logger.debug?.(`[TenantConfig] Could not load user_profiles for ${userId}: ${err.message}`);
  }

  // Return defaults and cache them
  const profile = { ...DEFAULT_PROFILE };
  profileCache.set(userId, { profile, expiry: Date.now() + CACHE_TTL_MS });
  return profile;
}

/**
 * Clears the profile cache for a specific user or all users.
 */
export function invalidateProfileCache(userId?: string) {
  if (userId) {
    profileCache.delete(userId);
  } else {
    profileCache.clear();
  }
}
