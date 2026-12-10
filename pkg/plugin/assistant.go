package plugin

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/log"
)

const (
	// DefaultAssistantURL is Telopi's API inside the cluster, on its assistant listener.
	DefaultAssistantURL = "http://api.telopi.svc.cluster.local:8093/assistant/ask"
	// DefaultTokenPath is the projected ServiceAccount token (audience telopi-assistant)
	// the tenant chart mounts into the Grafana pod when grafana.assistant.enabled is true.
	// Kubernetes rotates it, so it is read on every call.
	DefaultTokenPath = "/var/run/secrets/telopi-assistant/token"

	maxQuestion    = 300 // runes sent to the API
	maxText        = 400 // runes of the model's answer shown (the API caps it at 400)
	maxSuggestions = 4
	maxTitle       = 80
	maxWhy         = 200
	maxSearch      = 100 // a dashboards query or tag
	maxBody        = 64 << 10
)

// Routes a "route" destination may take. Everything else in Grafana is reached
// through the other kinds, so the model cannot send anyone to an arbitrary path.
var allowedRoutes = map[string]bool{"/dashboard/new": true, "/alerting/list": true}

var (
	allowedSignals  = map[string]bool{"metrics": true, "logs": true, "traces": true}
	allowedPages    = map[string]bool{"cardinality": true, "rum": true}
	allowedSections = map[string]bool{
		"": true, "billing": true, "settings": true, "keys": true,
		"security": true, "connect": true, "data-policy": true, "usage": true,
	}
)

// Asker handles POST /ask: it sends the question to Telopi's API with the Grafana pod's
// token and returns the answer, keeping only destinations the Home page knows.
type Asker struct {
	URL       string
	TokenPath string
	Client    *http.Client
	// Limiter caps questions per Grafana user before the API is called; nil means
	// NewLimiter's PerUserPerMinute, made on first use.
	Limiter *Limiter

	once sync.Once
}

// forwardedReasons are the API's 403 reasons the page may see; any other becomes
// "forbidden", so nothing the API wrote reaches the browser verbatim.
var forwardedReasons = map[string]bool{"ai-not-enabled": true}

type askRequest struct {
	Question string `json:"question"`
}

type apiRequest struct {
	Question string `json:"question"`
	User     string `json:"user"`
}

// rawDestination is what the API (that is, the model) sent; fields are pointers so a
// missing field is told apart from an empty one.
type rawDestination struct {
	Kind    *string `json:"kind"`
	Signal  *string `json:"signal"`
	Path    *string `json:"path"`
	Page    *string `json:"page"`
	Query   *string `json:"query"`
	Tag     *string `json:"tag"`
	Section *string `json:"section"`
}

type rawSuggestion struct {
	Title string         `json:"title"`
	Why   string         `json:"why"`
	To    rawDestination `json:"to"`
}

type apiResponse struct {
	Text        string          `json:"text"`
	Suggestions []rawSuggestion `json:"suggestions"`
}

// Suggestion is a place to go, in the frontend's Suggestion shape.
type Suggestion struct {
	Title string         `json:"title"`
	Why   string         `json:"why"`
	To    map[string]any `json:"to"`
}

// Answer is what POST /ask returns with 200.
type Answer struct {
	Text        string       `json:"text"`
	Suggestions []Suggestion `json:"suggestions"`
}

func (a *Asker) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeReason(w, http.StatusMethodNotAllowed, "method-not-allowed")
		return
	}
	var in askRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, maxBody)).Decode(&in); err != nil {
		writeReason(w, http.StatusBadRequest, "bad-request")
		return
	}
	question := truncate(strings.TrimSpace(in.Question), maxQuestion)
	if question == "" {
		writeReason(w, http.StatusBadRequest, "empty-question")
		return
	}
	if !strings.ContainsFunc(question, unicode.IsLetter) {
		// Digits, punctuation or emoji alone are not a question worth a model call.
		writeReason(w, http.StatusBadRequest, "no-letters")
		return
	}

	user := ""
	if u := backend.PluginConfigFromContext(r.Context()).User; u != nil {
		user = u.Login
	}
	if ok, wait := a.limiter().Allow(user); !ok {
		writeRateLimited(w, int((wait+time.Second-1)/time.Second))
		return
	}

	token, err := readToken(a.TokenPath)
	if err != nil {
		// The tenant chart did not mount the token (grafana.assistant.enabled is false):
		// the Home page answers by keyword.
		writeReason(w, http.StatusServiceUnavailable, "assistant-not-configured")
		return
	}

	body, _ := json.Marshal(apiRequest{Question: question, User: user})

	ctx, cancel := context.WithTimeout(r.Context(), AskTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, a.URL, bytes.NewReader(body))
	if err != nil {
		writeReason(w, http.StatusBadGateway, "assistant-unreachable")
		return
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)

	resp, err := a.client().Do(req)
	if err != nil {
		log.DefaultLogger.Warn("Telopi assistant unreachable", "error", err)
		writeReason(w, http.StatusBadGateway, "assistant-unreachable")
		return
	}
	defer func() { _ = resp.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBody))
	if err != nil {
		writeReason(w, http.StatusBadGateway, "assistant-unreachable")
		return
	}

	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusForbidden:
		// {"reason":"ai-not-enabled"}: the organization has not opted in to AI.
		var body struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(raw, &body)
		reason := "forbidden"
		if forwardedReasons[body.Reason] {
			reason = body.Reason
		}
		writeReason(w, http.StatusForbidden, reason)
		return
	case http.StatusTooManyRequests:
		// Only a number of seconds is passed on; an HTTP date or anything else is dropped.
		seconds, err := strconv.Atoi(strings.TrimSpace(resp.Header.Get("Retry-After")))
		if err != nil || seconds < 0 {
			seconds = 0
		}
		writeRateLimited(w, min(seconds, 24*60*60))
		return
	case http.StatusServiceUnavailable:
		writeReason(w, http.StatusServiceUnavailable, "assistant-unavailable")
		return
	default:
		log.DefaultLogger.Warn("Telopi assistant failed", "status", resp.StatusCode)
		writeReason(w, http.StatusBadGateway, "assistant-failed")
		return
	}

	var out apiResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		writeReason(w, http.StatusBadGateway, "assistant-bad-answer")
		return
	}
	answer := sanitize(out)
	if answer.Text == "" && len(answer.Suggestions) == 0 {
		writeReason(w, http.StatusBadGateway, "assistant-empty-answer")
		return
	}
	writeJSON(w, http.StatusOK, answer)
}

