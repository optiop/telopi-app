## Project knowledge

This repository contains a **Grafana plugin**. You must Read @./.config/AGENTS/instructions.md before doing changes.

The plugin has a Go backend (`pkg/`, `Magefile.go`, executable `gpx_telopi_app`): one resource route, `POST /ask`, that forwards Telopi AI chat questions to Telopi's API. Test it with `go test ./pkg/...`; build it with `mage build:linux build:linuxARM64` after `npm run build`. Destinations the model may return are allowlisted in both `pkg/plugin/assistant.go` and `src/pages/Chat/assistant.ts`; change them together. The backend limits each Grafana user to 3 questions a minute (`pkg/plugin/limiter.go`; one package-level limiter shared by every instance and org, because Grafana replaces the instance on each settings save) and the Chat page keeps a 5 s cooldown; the API's fixed off-topic text is `OFF_TOPIC_TEXT` in `assistant.ts` and must match optiop/gaas. See README.md, "Backend".

The app shows as "Telopi AI" with two pages: **Chat** (`src/pages/Chat`, the default; `/home` redirects there) and **Usage** (`src/pages/Usage`, formerly Cardinality; `/cardinality` redirects there, and the API's `{kind: "app", page: "cardinality"}` destination opens it). The redirects live in `src/components/App/App.tsx`.

## HARD RULE: plain words in everything the app shows (PLT-331)

The people who read Telopi AI inside Grafana are managers, not engineers. Every word the app shows (page names, titles, buttons, tooltips, errors, empty states, keyword answers in `src/pages/Chat/assistant.ts`, `plugin.json`'s name and description, `src/README.md`) is plain, short, everyday language. Never show buzzwords or technical words such as "cardinality", "series", "active series", "telemetry", "observability", "PromQL", "ingest", "label values", "leverage", "insights" or "seamless". When a technical idea cannot be avoided, say what it means ("how much data you send", "what costs you the most", "data streams", "tags"). Names of products the customer knows (Grafana, Kubernetes, Telopi) are fine. Code, comments and these docs may stay technical. `OFF_TOPIC_TEXT` must still match the API word for word; the chat shows `OFF_TOPIC_PLAIN` instead.
