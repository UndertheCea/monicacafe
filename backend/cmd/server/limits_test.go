package main

import (
	"fmt"
	"reflect"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/graph"
	"github.com/underthecea/monicacafe/backend/internal/platform/config"
	"github.com/underthecea/monicacafe/backend/internal/ratelimit"
)

// Every graph.Limits field must be built from the RATE_LIMIT_* rule of the
// same name: a nil limiter allows everything, so a field dropped from
// buildLimits (or wired to another rule) would silently remove a limit (#793).
func TestBuildLimitsWiresEveryField(t *testing.T) {
	var rules config.RateLimitRules
	rv := reflect.ValueOf(&rules).Elem()
	lt := reflect.TypeOf(graph.Limits{})
	// Give each rule a distinct burst so a field wired to the wrong rule shows.
	burst := map[string]int{}
	for i := 0; i < lt.NumField(); i++ {
		name := lt.Field(i).Name
		f := rv.FieldByName(name)
		if !f.IsValid() {
			t.Fatalf("graph.Limits.%s has no config.RateLimitRules field of the same name", name)
		}
		burst[name] = i + 2
		f.Set(reflect.ValueOf(ratelimit.Rule{Burst: i + 2, Per: time.Hour}))
	}

	rejected := map[string]int{}
	buckets := map[string]bool{}
	lim := limiterFactory(func(bucket string) func() {
		if buckets[bucket] {
			t.Errorf("bucket %q used twice", bucket)
		}
		buckets[bucket] = true
		return func() { rejected[bucket]++ }
	})
	limits := reflect.ValueOf(buildLimits(rules, lim))

	for i := 0; i < lt.NumField(); i++ {
		name := lt.Field(i).Name
		t.Run(name, func(t *testing.T) {
			l, _ := limits.Field(i).Interface().(*ratelimit.Limiter)
			if l == nil {
				t.Fatalf("graph.Limits.%s is nil: buildLimits doesn't set it", name)
			}
			key := fmt.Sprintf("k-%s", name)
			for n := 0; n < burst[name]; n++ {
				if ok, _ := l.Allow(key); !ok {
					t.Fatalf("refused request %d of a burst of %d: wired to another rule", n+1, burst[name])
				}
			}
			if ok, _ := l.Allow(key); ok {
				t.Fatalf("allowed request %d past a burst of %d: wired to another rule", burst[name]+1, burst[name])
			}
		})
	}
	if len(buckets) != lt.NumField() {
		t.Errorf("%d metric buckets for %d limiters", len(buckets), lt.NumField())
	}
	total := 0
	for _, n := range rejected {
		total += n
	}
	if total != lt.NumField() {
		t.Errorf("rejections counted = %d, want one per limiter (%d)", total, lt.NumField())
	}
}
