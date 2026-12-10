package plugin

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/grafana/grafana-plugin-sdk-go/backend"
	"github.com/grafana/grafana-plugin-sdk-go/backend/resource/httpadapter"
)

type seen struct {
	auth string
	body apiRequest
}

// api starts a fake Telopi API that records the request and answers with status and body.
func api(t *testing.T, status int, body string, header map[string]string) (*httptest.Server, *seen) {
	t.Helper()
	got := &seen{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.auth = r.Header.Get("Authorization")
		_ = json.NewDecoder(r.Body).Decode(&got.body)
		for k, v := range header {
			w.Header().Set(k, v)
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(srv.Close)
	return srv, got
}

func tokenFile(t *testing.T, content string) string {
	t.Helper()
	p := filepath.Join(t.TempDir(), "token")
	if err := os.WriteFile(p, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return p
}

func ask(t *testing.T, a *Asker, question string) *httptest.ResponseRecorder {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"question": question})
	req := httptest.NewRequest(http.MethodPost, "/ask", strings.NewReader(string(body)))
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, req)
	return rec
}

func decode(t *testing.T, rec *httptest.ResponseRecorder) Answer {
	t.Helper()
	var out Answer
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatalf("bad JSON %q: %v", rec.Body.String(), err)
	}
	return out
}

func TestAskForwardsQuestionWithToken(t *testing.T) {
	srv, got := api(t, 200, `{"text":"Look at Cardinality.","suggestions":[{"title":"Cardinality","why":"Series by metric.","to":{"kind":"app","page":"cardinality"}}]}`, nil)
	a := &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok-1\n")}

	rec := ask(t, a, "  Which metrics cost the most?  ")
	if rec.Code != 200 {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	if got.auth != "Bearer tok-1" {
		t.Errorf("Authorization = %q", got.auth)
	}
	if got.body.Question != "Which metrics cost the most?" {
		t.Errorf("question = %q", got.body.Question)
	}
	out := decode(t, rec)
	if out.Text != "Look at Cardinality." || len(out.Suggestions) != 1 {
		t.Fatalf("answer = %+v", out)
	}
	if out.Suggestions[0].To["kind"] != "app" || out.Suggestions[0].To["page"] != "cardinality" {
		t.Errorf("to = %v", out.Suggestions[0].To)
	}
}

func TestAskTrimsQuestionTo300Runes(t *testing.T) {
	srv, got := api(t, 200, `{"text":"ok","suggestions":[]}`, nil)
	a := &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok")}
	ask(t, a, strings.Repeat("é", 400))
	if n := len([]rune(got.body.Question)); n != 300 {
		t.Errorf("question has %d runes, want 300", n)
	}
}

func TestAskReadsTokenOnEveryCall(t *testing.T) {
	srv, got := api(t, 200, `{"text":"ok","suggestions":[]}`, nil)
	path := tokenFile(t, "first")
	a := &Asker{URL: srv.URL, TokenPath: path}
	ask(t, a, "hi")
	if err := os.WriteFile(path, []byte("second"), 0o600); err != nil {
		t.Fatal(err)
	}
	ask(t, a, "hi")
	if got.auth != "Bearer second" {
		t.Errorf("Authorization = %q, want the rotated token", got.auth)
	}
}

func TestAskWithoutTokenIs503AndCallsNothing(t *testing.T) {
	called := false
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { called = true }))
	defer srv.Close()
	a := &Asker{URL: srv.URL, TokenPath: filepath.Join(t.TempDir(), "missing")}
	rec := ask(t, a, "hi")
	if rec.Code != http.StatusServiceUnavailable || called {
		t.Fatalf("status %d, called %v", rec.Code, called)
	}
}

func TestAskRejectsBadRequests(t *testing.T) {
	a := &Asker{URL: "http://unused", TokenPath: tokenFile(t, "tok")}
	if rec := ask(t, a, "   "); rec.Code != http.StatusBadRequest {
		t.Errorf("empty question: %d", rec.Code)
	}
	rec := httptest.NewRecorder()
	a.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/ask", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("GET: %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	a.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/ask", strings.NewReader("{")))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("bad JSON: %d", rec.Code)
	}
}

