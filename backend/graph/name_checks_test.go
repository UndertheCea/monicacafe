package graph

import (
	"strings"
	"testing"

	"github.com/underthecea/monicacafe/backend/internal/auth"
)

// wantAPIErr checks err is nil (code == "") or an apiError with that code and field.
func wantAPIErr(t *testing.T, err error, code, field string) {
	t.Helper()
	if code == "" {
		if err != nil {
			t.Fatalf("want nil, got %v", err)
		}
		return
	}
	ae, ok := err.(*apiError)
	if !ok {
		t.Fatalf("want apiError %s/%s, got %v", code, field, err)
	}
	if ae.code != code || ae.field != field {
		t.Fatalf("got code=%s field=%s, want code=%s field=%s", ae.code, ae.field, code, field)
	}
}

var (
	userClaims  = &auth.Claims{UserID: "u1", Role: "BUYER"}
	adminClaims = &auth.Claims{UserID: "a1", Role: "ADMIN"}
)

func TestCheckDisplayName(t *testing.T) {
	tests := []struct {
		name        string
		c           *auth.Claims
		in          string
		code, field string
	}{
		{"plain name", userClaims, "Mei", "", ""},
		{"nil claims plain", nil, "Mei", "", ""},
		{"reserved english refused", userClaims, "admin", CodeBadInput, "displayName"},
		{"reserved cjk refused", userClaims, "官方客服", CodeBadInput, "displayName"},
		{"reserved nil claims refused", nil, "Official", CodeBadInput, "displayName"},
		{"reserved allowed for admin", adminClaims, "Moni Cafe 客服", "", ""},
		{"phone refused", userClaims, "0912-345-678", CodeContactInfo, "displayName"},
		{"phone refused for admin too", adminClaims, "0912-345-678", CodeContactInfo, "displayName"},
		{"email refused", userClaims, "me@example.com", CodeContactInfo, "displayName"},
		{"line id refused", userClaims, "LINE ID: mei_123", CodeContactInfo, "displayName"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			wantAPIErr(t, checkDisplayName(tc.c, tc.in), tc.code, tc.field)
		})
	}
}

func TestCheckShopName(t *testing.T) {
	tests := []struct {
		name        string
		c           *auth.Claims
		in, stored  string
		code, field string
	}{
		{"new plain", userClaims, "Moni Roasters", "", "", ""},
		{"reserved new refused", userClaims, "Moni Cafe 客服", "", CodeBadInput, "name"},
		{"reserved new allowed for admin", adminClaims, "Moni Cafe 客服", "", "", ""},
		{"reserved changed refused", userClaims, "Official Beans", "Beans", CodeBadInput, "name"},
		{"unchanged reserved passes", userClaims, "Moni Cafe 客服", "Moni Cafe 客服", "", ""},
		{"unchanged contact info passes", userClaims, "Call 0912-345-678", "Call 0912-345-678", "", ""},
		{"changed phone refused", userClaims, "Beans 0912-345-678", "Beans", CodeContactInfo, "name"},
		{"changed phone refused for admin", adminClaims, "Beans 0912-345-678", "Beans", CodeContactInfo, "name"},
		{"changed url refused", userClaims, "https://example.com", "", CodeContactInfo, "name"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			wantAPIErr(t, checkShopName(tc.c, tc.in, tc.stored), tc.code, tc.field)
		})
	}
}

func TestCheckShopSlug(t *testing.T) {
	tests := []struct {
		name        string
		c           *auth.Claims
		in          string
		code, field string
	}{
		{"plain", userClaims, "moni-roasters", "", ""},
		{"digits in a plain slug", userClaims, "beans-2024", "", ""},
		{"platform name refused", userClaims, "moni-cafe-beans", CodeBadInput, "slug"},
		{"staff word refused", userClaims, "official-beans", CodeBadInput, "slug"},
		{"staff word allowed for admin", adminClaims, "official-beans", "", ""},
		{"phone refused", userClaims, "0912-345-678", CodeContactInfo, "slug"},
		{"phone refused for admin", adminClaims, "beans-0912345678", CodeContactInfo, "slug"},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			wantAPIErr(t, checkShopSlug(tc.c, tc.in), tc.code, tc.field)
		})
	}
}

func TestNoNewContactInfoText(t *testing.T) {
	tests := []struct {
		name           string
		field          string
		text, stored   string
		wantCode, want string
	}{
		{"clean new", "description", "Nice beans", "", "", ""},
		{"equal contact info passes", "description", "call 0912-345-678", "call 0912-345-678", "", ""},
		{"empty equal", "description", "", "", "", ""},
		{"new contact info refused", "description", "call 0912-345-678", "", CodeContactInfo, "description"},
		{"changed to contact info refused", "bio", "line: @mei123 add me", "old bio", CodeContactInfo, "bio"},
		{"changed clean passes", "bio", "new bio", "old bio", "", ""},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			wantAPIErr(t, noNewContactInfoText(tc.field, tc.text, tc.stored), tc.wantCode, tc.want)
		})
	}
}

func TestNoNewContactInfoNotes(t *testing.T) {
	tests := []struct {
		name          string
		notes, stored []string
		code          string
	}{
		{"both nil", nil, nil, ""},
		{"empty notes", []string{}, []string{"a 0912-345-678"}, ""},
		{"clean new notes", []string{"berry", "cocoa"}, nil, ""},
		{"stored contact note unchanged passes", []string{"berry", "call 0912-345-678"}, []string{"call 0912-345-678"}, ""},
		{"new contact note refused", []string{"berry", "call 0912-345-678"}, []string{"berry"}, CodeContactInfo},
		{"new contact note refused, no stored", []string{"me@example.com"}, nil, CodeContactInfo},
		{"changed stored note refused", []string{"call 0912-345-679"}, []string{"call 0912-345-678"}, CodeContactInfo},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			wantAPIErr(t, noNewContactInfoNotes(tc.notes, tc.stored), tc.code, "flavorNotes")
		})
	}
}

func TestModerationReason(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
		bad  bool
	}{
		{"empty", "", "", true},
		{"spaces", "   \t ", "", true},
		{"one char", "x", "x", false},
		{"trimmed", "  spam  ", "spam", false},
		{"max len", strings.Repeat("a", maxReasonLen), strings.Repeat("a", maxReasonLen), false},
		{"max len cjk", strings.Repeat("字", maxReasonLen), strings.Repeat("字", maxReasonLen), false},
		{"max len plus one", strings.Repeat("a", maxReasonLen+1), "", true},
		{"bidi override", "spam ‮ txt", "", true},
		{"zero width space", "sp​am", "", true},
		{"nul", "sp\x00am", "", true},
		{"newline refused", "a\nb", "", true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			got, err := moderationReason(tc.in)
			if tc.bad {
				wantAPIErr(t, err, CodeBadInput, "reason")
				return
			}
			if err != nil || got != tc.want {
				t.Fatalf("got %q, %v; want %q", got, err, tc.want)
			}
		})
	}
}
