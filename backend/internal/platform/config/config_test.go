package config

import (
	"os"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/underthecea/monicacafe/backend/internal/ratelimit"
)

func TestDefaultsAndOverride(t *testing.T) {
	t.Setenv("PORT", "")
	if Load().Port != "4000" || Load().Locale != "zh-TW" {
		t.Fatal("bad defaults")
	}
	t.Setenv("PORT", "9000")
	if Load().Port != "9000" {
		t.Fatal("override failed")
	}
}

// goodProd is a production config that validates; tests break one field at a time.
func goodProd() Config {
	return Config{
		AppEnv:           "production",
		Port:             "4000",
		JWTAccessSecret:  "0123456789abcdef0123456789abcdef-a",
		JWTRefreshSecret: "0123456789abcdef0123456789abcdef-r",
		DatabaseURL:      "postgres://monica:Zq8vLr2nXw5tKb7h@db.internal:5432/monicacafe",
		S3AccessKey:      "Kd3mQ8vXz2",
		S3Bucket:         "media",
		S3SecretKey:      "p4Jm9sQe2Vx7Lt3Bn6Ry",
		MeiliKey:         "h7Tg2Wq9Nc4Xb8Lm",
		CORSOrigin:       "https://monicafe.tw,https://www.monicafe.tw",
		SiteURL:          "https://monicafe.tw",
		TrustedProxies:   "127.0.0.0/8,::1/128,172.30.89.0/24",
		SeedDemoData:     "false",
		S3Endpoint:       "https://monicafe.tw",
		ECPayMerchantID:  "3912345",
		ECPayHashKey:     "Ab12Cd34Ef56Gh78",
		ECPayHashIV:      "Zy98Xw76Vu54Ts32",
		ECPayEnv:         "production",
	}
}

