'use client';

import { useMemo, useState } from 'react';
import { Check, MapPin, Plus } from 'lucide-react';

/** A set of business types that go well together, and the services to offer them. */
interface KeywordSet {
  types: string[];
  services: string[];
}

interface Group {
  key: string;
  label: string;
  hint: string;
  sets: KeywordSet[];
  /** Only shown when one of these countries is ticked. */
  countries?: string[];
}

const WEB = ['website_development', 'seo'];
const APP = ['mobile_app', 'website_development'];

/** Business types most likely to buy: high value per customer, rely on Google, often owner-run. */
export const KEYWORD_GROUPS: Group[] = [
  {
    key: 'best',
    label: 'Best chances',
    hint: 'High value per customer, depend on Google, usually owner-run.',
    sets: [
      { types: ['roofing contractor', 'HVAC contractor', 'plumber', 'electrician'], services: WEB },
      { types: ['personal injury attorney', 'family law attorney', 'immigration lawyer', 'estate planning attorney'], services: WEB },
      { types: ['med spa', 'cosmetic dentist', 'orthodontist', 'dental implants'], services: WEB },
      { types: ['chiropractor', 'physical therapy', 'acupuncture', 'massage therapist'], services: WEB },
      { types: ['kitchen remodeling', 'bathroom remodeling', 'home builder', 'deck builder'], services: WEB },
    ],
  },
  {
    key: 'good',
    label: 'Good chances',
    hint: 'Local services where one new customer pays for the work.',
    sets: [
      { types: ['landscaping company', 'tree service', 'pest control', 'pool service'], services: WEB },
      { types: ['garage door repair', 'foundation repair', 'water damage restoration', 'mold removal'], services: WEB },
      { types: ['auto body shop', 'auto repair shop', 'transmission repair', 'auto detailing'], services: WEB },
      { types: ['wedding venue', 'wedding photographer', 'event planner', 'catering service'], services: ['website_development', 'digital_marketing'] },
      { types: ['real estate agent', 'mortgage broker', 'property management', 'home inspector'], services: ['website_development', 'seo', 'virtual_assistant'] },
    ],
  },
  {
    key: 'apps',
    label: 'Apps & bookings',
    hint: 'Repeat customers and bookings: good for app and booking pitches.',
    sets: [
      { types: ['gym', 'personal trainer', 'yoga studio', 'martial arts school'], services: APP },
      { types: ['hair salon', 'barber shop', 'nail salon', 'lash studio'], services: APP },
      { types: ['dog groomer', 'veterinarian', 'dog daycare', 'pet boarding'], services: APP },
      { types: ['driving school', 'tutoring center', 'music lessons', 'dance studio'], services: APP },
    ],
  },
  {
    key: 'uk',
    label: 'UK wording',
    hint: 'The words UK businesses use for themselves.',
    countries: ['United Kingdom'],
    sets: [
      { types: ['roofer', 'plumber', 'electrician', 'heating engineer'], services: WEB },
      { types: ['solicitor', 'conveyancing solicitor', 'accountant', 'estate agent'], services: WEB },
      { types: ['dentist', 'aesthetics clinic', 'physiotherapist', 'osteopath'], services: WEB },
      { types: ['builder', 'loft conversion', 'kitchen fitter', 'landscape gardener'], services: WEB },
    ],
  },
];

/** Mid-sized cities: less competition than the biggest ones. */
const CITIES: Record<string, string[]> = {
  'United States': ['Columbus', 'Tampa', 'Charlotte', 'Raleigh', 'Nashville', 'Kansas City', 'Indianapolis', 'Oklahoma City', 'Boise', 'Sacramento'],
  Canada: ['Calgary', 'Edmonton', 'Winnipeg', 'Hamilton', 'Ottawa', 'Halifax'],
  'United Kingdom': ['Leeds', 'Bristol', 'Nottingham', 'Leicester', 'Sheffield', 'Cardiff'],
};

const norm = (s: string) => s.trim().toLowerCase();
const split = (value: string) => value.split(',').map((k) => k.trim()).filter(Boolean);

interface Props {
  value: string;
  onChange: (value: string) => void;
  countries: Set<string>;
  /** City chosen for every business type, or ''. */
  city: string;
  onCity: (city: string, country: string | null) => void;
  /** Ticks the services that suit the picked business types. */
  onSuggestServices: (keys: string[]) => void;
  servicesChosen: number;
  serviceLabel: (key: string) => string;
}

