package main

import (
	"github.com/underthecea/monicacafe/backend/graph"
	"github.com/underthecea/monicacafe/backend/internal/platform/config"
	"github.com/underthecea/monicacafe/backend/internal/ratelimit"
)

// limiterFactory returns a function that builds one limiter per bucket and
// counts its rejections under the bucket name (rejected gives the counter).
func limiterFactory(rejected func(bucket string) func()) func(string, ratelimit.Rule) *ratelimit.Limiter {
	return func(bucket string, rule ratelimit.Rule) *ratelimit.Limiter {
		l := ratelimit.New(rule)
		l.OnReject(rejected(bucket))
		return l
	}
}

// buildLimits wires every resolver limiter to its RATE_LIMIT_* rule. A field
// left out here would be nil, and a nil limiter allows everything, so
// limits_test.go checks that each field is set from the rule of the same name
// (#793).
func buildLimits(rules config.RateLimitRules, lim func(string, ratelimit.Rule) *ratelimit.Limiter) graph.Limits {
	return graph.Limits{
		LoginIP:      lim("login_ip", rules.LoginIP),
		LoginEmail:   lim("login_email", rules.LoginEmail),
		LoginEmailIP: lim("login_email_ip", rules.LoginEmailIP),
		RegisterIP:   lim("register_ip", rules.RegisterIP),
		RefreshIP:    lim("refresh_ip", rules.RefreshIP),

		CommentUser:  lim("comment_user", rules.CommentUser),
		UploadUser:   lim("upload_user", rules.UploadUser),
		PasswordUser: lim("password_user", rules.PasswordUser),
		SaveUser:     lim("save_user", rules.SaveUser),
		CartUser:     lim("cart_user", rules.CartUser),
		ReportUser:   lim("report_user", rules.ReportUser),

		SellerWriteUser:  lim("seller_write_user", rules.SellerWriteUser),
		ExportUser:       lim("export_user", rules.ExportUser),
		AccountWriteUser: lim("account_write_user", rules.AccountWriteUser),
		ProfileUser:      lim("profile_user", rules.ProfileUser),
	}
}
