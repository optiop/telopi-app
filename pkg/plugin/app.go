package plugin

import (
	"context"
	"net/http"
	"os"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/instancemgmt"
	"github.com/grafana/grafana-plugin-sdk-go/backend/resource/httpadapter"
)

// App is the plugin instance. Its only resource route is POST /ask.
type App struct {
	backend.CallResourceHandler
}

var (
	_ backend.CallResourceHandler   = (*App)(nil)
	_ instancemgmt.InstanceDisposer = (*App)(nil)
)

// sharedLimiter is the one limit every instance uses. Grafana makes a new instance
// whenever the plugin's settings are saved, and one per org; a limiter per instance
// would start empty each time, so an org Admin could reset it by saving settings.
var sharedLimiter = NewLimiter()

// NewApp builds the instance Grafana calls. Telopi's API address is a constant, which
// the environment variable TELOPI_ASSISTANT_URL overrides (local development, tests).
func NewApp(_ context.Context, _ backend.AppInstanceSettings) (instancemgmt.Instance, error) {
	url := os.Getenv("TELOPI_ASSISTANT_URL")
	if url == "" {
		url = DefaultAssistantURL
	}
	asker := &Asker{
		URL:       url,
		TokenPath: DefaultTokenPath,
		Client:    &http.Client{Timeout: AskTimeout},
		Limiter:   sharedLimiter,
	}
	mux := http.NewServeMux()
	mux.Handle("/ask", asker)
	return &App{CallResourceHandler: httpadapter.New(mux)}, nil
}

// Dispose is called when Grafana replaces the instance; there is nothing to release.
func (a *App) Dispose() {}

// AskTimeout bounds a whole call to Telopi's API, model included.
const AskTimeout = 10 * time.Second