func TestValidate(t *testing.T) {
	if err := goodProd().Validate(); err != nil {
		t.Fatalf("a production config with its own secrets should validate: %v", err)
	}
	tests := []struct {
		name    string
		mut     func(*Config)
		wantErr string // substring; "" = valid
	}{
		{"development keeps the published defaults", func(c *Config) {
			*c = Config{AppEnv: "development", Port: "4000", JWTAccessSecret: defaultAccessSecret, JWTRefreshSecret: defaultRefreshSecret,
				DatabaseURL: "postgres://monica:monica_secret@localhost:5432/monicacafe", S3SecretKey: "monica_s3_secret"}
		}, ""},
		{"test env keeps them too", func(c *Config) { c.AppEnv = "test"; c.JWTAccessSecret = defaultAccessSecret }, ""},
		{"APP_ENV unset", func(c *Config) { c.AppEnv = "" }, "APP_ENV"},
		{"APP_ENV typo", func(c *Config) { c.AppEnv = "prod" }, "APP_ENV"},
		{"APP_ENV wrong case", func(c *Config) { c.AppEnv = "Production" }, "APP_ENV"},
		{"code default access secret", func(c *Config) { c.JWTAccessSecret = defaultAccessSecret }, "JWT_ACCESS_SECRET"},
		{"short refresh secret", func(c *Config) { c.JWTRefreshSecret = "0123456789abcdef" }, "JWT_REFRESH_SECRET"},
		{"compose access secret (32 chars)", func(c *Config) { c.JWTAccessSecret = "dev-access-secret-change-in-prod" }, "JWT_ACCESS_SECRET"},
		{"compose refresh secret (33 chars)", func(c *Config) { c.JWTRefreshSecret = "dev-refresh-secret-change-in-prod" }, "JWT_REFRESH_SECRET"},
		{"compose secret, upper-cased and padded", func(c *Config) { c.JWTAccessSecret = "DEV-ACCESS-SECRET-CHANGE-IN-PROD-0000" }, "JWT_ACCESS_SECRET"},
		{"placeholder: dev-", func(c *Config) { c.JWTAccessSecret = "dev-0123456789abcdef0123456789abcdef" }, "JWT_ACCESS_SECRET"},
		{"placeholder: change", func(c *Config) { c.JWTRefreshSecret = "please-change-this-0123456789abcdef" }, "JWT_REFRESH_SECRET"},
		{"identical secrets", func(c *Config) { c.JWTRefreshSecret = c.JWTAccessSecret }, "must differ"},
		{"published database password", func(c *Config) {
			c.DatabaseURL = "postgres://monica:monica_secret@db.internal:5432/monicacafe"
		}, "DATABASE_URL"},
		{"published database password, keyword DSN", func(c *Config) {
			c.DatabaseURL = "host=db user=monica password=monica_secret dbname=monicacafe"
		}, "DATABASE_URL"},
		{"placeholder database password", func(c *Config) {
			c.DatabaseURL = "postgres://monica:change-me@db.internal:5432/monicacafe"
		}, "DATABASE_URL"},
		{"published S3 secret", func(c *Config) { c.S3SecretKey = "monica_s3_secret" }, "S3_SECRET_KEY"},
		{"no S3 secret = uploads off", func(c *Config) { c.S3SecretKey = "" }, ""},
		{"published Meilisearch key", func(c *Config) { c.MeiliKey = "monica_meili_key" }, "MEILI_KEY"},
		{"no Meilisearch key", func(c *Config) { c.MeiliKey = "" }, ""},
		{"published S3 access key", func(c *Config) { c.S3AccessKey = "monica_s3" }, "S3_ACCESS_KEY"},
		{"no S3 access key = uploads off", func(c *Config) { c.S3AccessKey = ""; c.S3SecretKey = "" }, ""},
		// SigV4 splits Credential=<key>/<date>/… at '/' (#1015).
		{"S3 access key with a slash (base64)", func(c *Config) { c.S3AccessKey = "Kd3m/Q8vXz2+a" }, "S3_ACCESS_KEY"},
		{"S3 access key with a space", func(c *Config) { c.S3AccessKey = "Kd3m Q8vXz2" }, "S3_ACCESS_KEY"},
		{"S3 access key, hex", func(c *Config) { c.S3AccessKey = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b" }, ""},
		{"S3 access key, AWS style", func(c *Config) { c.S3AccessKey = "AKIAIOSFODNN7EXAMPLE" }, ""},
		// nginx routes /<S3_BUCKET>/ to the image store (#476).
		{"other bucket name", func(c *Config) { c.S3Bucket = "moni-photos.v2" }, ""},
		{"bucket unset with uploads on", func(c *Config) { c.S3Bucket = "" }, "S3_BUCKET"},
		{"bucket unset with uploads off", func(c *Config) { c.S3Bucket = ""; c.S3AccessKey = ""; c.S3SecretKey = "" }, ""},
		{"bucket too short", func(c *Config) { c.S3Bucket = "ab" }, "S3_BUCKET"},
		{"bucket upper case", func(c *Config) { c.S3Bucket = "Media" }, "S3_BUCKET"},
		{"bucket with a slash", func(c *Config) { c.S3Bucket = "media/x" }, "S3_BUCKET"},
		{"bucket with an underscore (nginx's _next)", func(c *Config) { c.S3Bucket = "_next" }, "S3_BUCKET"},
		{"bucket with two dots", func(c *Config) { c.S3Bucket = "a..b" }, "S3_BUCKET"},
		{"bucket ends with a dash", func(c *Config) { c.S3Bucket = "media-" }, "S3_BUCKET"},
		{"bucket shadows the API", func(c *Config) { c.S3Bucket = "api" }, "already serves"},
		{"bucket shadows coffee pages", func(c *Config) { c.S3Bucket = "coffees" }, "already serves"},
		{"bucket shadows /health/live", func(c *Config) { c.S3Bucket = "health" }, "already serves"},
		{"CORS_ORIGIN unset", func(c *Config) { c.CORSOrigin = "" }, "CORS_ORIGIN"},
		{"CORS_ORIGIN dev default", func(c *Config) { c.CORSOrigin = "http://localhost,http://localhost:3000" }, "CORS_ORIGIN"},
		{"CORS_ORIGIN one localhost among real ones", func(c *Config) { c.CORSOrigin = "https://monicafe.tw,https://localhost:3000" }, "CORS_ORIGIN"},
		{"CORS_ORIGIN loopback IP", func(c *Config) { c.CORSOrigin = "https://127.0.0.1" }, "CORS_ORIGIN"},
		{"CORS_ORIGIN http", func(c *Config) { c.CORSOrigin = "http://monicafe.tw" }, "CORS_ORIGIN"},
		{"CORS_ORIGIN wildcard", func(c *Config) { c.CORSOrigin = "*" }, "CORS_ORIGIN"},
		{"CORS_ORIGIN not a URL", func(c *Config) { c.CORSOrigin = "monicafe.tw" }, "CORS_ORIGIN"},
		{"SITE_URL unset", func(c *Config) { c.SiteURL = "" }, "SITE_URL"},
		{"SITE_URL http", func(c *Config) { c.SiteURL = "http://monicafe.tw" }, "SITE_URL"},
		{"SITE_URL localhost", func(c *Config) { c.SiteURL = "https://localhost" }, "SITE_URL"},
		{"TRUSTED_PROXIES unset", func(c *Config) { c.TrustedProxies = "" }, "TRUSTED_PROXIES"},
		{"TRUSTED_PROXIES built-in default", func(c *Config) { c.TrustedProxies = DefaultTrustedProxies }, "TRUSTED_PROXIES"},
		{"TRUSTED_PROXIES everyone", func(c *Config) { c.TrustedProxies = "10.0.0.1, 0.0.0.0/0" }, "TRUSTED_PROXIES"},
		{"TRUSTED_PROXIES everyone, IPv4-mapped", func(c *Config) { c.TrustedProxies = "::ffff:0.0.0.0/96" }, "TRUSTED_PROXIES"},
		{"TRUSTED_PROXIES everyone, IPv6", func(c *Config) { c.TrustedProxies = " ::/0" }, "TRUSTED_PROXIES"},
		{"TRUSTED_PROXIES one load balancer", func(c *Config) { c.TrustedProxies = "203.0.113.7/32" }, ""},
		{"SEED_DEMO_DATA true", func(c *Config) { c.SeedDemoData = "true" }, "SEED_DEMO_DATA"},
		{"SEED_DEMO_DATA 1", func(c *Config) { c.SeedDemoData = "1" }, "SEED_DEMO_DATA"},
		{"SEED_DEMO_DATA unset", func(c *Config) { c.SeedDemoData = "" }, ""},
		{"BACKUP_ALLOW_PLAINTEXT true", func(c *Config) { c.BackupAllowPlaintext = "true" }, "BACKUP_ALLOW_PLAINTEXT"},
		{"BACKUP_ALLOW_PLAINTEXT false", func(c *Config) { c.BackupAllowPlaintext = "false" }, ""},
		// Uploads and saved image links use these (#615).
		{"S3_ENDPOINT code default", func(c *Config) { c.S3Endpoint = "http://localhost" }, "S3_ENDPOINT"},
		{"S3_ENDPOINT compose default", func(c *Config) { c.S3Endpoint = "http://localhost:80" }, "S3_ENDPOINT"},
		{"S3_ENDPOINT unset", func(c *Config) { c.S3Endpoint = "" }, "S3_ENDPOINT"},
		{"S3_ENDPOINT http", func(c *Config) { c.S3Endpoint = "http://monicafe.tw" }, "S3_ENDPOINT"},
		{"S3_ENDPOINT https localhost", func(c *Config) { c.S3Endpoint = "https://127.0.0.1:8443" }, "S3_ENDPOINT"},
		{"S3_ENDPOINT a provider", func(c *Config) { c.S3Endpoint = "https://s3.ap-northeast-1.amazonaws.com" }, ""},
		{"S3_ENDPOINT localhost with uploads off", func(c *Config) {
			c.S3Endpoint = "http://localhost"
			c.S3AccessKey, c.S3SecretKey = "", ""
		}, ""},
		{"MEDIA_PUBLIC_URL CDN", func(c *Config) { c.MediaPublicURL = "https://cdn.monicafe.tw/media" }, ""},
		{"MEDIA_PUBLIC_URL http", func(c *Config) { c.MediaPublicURL = "http://cdn.monicafe.tw/media" }, "MEDIA_PUBLIC_URL"},
		{"MEDIA_PUBLIC_URL localhost", func(c *Config) { c.MediaPublicURL = "https://localhost/media" }, "MEDIA_PUBLIC_URL"},
		{"MEDIA_PUBLIC_URL path only", func(c *Config) { c.MediaPublicURL = "/media" }, "MEDIA_PUBLIC_URL"},
		{"S3_INTERNAL_ENDPOINT stays private", func(c *Config) { c.S3InternalEndpoint = "http://seaweedfs:8333" }, ""},
		// A password compose pastes unescaped into the URL (#614).
		{"DATABASE_URL password with a slash", func(c *Config) {
			c.DatabaseURL = "postgres://monica:Zq8v/Lr2nXw5@postgres:5432/monicacafe"
		}, "POSTGRES_PASSWORD"},
		{"DATABASE_URL password with a slash after digits", func(c *Config) {
			c.DatabaseURL = "postgres://monica:5432/Lr2nXw5@postgres:5432/monicacafe"
		}, "POSTGRES_PASSWORD"},
		{"DATABASE_URL password with ? and #", func(c *Config) {
			c.DatabaseURL = "postgresql://monica:Zq8v?Lr#2n@postgres:5432/monicacafe"
		}, "POSTGRES_PASSWORD"},
		{"DATABASE_URL password with a bad % escape", func(c *Config) {
			c.DatabaseURL = "postgres://monica:Zq8v%zzLr2n@postgres:5432/monicacafe"
		}, "POSTGRES_PASSWORD"},
		{"DATABASE_URL base64 + and = are fine", func(c *Config) {
			c.DatabaseURL = "postgres://monica:Zq8v+Lr2n=@postgres:5432/monicacafe"
		}, ""},
		{"DATABASE_URL percent-encoded slash", func(c *Config) {
			c.DatabaseURL = "postgres://monica:Zq8v%2FLr2n@postgres:5432/monicacafe"
		}, ""},
		{"DATABASE_URL without a user", func(c *Config) { c.DatabaseURL = "postgres://db.internal:5432/monicacafe" }, ""},
		{"development refuses a broken DATABASE_URL too", func(c *Config) {
			*c = Config{AppEnv: "development", Port: "4000", DatabaseURL: "postgres://monica:ab/cd@localhost:5432/monicacafe"}
		}, "POSTGRES_PASSWORD"},
		{"development ignores all of these", func(c *Config) {
			*c = Config{AppEnv: "development", Port: "4000", CORSOrigin: "http://localhost", SiteURL: "http://localhost", SeedDemoData: "true",
				BackupAllowPlaintext: "true", S3AccessKey: "monica_s3", S3Bucket: "media", TrustedProxies: DefaultTrustedProxies}
		}, ""},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c := goodProd()
			tt.mut(&c)
			err := c.Validate()
			switch {
			case tt.wantErr == "" && err != nil:
				t.Fatalf("want valid, got %v", err)
			case tt.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tt.wantErr)):
				t.Fatalf("want an error naming %s, got %v", tt.wantErr, err)
			}
		})
	}
}

