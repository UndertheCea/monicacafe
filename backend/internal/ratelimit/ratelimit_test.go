package ratelimit

import (
	"strconv"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

func TestParseRule(t *testing.T) {
	cases := []struct {
		in      string
		want    Rule
		wantErr bool
	}{
		{"", Rule{}, false},
		{"0", Rule{}, false},
		{"10/1m", Rule{Burst: 10, Per: time.Minute}, false},
		{" 5 / 1h ", Rule{Burst: 5, Per: time.Hour}, false},
		{"10", Rule{}, true},
		{"x/1m", Rule{}, true},
		{"0/1m", Rule{}, true},
		{"-1/1m", Rule{}, true},
		{"10/soon", Rule{}, true},
		{"10/100ms", Rule{}, true},
	}
	for _, c := range cases {
		got, err := ParseRule(c.in)
		if (err != nil) != c.wantErr || got != c.want {
			t.Errorf("ParseRule(%q) = %v, %v; want %v, err=%v", c.in, got, err, c.want, c.wantErr)
		}
	}
}

type fakeClock struct{ t time.Time }

func (c *fakeClock) now() time.Time          { return c.t }
func (c *fakeClock) advance(d time.Duration) { c.t = c.t.Add(d) }

func TestLimiterAllow(t *testing.T) {
	type step struct {
		advance   time.Duration
		key       string
		wantOK    bool
		wantRetry time.Duration
	}
	cases := []struct {
		name  string
		rule  Rule
		steps []step
	}{
		{
			name: "burst then refused, refills at Burst/Per",
			rule: Rule{Burst: 3, Per: time.Minute}, // one token per 20 s
			steps: []step{
				{0, "a", true, 0}, {0, "a", true, 0}, {0, "a", true, 0},
				{0, "a", false, 20 * time.Second},
				{10 * time.Second, "a", false, 10 * time.Second},
				{10 * time.Second, "a", true, 0},
				{0, "a", false, 20 * time.Second},
			},
		},
		{
			name: "keys are independent",
			rule: Rule{Burst: 1, Per: time.Hour},
			steps: []step{
				{0, "a", true, 0}, {0, "a", false, time.Hour},
				{0, "b", true, 0}, {0, "b", false, time.Hour},
			},
		},
		{
			name: "refill caps at burst",
			rule: Rule{Burst: 2, Per: time.Minute},
			steps: []step{
				{0, "a", true, 0},
				{24 * time.Hour, "a", true, 0}, {0, "a", true, 0}, {0, "a", false, 30 * time.Second},
			},
		},
		{
			name: "a fractional wait rounds up, and waiting it is enough (#351)",
			rule: Rule{Burst: 25, Per: time.Minute}, // one token per 2.4 s
			steps: func() []step {
				s := make([]step, 0, 28)
				for range 25 {
					s = append(s, step{0, "a", true, 0})
				}
				return append(s,
					step{0, "a", false, 3 * time.Second},           // 2.4 s → 3 s, not 2 s
					step{2 * time.Second, "a", false, time.Second}, // 0.4 s left
					step{time.Second, "a", true, 0},
				)
			}(),
		},
		{
			name: "retry-after is at least a second",
			rule: Rule{Burst: 100, Per: time.Second},
			steps: func() []step {
				s := make([]step, 0, 101)
				for range 100 {
					s = append(s, step{0, "a", true, 0})
				}
				return append(s, step{0, "a", false, time.Second})
			}(),
		},
	}
	for _, c := range cases {
		clk := &fakeClock{t: time.Date(2026, 11, 5, 0, 0, 0, 0, time.UTC)}
		l := newWithClock(c.rule, clk.now)
		for i, s := range c.steps {
			clk.advance(s.advance)
			ok, retry := l.Allow(s.key)
			if ok != s.wantOK || retry != s.wantRetry {
				t.Fatalf("%s: step %d: Allow(%q) = %v, %v; want %v, %v", c.name, i, s.key, ok, retry, s.wantOK, s.wantRetry)
			}
		}
	}
}

func TestNilAndDisabledLimiterAllows(t *testing.T) {
	var l *Limiter
	if ok, _ := l.Allow("x"); !ok {
		t.Fatal("nil limiter refused")
	}
	if New(Rule{}) != nil {
		t.Fatal("disabled rule should give a nil limiter")
	}
}

func TestSweepDropsRefilledBuckets(t *testing.T) {
	clk := &fakeClock{t: time.Unix(0, 0)}
	l := newWithClock(Rule{Burst: 1, Per: time.Minute}, clk.now)
	l.Allow("a")
	l.Allow("b")
	clk.advance(30 * time.Second)
	l.Allow("c")
	if l.Len() != 3 {
		t.Fatalf("Len = %d, want 3", l.Len())
	}
	clk.advance(40 * time.Second) // a and b idle 70 s ≥ Per; c idle 40 s
	l.Allow("d")
	if l.Len() != 2 {
		t.Fatalf("after sweep Len = %d, want 2 (c, d)", l.Len())
	}
}

func TestIPKey(t *testing.T) {
	cases := []struct{ in, want string }{
		{"203.0.113.7", "203.0.113.7"},
		{"::ffff:203.0.113.7", "203.0.113.7"},
		{"2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"},
		{"2001:db8:1:2:ffff:ffff:ffff:ffff", "2001:db8:1:2::/64"},
		{"2001:db8:1:3::1", "2001:db8:1:3::/64"},
		{"fe80::1%eth0", "fe80::/64"},
		{"", ""},
		{"not-an-ip", "not-an-ip"},
	}
	for _, c := range cases {
		if got := IPKey(c.in); got != c.want {
			t.Errorf("IPKey(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestMaxKeysEvictsOldestFirst(t *testing.T) {
	cases := []struct {
		name     string
		maxKeys  int
		inserts  int
		wantLen  int
		wantKept []string // keys that must still be limited (bucket kept)
		wantGone []string // keys that must have been dropped
	}{
		{"under the cap keeps all", 5, 5, 5, []string{"k0", "k4"}, nil},
		{"one over drops the oldest", 5, 6, 5, []string{"k1", "k5"}, []string{"k0"}},
		{"a tenth at a time", 20, 21, 19, []string{"k2", "k20"}, []string{"k0", "k1"}},
	}
	for _, c := range cases {
		clk := &fakeClock{t: time.Unix(0, 0)}
		l := newWithClock(Rule{Burst: 1, Per: time.Hour}, clk.now)
		l.maxKeys = c.maxKeys
		for i := range c.inserts {
			clk.advance(time.Second)
			l.Allow("k" + strconv.Itoa(i))
		}
		if l.Len() != c.wantLen {
			t.Fatalf("%s: Len = %d, want %d", c.name, l.Len(), c.wantLen)
		}
		l.mu.Lock()
		for _, k := range c.wantKept {
			if _, ok := l.buckets[k]; !ok {
				t.Errorf("%s: %s was evicted", c.name, k)
			}
		}
		for _, k := range c.wantGone {
			if _, ok := l.buckets[k]; ok {
				t.Errorf("%s: %s was kept", c.name, k)
			}
		}
		l.mu.Unlock()
	}
}

func TestCheckDoesNotSpend(t *testing.T) {
	cases := []struct {
		name   string
		spends int // Allow calls before the Checks
		checks int
		wantOK bool
		wantN  int // tracked keys afterwards
	}{
		{"unknown key is allowed and not tracked", 0, 5, true, 0},
		{"checks don't drain the bucket", 1, 10, true, 1},
		{"empty bucket is reported", 2, 1, false, 1},
	}
	for _, c := range cases {
		clk := &fakeClock{t: time.Unix(0, 0)}
		l := newWithClock(Rule{Burst: 2, Per: time.Minute}, clk.now)
		for range c.spends {
			l.Allow("k")
		}
		var ok bool
		for range c.checks {
			ok, _ = l.Check("k")
		}
		if ok != c.wantOK || l.Len() != c.wantN {
			t.Errorf("%s: Check = %v, Len = %d; want %v, %d", c.name, ok, l.Len(), c.wantOK, c.wantN)
		}
	}
}

func TestCeilSecond(t *testing.T) {
	cases := []struct{ in, want time.Duration }{
		{0, time.Second},
		{time.Millisecond, time.Second},
		{time.Second, time.Second},
		{1200 * time.Millisecond, 2 * time.Second},
		{2 * time.Second, 2 * time.Second},
		{2*time.Second + time.Nanosecond, 3 * time.Second},
		{59900 * time.Millisecond, time.Minute},
	}
	for _, c := range cases {
		if got := ceilSecond(c.in); got != c.want {
			t.Errorf("ceilSecond(%v) = %v; want %v", c.in, got, c.want)
		}
	}
}

func TestLimiterRefund(t *testing.T) {
	rule := Rule{Burst: 3, Per: time.Hour}
	cases := []struct {
		name    string
		spend   int
		refunds int
		want    int // tokens available afterwards
	}{
		{"restores exactly one", 3, 1, 1},
		{"restores two", 3, 2, 2},
		{"never exceeds burst", 1, 5, 3},
		{"refund of unknown key is harmless", 0, 2, 3},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			clk := &fakeClock{t: time.Unix(1000, 0)}
			l := newWithClock(rule, clk.now)
			for range c.spend {
				l.Allow("k")
			}
			for range c.refunds {
				l.Refund("k")
			}
			got := 0
			for ok, _ := l.Allow("k"); ok && got < 10; ok, _ = l.Allow("k") {
				got++
			}
			if got != c.want {
				t.Errorf("available = %d, want %d", got, c.want)
			}
		})
	}
	t.Run("nil limiter and unknown key", func(t *testing.T) {
		var nl *Limiter
		nl.Refund("x")
		l := New(rule)
		l.Refund("never-seen")
		if l.Len() != 0 {
			t.Errorf("Refund created a bucket: Len = %d", l.Len())
		}
	})
}

func TestLimiterReserveRefundConcurrent(t *testing.T) {
	for _, burst := range []int{1, 3, 10} {
		t.Run(strconv.Itoa(burst), func(t *testing.T) {
			clk := &fakeClock{t: time.Unix(1000, 0)}
			l := newWithClock(Rule{Burst: burst, Per: time.Hour}, clk.now)
			const workers = 200
			var held, maxHeld, admitted atomic.Int64
			var wg sync.WaitGroup
			start := make(chan struct{})
			for i := range workers {
				wg.Add(1)
				go func() {
					defer wg.Done()
					<-start
					if ok, _ := l.Allow("acct"); !ok {
						return
					}
					admitted.Add(1)
					n := held.Add(1)
					for {
						m := maxHeld.Load()
						if n <= m || maxHeld.CompareAndSwap(m, n) {
							break
						}
					}
					time.Sleep(5 * time.Millisecond) // the slow password check
					held.Add(-1)
					if i%2 == 0 { // "success": give the token back
						l.Refund("acct")
					}
				}()
			}
			close(start)
			wg.Wait()
			if got := maxHeld.Load(); got > int64(burst) {
				t.Errorf("%d reservations held at once, burst is %d", got, burst)
			}
			if admitted.Load() < int64(burst) {
				t.Errorf("admitted %d, want at least burst %d", admitted.Load(), burst)
			}
		})
	}
}

// TestWaitingRetryAfterIsEnough: after exactly the wait it was given, a client
// gets its token even where the float refill lands a hair under 1 (#886).
func TestWaitingRetryAfterIsEnough(t *testing.T) {
	cases := []struct {
		rule  string
		delay time.Duration
	}{
		{"10/1h", 5 * time.Second},
		{"5/15m", 8 * time.Second},
		{"50/10m", 2 * time.Second},
		{"10/1m", time.Second},
		{"25/1m", 0},
	}
	for _, c := range cases {
		rule, err := ParseRule(c.rule)
		if err != nil {
			t.Fatal(err)
		}
		clk := &fakeClock{t: time.Date(2026, 11, 5, 0, 0, 0, 0, time.UTC)}
		l := newWithClock(rule, clk.now)
		for range rule.Burst {
			if ok, _ := l.Allow("k"); !ok {
				t.Fatalf("%s: refused inside the burst", c.rule)
			}
		}
		clk.advance(c.delay)
		ok, wait := l.Allow("k")
		if ok {
			continue // the delay alone refilled a token
		}
		clk.advance(wait)
		if ok, again := l.Allow("k"); !ok {
			t.Errorf("%s +%v: refused after waiting the given %v (again %v)", c.rule, c.delay, wait, again)
		}
	}
}
