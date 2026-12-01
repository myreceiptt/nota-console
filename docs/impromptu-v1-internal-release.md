# IMPROMPTU v1.0 internal pilot — 2026-12-01 WIB

This release supersedes the earlier Preview-only restrictions for the authorized four-user internal pilot. The Owner explicitly authorizes implementation, configuration, review, merge and Production deployment at https://prompt.endhonesa.com/. The Owner reports BytePlus verbal authorization through Google Meet. Written authorization for this internal pilot has not been independently verified; this record does not claim public-use entitlement or legal compliance.

## Released scope and safeguards

CONOTA and NOTAGENT only. NOTAGENT keeps the frozen Prof. NOTA canon, Google PKCE, verified server-side identity, HttpOnly/Secure host-only cookies, refresh and revocation. Production requires main, explicit release flags, exact hostname and an internal Member email allowlist. The database independently limits access to four private roster slots; no private roster emails are committed here. A fifth slot is rejected. Unlisted sign-ins cannot register through the current policy RPC or reserve tokens. Internal membership is not age verification. Public-release eligibility and deletion gates stay false.

The current versioned internal data acknowledgements replace Preview acknowledgements. Historic receipts remain intact. Old runtimes cannot create acknowledgements for the new text. AI acknowledgement can be withdrawn and admission fails closed. No persistent app chat transcripts. CONOTA and existing terminal behavior are preserved.

One existing Supabase project and cumulative ledger serve the pilot. No duplicate free allocation. Limits remain 490,000 cumulative local tokens, 8,192 reserved per request, 800 completion tokens, 74 Owner / 3 per Member / 121 shared requests per UTC day, 3 requests per minute, one outstanding reservation, USD 5 total / USD 1 daily nominal ceilings, and Owner pause/block controls. Nominal accounting is not provider billing. ModelArk Free Tokens Only Mode remains Owner-attested, with no paid fallback, retries, additional models, plugins or automatic spending.

Existing secret values were retargeted to Production without reading or re-entering them. Their security type is preserved. Future Preview builds do not receive those secrets. Already-built protected Preview deployments retain their prior snapshots, but use the same roster and cumulative ledger; old acknowledgement RPC signatures deny new consent writes. Vercel Preview protection is unchanged. The production hostname was already attached and verified.

## Validation

- 52/52 Node contract/regression tests passed, including new Production origin, allowlist, anonymous denial, revocation, explicit activation and free-only tests.
- TypeScript typecheck and production build passed. Dependency audit reported no suggestions.
- `tests/internal-pilot-rollback.sql` passed against the existing database before roster activation. It covers four-slot enforcement, private permissions, old-version rejection, unlisted registration, nonce replay, consent/withdrawal, pause, direct legacy-reserve denial, one outstanding request, settlement replay, Member cap, global rate/day/nominal caps and revoked-session behavior. All synthetic data rolled back; actual ledger remained 73,650 tokens / 60 completed / zero reserved.
- The database security/performance/health checks completed. The existing leaked-password warning is unchanged; this application authenticates through Google, not passwords. No plan upgrade is introduced.
- Local browser test could not start Chromium remote debugging in this execution environment. GitHub CI browser results and live Production evidence must be recorded in Issue #14 before claiming their completion.

## Deployment acceptance and residual work

Record the reviewed head, merge SHA, Vercel Production deployment and live HTTP/browser evidence in Issue #14. Supabase must allow the exact callback `https://prompt.endhonesa.com/api/ai/pilot-session?oauth=1`; preserve Google redirect `https://cakfxuscjeicykizgkcr.supabase.co/auth/v1/callback`. Interactive Google sign-in and an actual authorized conversation are required for end-to-end acceptance. No authentication bypass or fabricated session may substitute for them.

Public launch, KYC/age assurance, public legal publication, automatic deletion/retention, public aggregate disclosure, multi-model/BYOK, subscriptions/payments/wallet/NFT gates and autonomous agents are deferred and outside this release. Full 30-day session observation, Analytics dashboard ingestion, exact provider tokenizer validation and detailed final invoice reconciliation are retained evidence limitations, not new phases. Provider free-only remains authoritative at exhaustion; uncertain usage retains its reservation and blocks further consumption.