func TestPublishedPlaceholderMarks(t *testing.T) {
	cases := []struct {
		v    string
		want bool
	}{
		{"change-me", true},
		{"changeme", true},
		{"please-change", true},
		{"x-change-in-prod", true},
		{"dev-foo", true},
		{"my_dev-key", true},
		{"Dev-Foo", true},
		{"Exchange-rate-2024", false},
		{"Sandev-key99", false},
		{"9dev-key", false},
		{"strong-random-value", false},
	}
	for _, c := range cases {
		if got := published(c.v); got != c.want {
			t.Errorf("published(%q) = %v, want %v", c.v, got, c.want)
		}
	}
}

// Every secret printed in .env.example and docker-compose.yml must be refused
// in production, including ones added later: a new secret-looking variable
// fails this test until it is mapped to the setting that carries it.
func TestPublishedSecretsRefusedInProduction(t *testing.T) {
	apply := map[string]func(*Config, string){
		"JWT_ACCESS_SECRET":  func(c *Config, v string) { c.JWTAccessSecret = v },
		"JWT_REFRESH_SECRET": func(c *Config, v string) { c.JWTRefreshSecret = v },
		"POSTGRES_PASSWORD": func(c *Config, v string) {
			c.DatabaseURL = "postgres://monica:" + v + "@db.internal:5432/monicacafe"
		},
		"DATABASE_URL":  func(c *Config, v string) { c.DatabaseURL = v },
		"S3_SECRET_KEY": func(c *Config, v string) { c.S3SecretKey = v },
		"MEILI_KEY":     func(c *Config, v string) { c.MeiliKey = v },
		// Only the key changes, so a refusal proves the key itself is known.
		"ECPAY_HASH_KEY": func(c *Config, v string) { c.ECPayHashKey = v },
	}
	// S3_ACCESS_KEY is an account id, not a secret (it travels in every presigned URL).
	secretLike := regexp.MustCompile(`(SECRET|PASSWORD|_KEY)$`)
	assignment := regexp.MustCompile(`^\s*#?\s*([A-Z][A-Z0-9_]*)=(\S+)`)
	composeDefault := regexp.MustCompile(`\$\{([A-Z][A-Z0-9_]*):-([^}]+)\}`)

	type found struct{ file, name, value string }
	var all []found
	for _, file := range []string{"../../../../.env.example", "../../../../docker-compose.yml"} {
		raw, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("read %s: %v", file, err)
		}
		for _, line := range strings.Split(string(raw), "\n") {
			if m := assignment.FindStringSubmatch(line); m != nil {
				all = append(all, found{file, m[1], m[2]})
			}
			for _, m := range composeDefault.FindAllStringSubmatch(line, -1) {
				all = append(all, found{file, m[1], m[2]})
			}
		}
	}
	checked := 0
	for _, f := range all {
		if f.name == "S3_ACCESS_KEY" || (!secretLike.MatchString(f.name) && f.name != "DATABASE_URL") {
			continue
		}
		set, ok := apply[f.name]
		if !ok {
			t.Errorf("%s: %s looks like a secret but this test doesn't know which setting carries it; add it to `apply` and to Validate", f.file, f.name)
			continue
		}
		c := goodProd()
		set(&c, f.value)
		if err := c.Validate(); err == nil {
			t.Errorf("%s: production accepted the published %s=%s", f.file, f.name, f.value)
		}
		checked++
	}
	if checked < 8 {
		t.Fatalf("only %d published secrets found; the parser no longer matches the files", checked)
	}
}