/** Tap-to-pick business types, grouped by how likely they are to buy, plus an optional city. */
export function KeywordPicker({ value, onChange, countries, city, onCity, onSuggestServices, servicesChosen, serviceLabel }: Props) {
  const groups = KEYWORD_GROUPS.filter((g) => !g.countries || g.countries.some((c) => countries.has(c)));
  const onlyUk = countries.size === 1 && countries.has('United Kingdom');
  const [tab, setTab] = useState(onlyUk ? 'uk' : 'best');
  const active = groups.find((g) => g.key === tab) || groups[0]!;

  const picked = useMemo(() => new Set(split(value).map(norm)), [value]);
  const count = picked.size;

  const toggle = (type: string) => {
    const list = split(value);
    const next = picked.has(norm(type)) ? list.filter((k) => norm(k) !== norm(type)) : [...list, type];
    onChange(next.join(', '));
  };
  const pickSet = (set: KeywordSet) => {
    const list = split(value);
    const missing = set.types.filter((t) => !picked.has(norm(t)));
    onChange((missing.length ? [...list, ...missing] : list.filter((k) => !set.types.some((t) => norm(t) === norm(k)))).join(', '));
  };

  // The services that suit what is picked, for the one-tap suggestion.
  const suggested = useMemo(() => {
    const keys = new Set<string>();
    for (const g of KEYWORD_GROUPS) for (const s of g.sets) if (s.types.some((t) => picked.has(norm(t)))) s.services.forEach((k) => keys.add(k));
    return [...keys];
  }, [picked]);

  const cityCountries = Object.keys(CITIES).filter((c) => countries.has(c));

  return (
    <div className="mt-3 rounded-[6px] border border-[#DDE0E6] bg-[#FAFBFC] p-3">
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Business type ideas">
        {groups.map((g) => (
          <button
            key={g.key}
            type="button"
            role="tab"
            aria-selected={active.key === g.key}
            onClick={() => setTab(g.key)}
            className={`rounded-full px-3 py-1 text-[13px] font-semibold ${active.key === g.key ? 'bg-[#23408F] text-[#fff]' : 'border border-[#C5CAD3] bg-[#fff] text-[#1B1F27] hover:border-[#23408F]'}`}
          >
            {g.label}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[12.5px] text-[#5E6573]">{active.hint} Tap to add or remove.</p>

      <div className="mt-2 space-y-2" role="tabpanel">
        {active.sets.map((set) => {
          const all = set.types.every((t) => picked.has(norm(t)));
          return (
            <div key={set.types.join()} className="flex flex-wrap items-center gap-1.5">
              {set.types.map((type) => {
                const on = picked.has(norm(type));
                return (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(type)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[13px] ${on ? 'border-[#23408F] bg-[#E8EDF8] font-semibold text-[#23408F]' : 'border-[#C5CAD3] bg-[#fff] text-[#1B1F27] hover:border-[#23408F]'}`}
                  >
                    {on ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3 text-[#8A909C]" />} {type}
                  </button>
                );
              })}
              <button type="button" onClick={() => pickSet(set)} className="ml-0.5 text-[12.5px] font-semibold text-[#23408F] hover:underline">
                {all ? 'Remove these' : 'Add all 4'}
              </button>
            </div>
          );
        })}
      </div>

      {count > 5 && <p className="mt-2 text-[12.5px] text-[#8A5A00]">{count} types picked. 3–5 per search usually finds better leads; run another search for the rest.</p>}
      {count > 0 && servicesChosen === 0 && suggested.length > 0 && (
        <p className="mt-2 text-[12.5px] text-[#5E6573]">
          These suit {suggested.map(serviceLabel).join(' and ')}.{' '}
          <button type="button" onClick={() => onSuggestServices(suggested)} className="font-semibold text-[#23408F] hover:underline">Tick them below</button>
        </p>
      )}

      {cityCountries.length > 0 && (
        <div className="mt-3 border-t border-[#E4E6EB] pt-3">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold"><MapPin className="h-3.5 w-3.5" /> One city (optional)</p>
          <p className="text-[12.5px] text-[#5E6573]">Mid-sized cities have fewer agencies emailing the same businesses. Picking one searches only that city.</p>
          <div className="mt-2 space-y-1.5">
            {cityCountries.map((country) => (
              <div key={country} className="flex flex-wrap items-center gap-1.5">
                <span className="w-[92px] text-[12.5px] text-[#5E6573]">{country === 'United Kingdom' ? 'UK' : country === 'United States' ? 'US' : country}</span>
                {CITIES[country]!.map((c) => {
                  const on = city === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      aria-pressed={on}
                      onClick={() => onCity(on ? '' : c, on ? null : country)}
                      className={`rounded-full border px-2.5 py-0.5 text-[12.5px] ${on ? 'border-[#23408F] bg-[#23408F] font-semibold text-[#fff]' : 'border-[#C5CAD3] bg-[#fff] hover:border-[#23408F]'}`}
                    >
                      {c}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          {city && (
            <p className="mt-2 text-[12.5px] text-[#1D6B3A]">
              Searching only in {city}.{' '}
              <button type="button" onClick={() => onCity('', null)} className="font-semibold underline">Search the whole country instead</button>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
