/**
 * Service Knowledge Base
 * -----------------------
 * Concise, factual knowledge about each service the agency offers. These are
 * NOT marketing scripts — they are used as context so the AI understands what
 * each service actually is, what to research for it, and when it is genuinely
 * relevant. The AI must never copy this text verbatim into an email.
 */

export type ServiceKey =
  | 'website_development'
  | 'seo'
  | 'mobile_app'
  | 'virtual_assistant'
  | 'rpo_staffing'
  | 'content_writing'
  | 'digital_marketing';

export interface ServiceKnowledge {
  key: ServiceKey;
  label: string;
  /** One-line summary of what the service is. */
  summary: string;
  /** What the AI should investigate to judge relevance for this service. */
  researchFocus: string[];
  /** Concrete signals that make this service genuinely relevant. */
  relevantWhen: string[];
  /** Signals that mean this service is NOT the right angle. */
  notRelevantWhen: string[];
  /** Vocabulary/capabilities the AI may draw on when the service is chosen. */
  vocabulary: string[];
}

export const SERVICE_LABELS: Record<ServiceKey, string> = {
  website_development: 'Website Development / Revamp',
  seo: 'SEO',
  mobile_app: 'Mobile Application',
  virtual_assistant: 'Virtual Assistant',
  rpo_staffing: 'RPO / Staffing',
  content_writing: 'Content Writing',
  digital_marketing: 'Digital Marketing',
};

/**
 * Configurable business rule for SEO traffic thresholds. This is a RULE, never
 * an assumed fact. If reliable traffic data is unavailable, trafficStatus stays
 * "unknown" and the AI must not claim the threshold was crossed.
 */
export const TRAFFIC_THRESHOLD = {
  enabled: true,
  value: 5000,
  unit: 'visits/day',
} as const;