func TestDatabaseTarget(t *testing.T) {
	tests := []struct{ dsn, want string }{
		{"postgres://monica:monica_secret@localhost:5432/monicacafe", "localhost:5432/monicacafe"},
		{"postgres://u:p%40ss@db.internal/shop?sslmode=require", "db.internal/shop"},
		{"host=db user=monica password=hunter2 dbname=monicacafe", "(unparsed DATABASE_URL)"},
		{"", "(unparsed DATABASE_URL)"},
	}
	for _, tt := range tests {
		got := Config{DatabaseURL: tt.dsn}.DatabaseTarget()
		if got != tt.want {
			t.Errorf("DatabaseTarget(%q) = %q, want %q", tt.dsn, got, tt.want)
		}
		for _, secret := range []string{"monica_secret", "p%40ss", "p@ss", "hunter2"} {
			if strings.Contains(got, secret) {
				t.Errorf("DatabaseTarget(%q) leaks the password: %q", tt.dsn, got)
			}
		}
	}
}

func TestCORSOrigins(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want []string
	}{
		{"empty", "", nil},
		{"single", "http://localhost:3000", []string{"http://localhost:3000"}},
		{"list with spaces", "http://localhost, http://localhost:3000", []string{"http://localhost", "http://localhost:3000"}},
		{"trailing slash and blanks", "https://monicafe.tw/,, ", []string{"https://monicafe.tw"}},
		{"dedupe", "http://a.tw,http://a.tw/", []string{"http://a.tw"}},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := Config{CORSOrigin: tt.in}.CORSOrigins()
			if len(got) != len(tt.want) {
				t.Fatalf("CORSOrigins(%q) = %v, want %v", tt.in, got, tt.want)
			}
			for i := range got {
				if got[i] != tt.want[i] {
					t.Fatalf("CORSOrigins(%q) = %v, want %v", tt.in, got, tt.want)
				}
			}
		})
	}
}