func TestAskPassesThroughStatuses(t *testing.T) {
	cases := []struct {
		apiStatus  int
		body       string
		header     map[string]string
		wantStatus int
		wantReason string
	}{
		{403, `{"reason":"ai-not-enabled"}`, nil, 403, "ai-not-enabled"},
		{429, `{}`, map[string]string{"Retry-After": "30"}, 429, "rate-limited"},
		{503, ``, nil, 503, "assistant-unavailable"},
		{401, ``, nil, 502, "assistant-failed"},
		{500, ``, nil, 502, "assistant-failed"},
		{200, `not json`, nil, 502, "assistant-bad-answer"},
		{200, `{"text":"","suggestions":[{"title":"x","why":"y","to":{"kind":"route","path":"/admin"}}]}`, nil, 502, "assistant-empty-answer"},
	}
	for _, c := range cases {
		srv, _ := api(t, c.apiStatus, c.body, c.header)
		a := &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok")}
		rec := ask(t, a, "hi")
		if rec.Code != c.wantStatus {
			t.Errorf("API %d %q: status %d, want %d", c.apiStatus, c.body, rec.Code, c.wantStatus)
		}
		var body struct{ Reason string }
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		if body.Reason != c.wantReason {
			t.Errorf("API %d: reason %q, want %q", c.apiStatus, body.Reason, c.wantReason)
		}
		if c.apiStatus == 429 && rec.Header().Get("Retry-After") != "30" {
			t.Errorf("Retry-After not passed through")
		}
	}
}

func TestAskTimesOut(t *testing.T) {
	block := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { <-block }))
	defer srv.Close()
	defer close(block)
	a := &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok"), Client: &http.Client{Timeout: 50 * time.Millisecond}}
	if rec := ask(t, a, "hi"); rec.Code != http.StatusBadGateway {
		t.Errorf("status %d, want 502", rec.Code)
	}
}

func TestAskKeepsOnlyAllowedDestinations(t *testing.T) {
	body := `{"text":"<b>Hi</b>\u0007 there","suggestions":[
		{"title":"Bad route","why":"","to":{"kind":"route","path":"/admin/users"}},
		{"title":"Bad kind","why":"","to":{"kind":"url","href":"https://evil.example"}},
		{"title":"Bad signal","why":"","to":{"kind":"explore","signal":"profiles"}},
		{"title":"No section","why":"","to":{"kind":"panel"}},
		{"title":"","why":"no title","to":{"kind":"explore","signal":"logs"}},
		{"title":"Logs","why":"Search logs.","to":{"kind":"explore","signal":"logs","extra":"x"}},
		{"title":"Billing","why":"Plan.","to":{"kind":"panel","section":"billing"}},
		{"title":"Panel","why":"Home.","to":{"kind":"panel","section":""}},
		{"title":"K8s","why":"Pods.","to":{"kind":"dashboards","tag":"kubernetes"}},
		{"title":"Fifth","why":"Too many.","to":{"kind":"route","path":"/alerting/list"}}
	]}`
	srv, _ := api(t, 200, body, nil)
	a := &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok")}
	out := decode(t, ask(t, a, "hi"))

	if out.Text != "<b>Hi</b> there" {
		t.Errorf("text = %q (kept as plain text, control characters dropped)", out.Text)
	}
	var titles []string
	for _, s := range out.Suggestions {
		titles = append(titles, s.Title)
	}
	if strings.Join(titles, ",") != "Logs,Billing,Panel,K8s" {
		t.Fatalf("titles = %v", titles)
	}
	if _, ok := out.Suggestions[0].To["extra"]; ok {
		t.Errorf("unknown field kept: %v", out.Suggestions[0].To)
	}
	if out.Suggestions[2].To["section"] != "" {
		t.Errorf("panel home section = %v", out.Suggestions[2].To)
	}
	if _, ok := out.Suggestions[3].To["query"]; ok {
		t.Errorf("empty query kept: %v", out.Suggestions[3].To)
	}
}

func TestAskTruncatesText(t *testing.T) {
	long, _ := json.Marshal(map[string]any{"text": strings.Repeat("a", 1000), "suggestions": []any{}})
	srv, _ := api(t, 200, string(long), nil)
	a := &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok")}
	if out := decode(t, ask(t, a, "hi")); len(out.Text) != maxText {
		t.Errorf("text has %d chars, want %d", len(out.Text), maxText)
	}
}

// The route as Grafana calls it, with the signed-in user's login sent to the API.
func TestAskThroughResourceCall(t *testing.T) {
	srv, got := api(t, 200, `{"text":"ok","suggestions":[]}`, nil)
	mux := http.NewServeMux()
	mux.Handle("/ask", &Asker{URL: srv.URL, TokenPath: tokenFile(t, "tok")})
	handler := httpadapter.New(mux)

	var status int
	err := handler.CallResource(context.Background(), &backend.CallResourceRequest{
		PluginContext: backend.PluginContext{User: &backend.User{Login: "ada"}},
		Path:          "ask",
		Method:        http.MethodPost,
		URL:           "ask",
		Body:          []byte(`{"question":"hello"}`),
	}, backend.CallResourceResponseSenderFunc(func(r *backend.CallResourceResponse) error {
		status = r.Status
		return nil
	}))
	if err != nil {
		t.Fatal(err)
	}
	if status != 200 || got.body.User != "ada" {
		t.Errorf("status %d, user %q", status, got.body.User)
	}
}