func (a *Asker) limiter() *Limiter {
	a.once.Do(func() {
		if a.Limiter == nil {
			a.Limiter = NewLimiter()
		}
	})
	return a.Limiter
}

func (a *Asker) client() *http.Client {
	if a.Client != nil {
		return a.Client
	}
	return &http.Client{Timeout: AskTimeout}
}

func readToken(path string) (string, error) {
	b, err := os.ReadFile(path) //nolint:gosec // a fixed path set by the plugin, not by the request
	if err != nil {
		return "", err
	}
	token := strings.TrimSpace(string(b))
	if token == "" {
		return "", errors.New("empty token")
	}
	return token, nil
}

// sanitize keeps plain text and only the destinations the Home page can open.
func sanitize(in apiResponse) Answer {
	out := Answer{Text: truncate(plain(in.Text), maxText), Suggestions: []Suggestion{}}
	for _, s := range in.Suggestions {
		if len(out.Suggestions) == maxSuggestions {
			break
		}
		to, ok := destination(s.To)
		title := truncate(plain(s.Title), maxTitle)
		if !ok || title == "" {
			continue
		}
		out.Suggestions = append(out.Suggestions, Suggestion{Title: title, Why: truncate(plain(s.Why), maxWhy), To: to})
	}
	return out
}

// destination rebuilds an allowed destination with only its own fields, or reports false.
func destination(d rawDestination) (map[string]any, bool) {
	if d.Kind == nil {
		return nil, false
	}
	switch *d.Kind {
	case "explore":
		if d.Signal != nil && allowedSignals[*d.Signal] {
			return map[string]any{"kind": "explore", "signal": *d.Signal}, true
		}
	case "route":
		if d.Path != nil && allowedRoutes[*d.Path] {
			return map[string]any{"kind": "route", "path": *d.Path}, true
		}
	case "app":
		if d.Page != nil && allowedPages[*d.Page] {
			return map[string]any{"kind": "app", "page": *d.Page}, true
		}
	case "dashboards":
		to := map[string]any{"kind": "dashboards"}
		if d.Query != nil {
			if q := truncate(plain(*d.Query), maxSearch); q != "" {
				to["query"] = q
			}
		}
		if d.Tag != nil {
			if t := truncate(plain(*d.Tag), maxSearch); t != "" {
				to["tag"] = t
			}
		}
		return to, true
	case "panel":
		if d.Section != nil && allowedSections[*d.Section] {
			return map[string]any{"kind": "panel", "section": *d.Section}, true
		}
	}
	return nil, false
}

// plain drops control characters other than newlines and trims the text.
func plain(s string) string {
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, "")
	}
	s = strings.Map(func(r rune) rune {
		if r == '\n' || !unicode.IsControl(r) {
			return r
		}
		return -1
	}, s)
	return strings.TrimSpace(s)
}

// truncate cuts s to at most n runes.
func truncate(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

func writeReason(w http.ResponseWriter, status int, reason string) {
	writeJSON(w, status, map[string]string{"reason": reason})
}

// writeRateLimited answers 429 with the wait in Retry-After and in the body, which
// the page reads (Grafana's fetch errors do not carry response headers). Zero
// seconds means unknown: no Retry-After.
func writeRateLimited(w http.ResponseWriter, seconds int) {
	body := map[string]any{"reason": "rate-limited"}
	if seconds > 0 {
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		body["retryAfter"] = seconds
	}
	writeJSON(w, http.StatusTooManyRequests, body)
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