func TestTokenPruneEvery(t *testing.T) {
	tests := []struct {
		in      string
		want    time.Duration
		wantErr bool
	}{
		{"", 0, false},
		{"0", 0, false},
		{"1h", time.Hour, false},
		{" 30m ", 30 * time.Minute, false},
		{"1m", time.Minute, false},
		{"59s", 0, true},
		{"-1h", 0, true},
		{"hourly", 0, true},
		{"60", 0, true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			got, err := Config{TokenPruneInterval: tt.in}.TokenPruneEvery()
			if (err != nil) != tt.wantErr || got != tt.want {
				t.Fatalf("TokenPruneEvery(%q) = %v, %v; want %v, err %v", tt.in, got, err, tt.want, tt.wantErr)
			}
		})
	}
	if err := (Config{AppEnv: "development", Port: "4000", TokenPruneInterval: "soon"}).Validate(); err == nil {
		t.Fatal("Validate should reject a bad TOKEN_PRUNE_INTERVAL")
	}
}

func TestCartPruneEvery(t *testing.T) {
	tests := []struct {
		in      string
		want    time.Duration
		wantErr bool
	}{
		{"", 0, false},
		{"0", 0, false},
		{"1h", time.Hour, false},
		{" 30m ", 30 * time.Minute, false},
		{"1m", time.Minute, false},
		{"59s", 0, true},
		{"-1h", 0, true},
		{"hourly", 0, true},
		{"60", 0, true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			got, err := Config{CartPruneInterval: tt.in}.CartPruneEvery()
			if (err != nil) != tt.wantErr || got != tt.want {
				t.Fatalf("CartPruneEvery(%q) = %v, %v; want %v, err %v", tt.in, got, err, tt.want, tt.wantErr)
			}
		})
	}
	if err := (Config{AppEnv: "development", Port: "4000", CartPruneInterval: "soon"}).Validate(); err == nil {
		t.Fatal("Validate should reject a bad CART_PRUNE_INTERVAL")
	}
	// The two intervals are independent: turning one off leaves the other on.
	c := Config{TokenPruneInterval: "0", CartPruneInterval: "6h"}
	if tok, _ := c.TokenPruneEvery(); tok != 0 {
		t.Fatalf("TokenPruneEvery = %v, want 0", tok)
	}
	if cart, _ := c.CartPruneEvery(); cart != 6*time.Hour {
		t.Fatalf("CartPruneEvery = %v, want 6h", cart)
	}
}

func TestRateLimits(t *testing.T) {
	cases := []struct {
		name    string
		login   string
		wantErr bool
	}{
		{"default", "20/1m", false},
		{"disabled", "0", false},
		{"garbage", "lots", true},
		{"sub-second", "5/10ms", true},
	}
	for _, c := range cases {
		cfg := Config{AppEnv: "development", Port: "4000", RateLimitLoginIP: c.login, RateLimitLoginEmail: "10/10m"}
		r, err := cfg.RateLimits()
		if (err != nil) != c.wantErr {
			t.Errorf("%s: err = %v", c.name, err)
		}
		if err := cfg.Validate(); (err != nil) != c.wantErr {
			t.Errorf("%s: Validate err = %v", c.name, err)
		}
		if c.name == "default" && (r.LoginIP.Burst != 20 || r.LoginIP.Per != time.Minute || r.LoginEmail.Burst != 10) {
			t.Errorf("default parsed to %+v", r)
		}
	}
}

func TestGraphQLIPRateLimit(t *testing.T) {
	t.Setenv("RATE_LIMIT_GRAPHQL_IP", "")
	r, err := Load().RateLimits()
	if err != nil || r.GraphQLIP.Burst != 600 || r.GraphQLIP.Per != time.Minute {
		t.Fatalf("default GraphQL limit = %+v, %v; want 600/1m", r.GraphQLIP, err)
	}
	tests := []struct {
		in      string
		want    ratelimit.Rule
		wantErr bool
	}{
		{"120/1m", ratelimit.Rule{Burst: 120, Per: time.Minute}, false},
		{"0", ratelimit.Rule{}, false},
		{"fast", ratelimit.Rule{}, true},
	}
	for _, tt := range tests {
		got, err := Config{AppEnv: "development", Port: "4000", RateLimitGraphQLIP: tt.in}.RateLimits()
		if (err != nil) != tt.wantErr || got.GraphQLIP != tt.want {
			t.Errorf("RATE_LIMIT_GRAPHQL_IP=%q → %+v, %v", tt.in, got.GraphQLIP, err)
		}
		if err != nil && !strings.Contains(err.Error(), "RATE_LIMIT_GRAPHQL_IP") {
			t.Errorf("the error should name the variable: %v", err)
		}
	}
}