export const SERVICE_KNOWLEDGE: Record<ServiceKey, ServiceKnowledge> = {
  website_development: {
    key: 'website_development',
    label: SERVICE_LABELS.website_development,
    summary:
      'Design and build (or modernize) a business website: UX, responsiveness, performance, structure, conversion/lead flow, and maintainability.',
    researchFocus: [
      'Does a website exist and load?',
      'Design quality and how current it looks',
      'Mobile responsiveness and mobile navigation',
      'Navigation clarity and page structure',
      'CTA clarity and lead-generation / contact flow',
      'Content quality and trust elements',
      'Detectable technology / framework / CMS',
      'Obvious outdated implementation, broken pages, or UX friction',
      'Ecommerce functionality where applicable',
    ],
    relevantWhen: [
      'A concrete, observable UX/design/structure issue exists',
      'The site looks clearly outdated or template-like',
      'The mobile experience has a specific, verifiable friction point',
      'There is no clear path to enquiry / purchase',
    ],
    notRelevantWhen: [
      'The website is modern, fast, responsive, and converts well',
      'No specific issue can be observed (do not invent one)',
    ],
    vocabulary: [
      'responsive design', 'UX', 'page structure', 'conversion flow',
      'performance', 'CMS', 'custom web application', 'design system',
    ],
  },
  seo: {
    key: 'seo',
    label: SERVICE_LABELS.seo,
    summary:
      'Improve organic search visibility: ranking analysis, keyword research, on-page optimization, link building, technical SEO, and ongoing monitoring/reporting.',
    researchFocus: [
      'Search visibility for the business name and relevant keywords',
      'Observable page titles / meta information',
      'On-page content quality and structure',
      'Indexable content where observable',
      'Local SEO signals where applicable',
      'Competitor visibility where data is available',
      'Technical / mobile issues affecting search',
      'Organic traffic indicators ONLY if a reliable source exists',
    ],
    relevantWhen: [
      'The business has a good site/offering but weak search presence',
      'Observable on-page gaps (thin titles/meta, no keyword targeting)',
      'Local SEO gaps for a location-based business',
    ],
    notRelevantWhen: [
      'Search visibility already appears strong',
      'Only traffic claims could justify it, and traffic data is unavailable',
    ],
    vocabulary: [
      'search ranking', 'keyword research', 'on-page optimization',
      'link building', 'website authority', 'organic traffic', 'local SEO',
      'technical SEO', 'meta titles', 'conversions / ROI',
    ],
  },
  mobile_app: {
    key: 'mobile_app',
    label: SERVICE_LABELS.mobile_app,
    summary:
      'Design and build Android/iOS or cross-platform applications, custom digital products, and mobile customer journeys.',
    researchFocus: [
      'Does the company already have an app (App Store / Play Store)?',
      'Android and iOS presence',
      'Existing app quality if one exists',
      'Whether the business has repeat customers / accounts',
      'Whether mobile ordering / booking / accounts would logically help',
      'Whether the website already performs well',
    ],
    relevantWhen: [
      'Strong customer-facing business with repeat interaction and no app',
      'Website and online presence already strong (so web dev is NOT the angle)',
      'A clear mobile ordering/booking/account use-case exists',
    ],
    notRelevantWhen: [
      'The business would not logically benefit from an app',
      'A capable app already exists',
    ],
    vocabulary: [
      'Android application', 'iOS application', 'cross-platform', 'UI/UX',
      'mobile customer journey', 'third-party integrations',
      'workflow-based application', 'custom application', 'application support',
    ],
  },
  virtual_assistant: {
    key: 'virtual_assistant',
    label: SERVICE_LABELS.virtual_assistant,
    summary:
      'Provide virtual assistance for observable operational activities (admin, scheduling, inbox, data entry, customer follow-up).',
    researchFocus: [
      'Observable operational activities the business performs',
      'Signals of manual/administrative load that could be delegated',
    ],
    relevantWhen: [
      'There are observable operational activities that plausibly benefit',
    ],
    notRelevantWhen: [
      'No observable operational need (do NOT invent internal problems)',
    ],
    vocabulary: ['administrative support', 'scheduling', 'inbox management', 'customer follow-up'],
  },
  rpo_staffing: {
    key: 'rpo_staffing',
    label: SERVICE_LABELS.rpo_staffing,
    summary:
      'Recruitment Process Outsourcing and staffing support for companies that are hiring or scaling their workforce.',
    researchFocus: [
      'Company size where available',
      'Active job postings and hiring frequency',
      'Departments hiring and workforce expansion signals',
      'Growth signals',
    ],
    relevantWhen: [
      'Observable hiring activity or growth signals exist',
    ],
    notRelevantWhen: [
      'No verifiable hiring or growth signal found',
    ],
    vocabulary: ['recruitment', 'staffing', 'talent acquisition', 'workforce expansion', 'RPO'],
  },
  content_writing: {
    key: 'content_writing',
    label: SERVICE_LABELS.content_writing,
    summary:
      'Produce website copy, blog content, and product/service descriptions with consistency and depth.',
    researchFocus: [
      'Website content depth and quality',
      'Blog presence and content freshness',
      'Service/product descriptions',
      'Content consistency and visible gaps',
    ],
    relevantWhen: [
      'Content gaps are commercially relevant to how the business sells',
    ],
    notRelevantWhen: [
      'Thin content alone, with no commercial relevance (do NOT pitch on thinness alone)',
    ],
    vocabulary: ['website copy', 'blog content', 'product descriptions', 'content strategy'],
  },
  digital_marketing: {
    key: 'digital_marketing',
    label: SERVICE_LABELS.digital_marketing,
    summary:
      'Improve online visibility and customer acquisition across search, social, and content channels.',
    researchFocus: [
      'Search presence',
      'Social presence where publicly available',
      'Content activity and online visibility',
      'Website conversion journey and acquisition signals',
      'Obvious visibility gaps',
    ],
    relevantWhen: [
      'Observable gaps in visibility or acquisition with a clear channel to fix',
    ],
    notRelevantWhen: [
      'Only assumptions (not facts) would justify it',
    ],
    vocabulary: ['online visibility', 'customer acquisition', 'social presence', 'conversion journey'],
  },
};

export const ALL_SERVICE_KEYS = Object.keys(SERVICE_KNOWLEDGE) as ServiceKey[];

export function isServiceKey(v: string): v is ServiceKey {
  return (ALL_SERVICE_KEYS as string[]).includes(v);
}

/**
 * Builds a compact knowledge digest for the given services, used as prompt
 * context. When no services are selected we include all of them so the AI can
 * auto-recommend.
 */
export function buildServiceKnowledgeContext(services: ServiceKey[]): string {
  const keys = services.length > 0 ? services : ALL_SERVICE_KEYS;
  return keys
    .map((k) => {
      const s = SERVICE_KNOWLEDGE[k];
      return [
        `### ${s.label} (${s.key})`,
        `Summary: ${s.summary}`,
        `Research: ${s.researchFocus.join('; ')}`,
        `Relevant when: ${s.relevantWhen.join('; ')}`,
        `NOT relevant when: ${s.notRelevantWhen.join('; ')}`,
        `Vocabulary: ${s.vocabulary.join(', ')}`,
      ].join('\n');
    })
    .join('\n\n');
}
