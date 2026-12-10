// The Telopi app's backend: one resource route, POST /ask, that forwards a question from
// the Home page's "Ask Telopi" box to Telopi's API (see pkg/plugin/assistant.go).
package main

import (
	"os"

	"github.com/grafana/grafana-plugin-sdk-go/backend/app"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"

	"github.com/optiop/telopi-app/pkg/plugin"
)

func main() {
	if err := app.Manage("optiop-telopi-app", plugin.NewApp, app.ManageOpts{}); err != nil {
		log.DefaultLogger.Error(err.Error())
		os.Exit(1)
	}
}