func TestMediaCleanup(t *testing.T) {
	cases := []struct {
		every, age         string
		wantEvery, wantAge time.Duration
		wantErr            bool
	}{
		{"6h", "24h", 6 * time.Hour, 24 * time.Hour, false},
		{"0", "", 0, 24 * time.Hour, false},
		{"", "48h", 0, 48 * time.Hour, false},
		{"1s", "24h", 0, 0, true},
		{"often", "24h", 0, 0, true},
		{"6h", "10m", 0, 0, true},
	}
	for _, c := range cases {
		cfg := Config{AppEnv: "development", Port: "4000", MediaCleanupInterval: c.every, MediaCleanupMinAge: c.age}
		every, age, err := cfg.MediaCleanup()
		if (err != nil) != c.wantErr || every != c.wantEvery || age != c.wantAge {
			t.Errorf("MediaCleanup(%q, %q) = %v, %v, %v", c.every, c.age, every, age, err)
		}
		if verr := cfg.Validate(); (verr != nil) != c.wantErr {
			t.Errorf("Validate(%q, %q) err = %v", c.every, c.age, verr)
		}
	}
}

func TestMediaCleanupSafety(t *testing.T) {
	cases := []struct {
		fraction, dry string
		wantFraction  float64
		wantDry       bool
		wantErr       bool
	}{
		{"", "", 0.2, false, false},
		{"0.2", "false", 0.2, false, false},
		{"0.5", "true", 0.5, true, false},
		{"0", "1", 0, true, false},
		{"1", "", 1, false, false},
		{"20%", "", 0, false, true},
		{"1.5", "", 0, false, true},
		{"-0.1", "", 0, false, true},
		{"NaN", "", 0, false, true},
		{"nan", "", 0, false, true},
		{"Inf", "", 0, false, true},
		{"0.2", "maybe", 0, false, true},
	}
	for _, c := range cases {
		cfg := Config{AppEnv: "development", Port: "4000", MediaCleanupMaxFraction: c.fraction, MediaCleanupDryRun: c.dry}
		f, d, err := cfg.MediaCleanupSafety()
		if (err != nil) != c.wantErr || f != c.wantFraction || d != c.wantDry {
			t.Errorf("MediaCleanupSafety(%q, %q) = %v, %v, %v", c.fraction, c.dry, f, d, err)
		}
		if verr := cfg.Validate(); c.wantErr && verr == nil {
			t.Errorf("Validate(%q, %q) accepted a bad value", c.fraction, c.dry)
		}
	}
}

func TestDBPool(t *testing.T) {
	tests := []struct {
		name        string
		max, tmo    string
		wantMax     int32
		wantTimeout time.Duration
		wantErr     bool
	}{
		{"defaults when blank", "", "", 10, 0, false},
		{"explicit", "25", "10s", 25, 10 * time.Second, false},
		{"timeout off", "5", "0", 5, 0, false},
		{"spaces", " 6 ", " 2s ", 6, 2 * time.Second, false},
		{"floor", "5", "10s", 5, 10 * time.Second, false},
		{"one conn starves the sweeps", "1", "10s", 0, 0, true},
		{"below the floor", "4", "10s", 0, 0, true},
		{"zero conns", "0", "10s", 0, 0, true},
		{"too many conns", "1001", "10s", 0, 0, true},
		{"not a number", "ten", "10s", 0, 0, true},
		{"timeout too short", "10", "500ms", 0, 0, true},
		{"timeout garbage", "10", "soon", 0, 0, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			c := Config{DBMaxConns: tt.max, DBStatementTimeout: tt.tmo}
			gotMax, gotTimeout, err := c.DBPool()
			if (err != nil) != tt.wantErr {
				t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
			}
			if err == nil && (gotMax != tt.wantMax || gotTimeout != tt.wantTimeout) {
				t.Fatalf("got (%d, %s), want (%d, %s)", gotMax, gotTimeout, tt.wantMax, tt.wantTimeout)
			}
			if tt.wantErr && (Config{AppEnv: "development", Port: "4000", DBMaxConns: tt.max, DBStatementTimeout: tt.tmo}).Validate() == nil {
				t.Fatal("Validate should reject it too")
			}
		})
	}
	t.Setenv("DB_MAX_CONNS", "")
	t.Setenv("DB_STATEMENT_TIMEOUT", "")
	if c := Load(); c.DBMaxConns != "10" || c.DBStatementTimeout != "10s" {
		t.Fatalf("Load defaults = %q / %q, want 10 / 10s", c.DBMaxConns, c.DBStatementTimeout)
	}
}

