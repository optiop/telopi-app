## Project knowledge

This repository contains a **Grafana plugin**. You must Read @./.config/AGENTS/instructions.md before doing changes.

The plugin has a Go backend (`pkg/`, `Magefile.go`, executable `gpx_telopi_app`): one resource route, `POST /ask`, that forwards "Ask Telopi" questions to Telopi's API. Test it with `go test ./pkg/...`; build it with `mage build:linux build:linuxARM64` after `npm run build`. Destinations the model may return are allowlisted in both `pkg/plugin/assistant.go` and `src/pages/Home/assistant.ts`; change them together. The backend limits each Grafana user to 3 questions a minute (`pkg/plugin/limiter.go`; one package-level limiter shared by every instance and org, because Grafana replaces the instance on each settings save) and the page keeps a 5 s cooldown; the API's fixed off-topic text is `OFF_TOPIC_TEXT` in `assistant.ts` and must match optiop/gaas. See README.md, "Backend".
