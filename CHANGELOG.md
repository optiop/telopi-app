# Changelog

## 0.3.0 (2026-12-11)

Telopi AI: a Claude-like chat and a plain-words Usage page (PLT-331).

- The app is called "Telopi AI" in Grafana's menu (`plugin.json` name,
  description and keywords; Grafana must be restarted to pick it up).
- **Chat** replaces Home and is the default page: only a chat box like
  Claude's, a greeting with example questions when empty, a thread of questions
  and answers with link cards, "Thinking…" while waiting, a growing input
  (Enter sends, Shift+Enter is a new line), a round send button, "New chat",
  and the note "Telopi AI does not remember earlier questions and can make
  mistakes. Please check important answers." (the wait after each answer shows
  on a line of its own). When an answer arrives, its question scrolls to the
  top so the answer reads from its start; an answer that arrives after "New
  chat" is dropped and does not pause the new chat. The cards and dashboard lists are gone.
  The ask flow is unchanged: the backend call, the keyword fallback, the
  cooldown and the 429 handling, plain text only. Each question is still
  answered on its own.
- **Usage** replaces Cardinality: same numbers, plain words ("What costs you
  the most", data streams, measurements, tags, "How many different ones",
  "Share of the total", a one-line hint on what a measurement and a tag are).
  Errors show fixed plain words; the technical detail goes to the browser
  console. The stop-sending tooltip says "Data rules", as the chat does.
- Old links keep working: `/home` goes to Chat and `/cardinality` to Usage; the
  API's `cardinality` destination opens Usage.
- Every word the app shows is plain, everyday language: the keyword answers,
  errors, the off-topic answer (shown as `OFF_TOPIC_PLAIN`) and the wait notes
  ("42 seconds"). `CLAUDE.md`, `AGENTS.md` and `GEMINI.md` make this a hard rule.

## 0.2.0 (unreleased)

"Ask Telopi" answers with Claude through Telopi's API (PLT-319, [#8](https://github.com/optiop/telopi-app/pull/8)).

- The plugin has a Go backend (`gpx_telopi_app`, Linux amd64 and arm64) with one
  resource route, `POST /ask`. It sends the question (at most 300 characters) and
  the user's login to Telopi's API (`http://api.telopi.svc.cluster.local:8093/assistant/ask`,
  or `TELOPI_ASSISTANT_URL`), with the Grafana pod's projected ServiceAccount
  token from `/var/run/secrets/telopi-assistant/token`, read on every call. No
  token file: 503 at once. 10 s timeout. It keeps only destinations the Home
  page knows and passes 403 (AI not enabled), 429 and 503 through.
- Home shows "Thinking…", then the model's short answer as plain text and its
  suggestions, filtered as before (no RUM link without the RUM app, no new
  dashboard for a Viewer). On anything but a usable 200 it falls back to the
  keyword answers, without text.
- The box is protected (PLT-319, [#8](https://github.com/optiop/telopi-app/pull/8)):
  the backend answers `400` for a question without letters and allows 3
  questions a minute per Grafana user (anonymous visitors share one bucket; one
  limit across orgs, kept when the plugin's settings are saved),
  answering `429` with `Retry-After` at once, without calling the API. It
  forwards only the question and the login, and never the API's error bodies.
  The page disables the input and Ask button while a question is in flight,
  keeps the button off for 5 seconds after each answer (with a countdown),
  limits the input to 300 characters with a counter, says "Too many questions,
  try again in N s" with the keyword answers on `429` (60 s, with the button
  off as long, when the wait is unknown), and shows the API's
  fixed off-topic answer alone, without suggestions.
- The release zip now holds the backend binaries; a Grafana must allow the
  unsigned backend plugin to load it.

## 0.1.0 (2026-12-10)

First version: Telopi inside the customer's Grafana (PLT-199, PLT-319).

- **Home** (the app's default page): an "Ask Telopi" box that matches a question
  to the right place (Explore metrics, logs or traces; the Kubernetes, Machines
  and Uptime dashboards; alerting; a new dashboard; Cardinality; Real User
  Monitoring) and finds dashboards by title. Questions about billing, plan,
  keys, members or connecting sources point to the Telopi panel. Below it:
  cards for daily work, the tenant's dashboards, and a link to the Telopi panel.
  The box matches keywords; it does not call a language model yet.
- **Cardinality**: the tenant's active series, the metrics with the most series
  and their share, the labels behind each metric, and the labels with the most
  distinct values, from Mimir's cardinality API through the Grafana's own Mimir
  data source. "Explore" opens a metric in Explore; "Drop…" opens the Telopi
  panel's Data policy, where owners and admins set drop rules.
