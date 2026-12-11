# Telopi app for Grafana

Telopi's app for each customer's Grafana: the daily work happens in Grafana, and
billing, plan, keys, members and connecting sources stay in the Telopi panel
(`telopi.com/app`, `stage.telopi.com/app` on stage).

It is a [Grafana Scenes](https://grafana.com/developers/scenes) app plugin,
`optiop-telopi-app`, shown in Grafana's menu as **Telopi AI**, with two pages:

- **Chat**, the default page (`/a/optiop-telopi-app/chat`; the old `/home`
  redirects there): only a chat box that looks like Claude's. Empty, it greets
  ("How can I help you today?") with example questions as chips; once used, it
  shows the thread (the user's messages right-aligned in a bubble, Telopi AI's
  answers left-aligned as plain text with its suggestions as link cards), a
  "Thinking…" indicator, and a growing input at the bottom (Enter sends,
  Shift+Enter is a new line). `ask()` in `src/pages/Chat/assistant.ts` posts
  each question to the plugin's backend (`POST /ask`), which asks Claude through
  Telopi's API; on anything but a 200 the page falls back to the keyword rules in
  the same file. Either way it only offers the destinations listed there. The API
  answers each question on its own: the thread lives only in the page's state,
  and nothing claims the assistant remembers earlier messages. "New chat" clears it.
- **Usage** (`/a/optiop-telopi-app/usage`; the old `/cardinality` redirects
  there, and the API's `{kind: "app", page: "cardinality"}` opens it): which data
  costs the most, from Mimir's cardinality API read through the Grafana's Mimir
  data source (`/api/datasources/proxy/uid/<uid>/api/v1/cardinality/...`). The
  data source sends the tenant's `X-Scope-OrgID`, so a Grafana sees only its own
  tenant. Mimir must have `cardinality_analysis_enabled` for the tenant. On the
  page, series are "data streams", metric names "measurements" and labels "tags";
  dropping data is set in the Telopi panel's Data policy.

Everything the app shows is written in plain, everyday words for managers (the
hard rule in `CLAUDE.md`, PLT-331).

## Backend: Telopi AI answers with Claude

`pkg/plugin/assistant.go` (Go, `grafana-plugin-sdk-go`, built with mage) serves
the resource route `POST /api/plugins/optiop-telopi-app/resources/ask`:

- body `{"question": "..."}`; it sends at most 300 characters and the user's
  login to `http://api.telopi.svc.cluster.local:8093/assistant/ask`
  (`TELOPI_ASSISTANT_URL` overrides it), 10 s timeout;
- it authenticates with the Grafana pod's projected ServiceAccount token
  (audience `telopi-assistant`) read from `/var/run/secrets/telopi-assistant/token`
  on every call. The tenant chart mounts it when `grafana.assistant.enabled` is
  true (optiop/gaas); without the file the route answers 503 at once;
- it returns `{"text", "suggestions"}` with plain text (at most 600 characters)
  and at most four suggestions whose destination is one of the kinds in
  `assistant.ts` (routes only `/dashboard/new` and `/alerting/list`); it passes
  403 (`ai-not-enabled`), 429 (with `Retry-After`) and 503 through, and answers
  502 for anything else. The page falls back to keywords on all of them.
- it protects the box before the API is called: a question with no letters is
  `400 no-letters`, and each Grafana user (by login; every anonymous visitor
  shares one bucket) may ask 3 questions a minute (`pkg/plugin/limiter.go`,
  in process). Over that it answers `429 {"reason":"rate-limited","retryAfter":N}`
  with `Retry-After: N` at once. It forwards only `{question, user}` and never
  the API's error bodies: a 403 reason other than `ai-not-enabled` becomes
  `forbidden`, and a non-numeric `Retry-After` is dropped.

On the Chat page, nothing can be sent while a question is in flight, and the
send button stays off for 5 seconds after each answer (the note under the box
says "You can ask again in N seconds"; after a 429, the wait, up to a minute).
The input stops at 300 characters and shows a counter from 250. On 429 the
answer says "You asked many questions in a short time. Please try again in N
seconds." with the keyword answers. The model's text is shown as plain text only
(no HTML, Markdown or links). When the API declines an unrelated question with
its fixed text (`OFF_TOPIC_TEXT` in `assistant.ts`, which must match
optiop/gaas), the chat shows a plain-words version (`OFF_TOPIC_PLAIN`) alone,
without suggestions or dashboards.

Telopi's API decides whether a tenant may use AI (play always; a customer only
after its organization opted in), refuses questions unrelated to Telopi, Grafana
or observability, and has its own limits per user, per tenant and per day.

The Telopi panel's address follows the Grafana's host (`src/telopiPanel.ts`):
a host under `stage.telopi.com` links to stage, anything else to prod.

## Develop

```bash
npm ci
npm run dev        # rebuilds into dist/ on change
npm run server     # Grafana (Telopi's image), Mimir, Loki and Tempo on localhost:3000
npm run typecheck && npm run lint && npm run test:ci
go test ./pkg/...  # or: mage test
mage build:linux build:linuxARM64   # the backend into dist/, after npm run build
```

Locally the backend has no token, so Chat answers by keyword. To try the model
path, point `TELOPI_ASSISTANT_URL` at an API and mount a token file.

## Release

Bump `version` in `package.json`, add its section to `CHANGELOG.md`, merge, then
push the tag `vX.Y.Z`. The _Release_ workflow builds the plugin and publishes
`optiop-telopi-app-X.Y.Z.zip` (frontend and the Linux amd64/arm64 backend) with its SHA-256 as the GitHub release. Telopi's
tenant Grafanas install it from there, pinned by version (optiop/gaas,
`grafana.plugins` in a tenant's values; the Hetzner README, "Grafana plugins").
The repository is public because Grafana's installer cannot send a token.
