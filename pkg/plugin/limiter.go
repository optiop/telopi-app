package plugin

import (
	"sync"
	"time"
)

const (
	// PerUserPerMinute is how many questions one Grafana user may ask in a minute,
	// before Telopi's API is called. The API has its own, stricter-by-tenant limits.
	PerUserPerMinute = 3
	limiterWindow    = time.Minute
	// limiterPruneAt bounds the map: past this many users, idle ones are dropped.
	limiterPruneAt = 10000
)

// Limiter is an in-process sliding-window limit per Grafana user login. Every
// request without a login (anonymous access) shares one bucket, keyed "".
type Limiter struct {
	Max    int
	Window time.Duration
	Now    func() time.Time

	mu    sync.Mutex
	users map[string][]time.Time
}

// NewLimiter returns the plugin's limit: PerUserPerMinute questions a minute per user.
func NewLimiter() *Limiter {
	return &Limiter{Max: PerUserPerMinute, Window: limiterWindow, Now: time.Now}
}

// Allow counts a question for login and reports whether it may go on. When it may
// not, retryAfter is how long until the oldest question in the window expires
// (at least one second); the refused question is not counted.
func (l *Limiter) Allow(login string) (ok bool, retryAfter time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.Now()
	if l.users == nil {
		l.users = map[string][]time.Time{}
	}
	if len(l.users) >= limiterPruneAt {
		for k, ts := range l.users {
			if len(live(ts, now, l.Window)) == 0 {
				delete(l.users, k)
			}
		}
	}
	ts := live(l.users[login], now, l.Window)
	if len(ts) >= l.Max {
		l.users[login] = ts
		wait := ts[0].Add(l.Window).Sub(now)
		if wait < time.Second {
			wait = time.Second
		}
		return false, wait
	}
	l.users[login] = append(ts, now)
	return true, 0
}

// live keeps the times still inside the window ending at now; ts is in order.
func live(ts []time.Time, now time.Time, window time.Duration) []time.Time {
	i := 0
	for i < len(ts) && !ts[i].After(now.Add(-window)) {
		i++
	}
	return ts[i:]
}