func TestUploadDailyBytes(t *testing.T) {
	tests := []struct {
		in      string
		want    int64
		wantErr bool
	}{
		{"", 0, false},
		{"0", 0, false},
		{"209715200", 209715200, false},
		{" 5242880 ", 5242880, false},
		{"-1", 0, true},
		{"200MiB", 0, true},
		{"1.5", 0, true},
	}
	for _, tt := range tests {
		t.Run(tt.in, func(t *testing.T) {
			got, err := Config{UploadDailyBytesPerShop: tt.in}.UploadDailyBytes()
			if (err != nil) != tt.wantErr || got != tt.want {
				t.Fatalf("UploadDailyBytes(%q) = %v, %v; want %v, err %v", tt.in, got, err, tt.want, tt.wantErr)
			}
		})
	}
	if err := (Config{AppEnv: "development", Port: "4000", UploadDailyBytesPerShop: "lots"}).Validate(); err == nil {
		t.Fatal("Validate should reject a bad UPLOAD_DAILY_BYTES_PER_SHOP")
	}
}

// envExample reads .env.example into name → value (commented assignments too,
// like the published-secrets test above).
func envExample(t *testing.T) map[string]string {
	t.Helper()
	raw, err := os.ReadFile("../../../../.env.example")
	if err != nil {
		t.Fatal(err)
	}
	assignment := regexp.MustCompile(`^\s*#?\s*([A-Z][A-Z0-9_]*)=(\S*)`)
	out := map[string]string{}
	for _, line := range strings.Split(string(raw), "\n") {
		if m := assignment.FindStringSubmatch(line); m != nil {
			if _, seen := out[m[1]]; !seen {
				out[m[1]] = m[2]
			}
		}
	}
	return out
}

// Every variable Load reads is documented in .env.example, commented out or
// not (CLAUDE.md rule 6; PORT was missing, #546).
func TestEnvExampleDocumentsEveryLoadedVar(t *testing.T) {
	src, err := os.ReadFile("config.go")
	if err != nil {
		t.Fatal(err)
	}
	read := regexp.MustCompile(`\b(?:get|getOrEmpty)\("([A-Z][A-Z0-9_]*)"`).FindAllStringSubmatch(string(src), -1)
	if len(read) < 20 {
		t.Fatalf("found only %d variables in config.go; has the get() pattern changed?", len(read))
	}
	env := envExample(t)
	for _, m := range read {
		if _, ok := env[m[1]]; !ok {
			t.Errorf(".env.example doesn't document %s, which config.Load reads", m[1])
		}
	}
}

// Copying .env.example to a server and only setting APP_ENV=production must
// not start: each exposure setting in the file is refused on its own (#287).
// TRUSTED_PROXIES is the exception: its example is the tight compose list.
func TestEnvExampleExposureSettingsRefusedInProduction(t *testing.T) {
	env := envExample(t)
	apply := map[string]func(*Config, string){
		"CORS_ORIGIN":            func(c *Config, v string) { c.CORSOrigin = v },
		"SITE_URL":               func(c *Config, v string) { c.SiteURL = v },
		"S3_ACCESS_KEY":          func(c *Config, v string) { c.S3AccessKey = v },
		"SEED_DEMO_DATA":         func(c *Config, v string) { c.SeedDemoData = v },
		"S3_ENDPOINT":            func(c *Config, v string) { c.S3Endpoint = v }, // empty: compose's http://localhost
		"MEILI_KEY":              func(c *Config, v string) { c.MeiliKey = v },
		"POSTGRES_PASSWORD":      func(c *Config, v string) { c.DatabaseURL = "postgres://monica:" + v + "@db.internal:5432/monicacafe" },
		"BACKUP_ALLOW_PLAINTEXT": func(c *Config, v string) { c.BackupAllowPlaintext = "true" }, // example is false; prove true is refused
	}
	for name, set := range apply {
		v, ok := env[name]
		if !ok {
			t.Errorf(".env.example no longer documents %s", name)
			continue
		}
		c := goodProd()
		set(&c, v)
		if err := c.Validate(); err == nil {
			t.Errorf("production accepted .env.example's %s=%s", name, v)
		}
	}
	// The example's other values must not trip the new checks by themselves.
	c := goodProd()
	c.TrustedProxies = env["TRUSTED_PROXIES"]
	c.BackupAllowPlaintext = env["BACKUP_ALLOW_PLAINTEXT"]
	if err := c.Validate(); err != nil {
		t.Errorf(".env.example's TRUSTED_PROXIES / BACKUP_ALLOW_PLAINTEXT should pass production: %v", err)
	}
	for _, name := range []string{"HTTP_BIND", "REAL_IP_FROM"} {
		if env[name] == "" {
			t.Errorf(".env.example must document %s", name)
		}
	}
}

