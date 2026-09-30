# AI Outreach Generation Audit

**Scope of this pass:** Phase 1 — the core AI-quality overhaul (research → opportunity → service selection → founder-voice email → QA) plus the country-flag fix. Sheet-schema expansion, the Start-Workflow modal UI, and the research-progress UI are scoped for follow-up passes (see *Remaining work*).

---

## What was changed

| Area | File | Change |
|---|---|---|
| Service knowledge base | `backend/src/services/serviceKnowledge.ts` (new) | Concise, factual per-service knowledge (7 services), research focus, relevance rules, vocabulary. Configurable `TRAFFIC_THRESHOLD` rule. |
| Outreach pipeline | `backend/src/services/outreachEngine.ts` (new) | `researchLead` → `generateAndQaEmail` → `runOutreachPipeline`. Structured research profile, opportunity detection, founder-voice generation, adversarial QA with one regeneration. |
| AI Analysis stage | `backend/src/workers/aiWorker.ts` | Now runs per-lead research and stores a serialized research profile (col AL) + readable opportunity summary (col AH). |
| Email Generation stage | `backend/src/workers/aiWorker.ts` | Reads stored research, generates + QA-checks; holds "no opportunity"/failed-QA leads as **Manual Review** instead of sending a generic pitch. |
| Service selection plumbing | `pipelineOrchestrator.ts`, `campaignController.ts`, `routes/campaigns.ts` | Per-campaign outreach settings (selected services, auto-recommend, depth) via `POST /:id/outreach-settings` and accepted on `/:id/analyze`. |
| Country flags | `frontend/src/lib/country.ts` (new), `ViewDataModal.tsx` | ISO alpha-2 → Regional-Indicator flag emoji + name. Handles codes and full names, upper/lowercase, unknowns. |

## Existing implementation problems (addressed)

- **Template email**: `aiEngine.ts` always pitched web development with a portfolio CTA + "free 10-minute video audit", regardless of business. Every email was interchangeable. → Replaced by research-driven, single-opportunity generation.
- **No research**: the old analysis was a 2–3 sentence guess from scraped text only. → Added Serper-backed web evidence gathering + structured factual profile.
- **No service logic**: the service was hardcoded. → Service decision engine picks one relevant service (or `none`) from selected directions or auto.
- **No fabrication guard / QA**: nothing prevented invented claims. → Anti-fabrication rules in every prompt + adversarial QA step with regenerate.

## New pipeline

```
Lead → researchLead (website text + Serper evidence + service KB)
     → ResearchProfile {strengths, issues, seo, mobileApp, trafficStatus, recommendedService, opportunity, personalizationFacts, confidence, noStrongOpportunity}
     → generateAndQaEmail → founder-voice email → QA (PASS | REGENERATE→retry once | MANUAL_REVIEW)
     → Google Sheet (subject AJ, body AK, QA note AH, research AL)
```

## Service selection logic
- Selected services are **research directions**, not mandatory pitches.
- `autoRecommend` (default true) lets the AI pick a better-supported service.
- Decision favors: poor website → Website Dev; good site + weak search → SEO; strong site+SEO + repeat customers + no app → Mobile App; all strong → `none` (**No Strong Opportunity**).

## QA rules
Rejects (REGENERATE): missing name, no genuine personalization, generic opening/intro, unrelated service, unsupported/fabricated claim, >1 service pitched, subject unrelated, spam-like, too long, "could be sent to 100 businesses by changing the name". Borderline/thin → MANUAL_REVIEW. One automatic regeneration attempt, then the QA verdict is stored.

## Anti-fabrication
Traffic is never invented; `trafficStatus` defaults to `unknown` and the `${5000} visits/day` threshold is a **configurable rule**, never an assumed fact. Unverifiable fields are stored as `"Not available"`.

## Founder identity
Sourced from `tenantConfig` (Supabase `user_profiles` or env `TENANT_*`), never generated. Signature uses configured name/role/company/website.

## Country flag fix
`countryLabel("CA") → "🇨🇦 Canada"`, `countryLabel("in") → "🇮🇳 India"`, unknown → safe fallback to the raw name. Derives flags from any valid ISO alpha-2 code rather than a hardcoded subset.

## Google Sheet fields (this pass)
Reused existing columns to avoid a schema migration: **AL** now stores the serialized research profile (was free-text analysis), **AH** stores the opportunity summary / QA note, **L** gains a `Manual Review` state. Full dedicated columns (Recommended Service, Email Quality Score, etc. — Part 12) are a follow-up.

## Idempotency / control preservation
- AI Analysis skips `Completed` leads; Email Generation skips `Ready` and `Manual Review`. Re-running does not re-research or regenerate.
- Pause/Stop/Resume paths in `pipelineOrchestrator` and `aiWorker` were **not** modified — Stop still halts without chaining.

---

## Test status — honest

- ✅ **VERIFIED**: `tsc --noEmit` passes for both `backend` and `frontend`.
- ✅ **VERIFIED**: country flag mapping logic (pure function, deterministic).
- ⚠️ **NOT VERIFIED**: live email generation quality across industries/countries and the strong/weak website · SEO · app matrix. This requires an authenticated Google account, a live campaign sheet, and Serper/Groq calls, which were not run in this pass.
- ⚠️ **NOT VERIFIED**: that generated emails are materially different between businesses and that subjects match bodies — depends on a live run.
- ⚠️ **KNOWN LIMITATION**: storing the research JSON in column AL makes that cell unreadable in the raw sheet (acceptable until Part 12 adds dedicated columns).
- ⚠️ **KNOWN LIMITATION**: web evidence is limited to Serper URLs/snippets; no true traffic/analytics source is wired, so `trafficStatus` will almost always be `unknown` (by design — no fabrication).

## Remaining work (later passes)
Start-Workflow service-selection modal + research-progress UI (Parts 1, 20, 21); dedicated sheet columns + logging timestamps (Parts 12, 25); deeper per-service research signals; live end-to-end verification.
