# Invitation-only Virtual Pendulum Laboratory AI service

The public simulator still runs locally, including all ordinary voice commands. The optional Cloudflare Worker interprets complex spoken/typed requests with OpenAI. It is not activated by a repository update alone: an administrator must deploy this Worker and configure its secrets.

## Deployment (administrator)

1. Use a dedicated OpenAI API project for this laboratory with billing enabled and conservative project spend alerts. Create a project API key; keep it out of GitHub, the simulator, and invitations. The service uses GPT-4o mini at its documented standard prices ($0.15 per million input tokens, $0.60 per million output tokens). Before deployment and periodically thereafter verify the model remains available and those prices remain current. **Do not substitute a different model without revising the cost constants and reservation bound and retesting.**
2. Sign in to the Cloudflare account that will host the service. From this directory, run:
   ```sh
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put OPENAI_API_KEY
   npx wrangler secret put VF_ADMIN_TOKEN
   ```
   Enter the OpenAI key at the first prompt, then a separate strong random administrator code (minimum 32 characters; a 64-character randomly generated hex value is recommended) at the second. Neither belongs in GitHub or chat. The deployment creates a SQLite-backed Durable Object namespace; use the same namespace on subsequent deployments to preserve usage. Wrangler will print the HTTPS Worker address. For an existing pilot, the new Worker intentionally stops accepting the old shared VF_ACCESS_TOKEN; individual codes are required. Old unused secrets can be removed after successful deployment.
3. Open the Worker URL with `/admin` appended. Enter the administrator code. Create an invitation for each colleague. Copy the unique one-time-displayed code and share it privately with that colleague along with the base HTTPS Worker URL. Do not share the administrator code. Revoke or rotate codes from the dashboard; rotation restores access but preserves that person's usage.
4. In the simulator, choose Talk to me → AI connection settings, enter the base Worker URL, then the invitation code. Codes remain in the current tab. Click **Check AI allowance** to test authentication without an OpenAI call, check the dashboard, and try a complex request. Standard commands and all physics tools remain available even if the AI service fails or the allowance is exhausted.
5. Keep invitations private (do not place codes in URLs or publish them). Before distributing to collaborators, verify a real authenticated request, dashboard accounting, revoked access and local commands in Chrome. Review OpenAI project usage against the dashboard. Notify invitees that enhanced requests send their text, compact state, run names and recent command history to the AI service and OpenAI; browser speech recognition may also use browser-provider speech services. The ledger retains names, credential hashes and usage metadata, not conversation or simulation data. OpenAI requests use store:false, which is not a claim of zero provider retention.

## Billing and access controls

- Each individual gets **$10 per UTC calendar month**, reset by the calendar month without deleting past usage. Billing follows request dispatch month; rotations and revocations preserve spending.
- Additional default laboratory-wide cap: $100 per UTC month across all invitees. Change VF_MONTHLY_TOTAL_DOLLARS in wrangler.toml and redeploy to change it. Hosting, tax and other project activity are separate.
- The Durable Object checks both caps atomically before every OpenAI call. It reserves $0.02028 (128,000 input and 1,800 possible output tokens at full standard price), then replaces the reservation with reported token usage charged conservatively at uncached rates. It blocks new calls when another full reservation would exceed a cap; at most about two cents of the allowance may be inaccessible for that reason. Cached input discounts can make actual billing lower. A failed, timed-out or unreported request retains the conservative reservation because charges cannot safely be ruled out. A crash can leave a pending reservation. Neither is automatically refunded. Unexpected out-of-bounds usage places a persistent hold on further calls for review.
- This is an application-level cap under the documented model/prices and ledger persistence, not a guarantee covering provider price changes, other API callers, taxes or Cloudflare charges. Do not reset or migrate the ledger casually; doing so could lose the usage history. Configure OpenAI billing alerts separately and compare monthly bills.
- User codes are generated with secure random bytes, stored only as SHA-256 hashes, and individually revocable. Admin credential stays in the Worker secret store and admin page memory. A revoked code cannot dispatch further requests; an already authorized in-flight request may finish and is accounted for. One active user cannot obtain another's balance.
- Rate limits: 15 requests per minute per invited user enforced in the ledger, plus a Cloudflare rate-limit binding. Authentication precedes model access. Browser origin is constrained, but origin alone is not authentication.
- The AI only returns typed simulator actions; the browser validates them before execution. The current vocabulary includes tuning, perturbations, MicroSet, error budget, convergence and protocol tools. A high-level labTool action must be executed alone.

## Testing

From the repo root, run `node test-vf.cjs` and `node --test ai-service/test-pilot.mjs`. The service tests use an in-memory serialized ledger and mocked OpenAI HTTP responses, with no billable API calls. These tests are not a live Cloudflare deployment or proof of external pricing. After deployment verify the server, secrets, dashboard, client behavior and actual provider usage.