// Every top-level page directory in frontend/app is a path nginx must keep
// sending to the site, so a bucket can't be named after it (#476).
func TestReservedBucketsCoverFrontendRoutes(t *testing.T) {
	entries, err := os.ReadDir("../../../../frontend/app")
	if err != nil {
		t.Fatal(err)
	}
	reserved := map[string]bool{}
	for _, r := range ReservedBuckets {
		reserved[r] = true
	}
	n := 0
	for _, e := range entries {
		name := e.Name()
		// _private folders, (groups) and [params] aren't URL segments of their own.
		if !e.IsDir() || strings.HasPrefix(name, "_") || strings.HasPrefix(name, "(") || strings.HasPrefix(name, "[") {
			continue
		}
		n++
		if !reserved[name] {
			t.Errorf("frontend/app/%s is a route: add %q to ReservedBuckets", name, name)
		}
	}
	if n == 0 {
		t.Fatal("no route directories found in frontend/app")
	}
}

// ECPay merchant settings (#601): all or nothing, well-formed, and in
// production never ECPay's published test merchant or its stage servers.
func TestECPaySettings(t *testing.T) {
	dev := func(mut func(*Config)) Config {
		c := Config{AppEnv: "development", Port: "4000", ECPayEnv: "stage"}
		mut(&c)
		return c
	}
	sandbox := func(c *Config) {
		c.ECPayMerchantID, c.ECPayHashKey, c.ECPayHashIV = "3002607", "pwFHCqoQZGmho4w6", "EkRm7iFT261dpevs"
	}
	tests := []struct {
		name        string
		cfg         Config
		wantEnabled bool
		wantErr     string // substring; "" = valid
	}{
		{"unset: payments off", dev(func(c *Config) {}), false, ""},
		{"empty env reads as stage", dev(func(c *Config) { c.ECPayEnv = "" }), false, ""},
		{"sandbox merchant in development", dev(sandbox), true, ""},
		{"surrounding spaces trimmed", dev(func(c *Config) { sandbox(c); c.ECPayMerchantID = " 3002607 " }), true, ""},
		{"env case-insensitive", dev(func(c *Config) { sandbox(c); c.ECPayEnv = "Stage" }), true, ""},
		{"unknown env", dev(func(c *Config) { c.ECPayEnv = "sandbox" }), false, "ECPAY_ENV must be"},
		{"only the ID", dev(func(c *Config) { c.ECPayMerchantID = "3002607" }), false, "all of ECPAY_MERCHANT_ID"},
		{"IV missing", dev(func(c *Config) { sandbox(c); c.ECPayHashIV = "" }), false, "all of ECPAY_MERCHANT_ID"},
		{"non-numeric ID", dev(func(c *Config) { sandbox(c); c.ECPayMerchantID = "MC3002607" }), false, "ECPAY_MERCHANT_ID must be"},
		{"short key", dev(func(c *Config) { sandbox(c); c.ECPayHashKey = "pwFHCqoQ" }), false, "ECPAY_HASH_KEY must be"},
		{"IV with a symbol", dev(func(c *Config) { sandbox(c); c.ECPayHashIV = "EkRm7iFT261dpev!" }), false, "ECPAY_HASH_IV must be"},
		{"own merchant in production", goodProd(), true, ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			_, enabled, err := tc.cfg.ECPay()
			if tc.wantErr == "" {
				if err != nil {
					t.Fatalf("ECPay() error = %v", err)
				}
				if enabled != tc.wantEnabled {
					t.Fatalf("enabled = %v, want %v", enabled, tc.wantEnabled)
				}
				if err := tc.cfg.Validate(); err != nil {
					t.Fatalf("Validate() = %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tc.wantErr) {
				t.Fatalf("ECPay() error = %v, want it to mention %q", err, tc.wantErr)
			}
			if err := tc.cfg.Validate(); err == nil {
				t.Fatal("Validate() accepted it")
			}
		})
	}

	prod := []struct {
		name    string
		mut     func(*Config)
		wantErr string
	}{
		{"payments off", func(c *Config) { c.ECPayMerchantID, c.ECPayHashKey, c.ECPayHashIV = "", "", "" }, ""},
		{"payments off on the stage env", func(c *Config) {
			c.ECPayMerchantID, c.ECPayHashKey, c.ECPayHashIV, c.ECPayEnv = "", "", "", "stage"
		}, ""},
		{"stage env", func(c *Config) { c.ECPayEnv = "stage" }, "ECPAY_ENV must be production"},
		{"published test merchant", func(c *Config) { sandbox(c) }, "published test merchant"},
		{"published merchant ID only", func(c *Config) { c.ECPayMerchantID = "2000132" }, "published test merchant"},
		{"published IV only", func(c *Config) { c.ECPayHashIV = "h1ONHk4P4yqbl5LK" }, "published test merchant"},
	}
	for _, tc := range prod {
		t.Run("production/"+tc.name, func(t *testing.T) {
			c := goodProd()
			tc.mut(&c)
			err := c.Validate()
			if tc.wantErr == "" && err != nil {
				t.Fatalf("Validate() = %v", err)
			}
			if tc.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tc.wantErr)) {
				t.Fatalf("Validate() = %v, want it to mention %q", err, tc.wantErr)
			}
		})
	}
}
