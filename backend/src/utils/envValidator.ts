import { logger } from './logger';

interface EnvVarSpec {
  name: string;
  required: boolean;
  placeholder?: string;  // If the value matches this, it's considered unset
  description: string;
}

const ENV_SPECS: EnvVarSpec[] = [
  { name: 'GROQ_API_KEY', required: false, placeholder: 'your_groq_api_key_here', description: 'Groq AI API key(s), comma-separated or pasted in Settings (https://console.groq.com/keys)' },
  { name: 'OPENROUTER_API_KEY', required: false, placeholder: 'your_openrouter_api_key_here', description: 'OpenRouter API key(s) fallback (https://openrouter.ai/keys)' },
  { name: 'GOOGLE_CLIENT_ID', required: true, placeholder: 'your_google_client_id', description: 'Google OAuth Client ID' },
  { name: 'GOOGLE_CLIENT_SECRET', required: true, placeholder: 'your_google_client_secret', description: 'Google OAuth Client Secret' },
  { name: 'SUPABASE_URL', required: true, placeholder: 'your-project-id', description: 'Supabase project URL' },
  { name: 'SUPABASE_SERVICE_ROLE_KEY', required: true, placeholder: 'your_service_role_key', description: 'Supabase service role key' },
  { name: 'SERPER_API_KEY', required: true, placeholder: 'your_serper_api_key_here', description: 'Serper.dev API key for Google search' },
  { name: 'FRONTEND_URL', required: false, description: 'Comma-separated allowed frontend origins for CORS' },
  { name: 'BACKEND_URL', required: false, description: 'Backend base URL for tracking pixels and links' },
  { name: 'CALENDLY_API_TOKEN', required: false, placeholder: 'your_calendly_pat_here', description: 'Calendly Personal Access Token' },
  { name: 'N8N_WEBHOOK_URL', required: false, description: 'n8n webhook URL for email routing (optional)' },
  { name: 'TRACKING_SECRET', required: false, placeholder: 'generate_a_random_hex_string_here', description: 'HMAC secret for signed tracking tokens' },
];

/**
 * Validates that all required environment variables are set and not placeholder values.
 * Logs warnings for optional vars that are missing.
 * Throws on missing required vars in production; logs errors in development.
 */
export function validateEnv(): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const isProduction = process.env.NODE_ENV === 'production';

  for (const spec of ENV_SPECS) {
    const value = process.env[spec.name];

    if (!value || value.trim() === '') {
      if (spec.required) {
        errors.push(`Missing required env var: ${spec.name} — ${spec.description}`);
      } else {
        warnings.push(`Optional env var not set: ${spec.name} — ${spec.description}`);
      }
      continue;
    }

    // Check for placeholder values left from .env.example
    if (spec.placeholder && value.includes(spec.placeholder)) {
      if (spec.required) {
        errors.push(`${spec.name} still has placeholder value. Update it with real credentials.`);
      } else {
        warnings.push(`${spec.name} appears to have a placeholder value.`);
      }
    }
  }

  // Generate TRACKING_SECRET if missing (auto-generate for dev convenience)
  if (!process.env.TRACKING_SECRET || process.env.TRACKING_SECRET === 'generate_a_random_hex_string_here') {
    if (isProduction) {
      errors.push('TRACKING_SECRET must be set in production. Generate with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    } else {
      const crypto = require('crypto');
      process.env.TRACKING_SECRET = crypto.randomBytes(32).toString('hex');
      warnings.push('TRACKING_SECRET auto-generated for development. Set it explicitly for production.');
    }
  }

  // Log results
  for (const w of warnings) {
    logger.warn(`[EnvValidator] ${w}`);
  }
  for (const e of errors) {
    logger.error(`[EnvValidator] ${e}`);
  }

  if (errors.length > 0) {
    const msg = `Environment validation failed with ${errors.length} error(s). See logs above.`;
    if (isProduction) {
      throw new Error(msg);
    } else {
      logger.error(`[EnvValidator] ${msg} (continuing in development mode)`);
    }
  } else {
    logger.info(`[EnvValidator] All environment variables validated successfully.`);
  }

  return { valid: errors.length === 0, errors, warnings };
}
