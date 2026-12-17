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

const DEFAULT_PROFILE: TenantProfile = {
  name: process.env.TENANT_NAME || 'Mrityy Dev',
  title: process.env.TENANT_TITLE || 'Founder & Lead Developer',
  agencyName: process.env.TENANT_AGENCY_NAME || 'DevCraft Studio',
  portfolioUrl: process.env.TENANT_PORTFOLIO_URL || 'https://mritify.online',
  calendlyFallbackUrl: process.env.TENANT_CALENDLY_URL || 'https://calendly.com/mritunjaydevv/30min',
  email: process.env.TENANT_EMAIL || '',
  phone: process.env.TENANT_PHONE || '',
  postalAddress: process.env.TENANT_POSTAL_ADDRESS || '',
};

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
        name: data.display_name || DEFAULT_PROFILE.name,
        title: data.title ?? DEFAULT_PROFILE.title,
        agencyName: data.agency_name || DEFAULT_PROFILE.agencyName,
        portfolioUrl: data.portfolio_url ?? DEFAULT_PROFILE.portfolioUrl,
        calendlyFallbackUrl: data.calendly_url ?? DEFAULT_PROFILE.calendlyFallbackUrl,
        email: data.email ?? DEFAULT_PROFILE.email,
        phone: data.phone ?? DEFAULT_PROFILE.phone,
        postalAddress: data.postal_address ?? DEFAULT_PROFILE.postalAddress,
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
