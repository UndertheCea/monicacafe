package graph_test

import (
	"context"
	"fmt"
	"testing"
	"time"
)

// TestDirectTakedownsCloseReports (#610): an admin who deletes a comment,
// takes a coffee down or suspends a shop directly (not through resolveReport)
// closes the open reports on that target as ACTIONED, in the same transaction;
// reports on other targets stay open, and reinstating the shop reopens nothing.
// Requires TEST_DATABASE_URL.
func TestDirectTakedownsCloseReports(t *testing.T) {
	url, pool := newTestServer(t)
	ctx := context.Background()
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	adminEmail := "dtadmin+" + run + "@example.com"
	admin, adminAuth := register(t, url, adminEmail)
	seller, _ := register(t, url, "dtseller+"+run+"@example.com")
	buyer, _ := register(t, url, "dtbuyer+"+run+"@example.com")
	reporter, _ := register(t, url, "dtreporter+"+run+"@example.com")
	if _, err := pool.Exec(ctx, `UPDATE users SET role = 'ADMIN' WHERE id = $1`, adminAuth.User.ID); err != nil {
		t.Fatal(err)
	}
	// Sign in again so the access token carries the ADMIN role.
	var relogin struct{ Login authPayload }
	admin.mustDo(`mutation($in: LoginInput!) { login(input: $in) { accessToken } }`,
		map[string]any{"in": map[string]any{"email": adminEmail, "password": "correct-horse-battery"}}, &relogin)
	admin.token = relogin.Login.AccessToken

	var shop struct{ CreateShop struct{ ID string } }
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "dt-" + run, "name": "下架測試 " + run, "description": "", "city": "台南市"}}, &shop)
	shopID := shop.CreateShop.ID
	publishTestCoffee(t, pool, shopID)
	publishTestCoffee(t, pool, shopID)
	var coffeeID, otherID string
	if err := pool.QueryRow(ctx, `SELECT id FROM coffees WHERE shop_id = $1 ORDER BY id LIMIT 1`, shopID).Scan(&coffeeID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `SELECT id FROM coffees WHERE shop_id = $1 AND id <> $2`, shopID, coffeeID).Scan(&otherID); err != nil {
		t.Fatal(err)
	}
	var cm struct{ AddComment struct{ ID string } }
	buyer.mustDo(`mutation($in: AddCommentInput!) { addComment(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"coffeeId": coffeeID, "body": "加我好友"}}, &cm)
	commentID := cm.AddComment.ID

	const reportQ = `mutation($tt: ReportTargetType!, $id: ID!) { report(targetType: $tt, targetId: $id, reason: SPAM) }`
	for _, r := range []struct{ tt, id string }{
		{"COMMENT", commentID}, {"COFFEE", coffeeID}, {"COFFEE", otherID}, {"SHOP", shopID},
	} {
		reporter.mustDo(reportQ, map[string]any{"tt": r.tt, "id": r.id}, nil)
	}
	buyer.mustDo(reportQ, map[string]any{"tt": "COFFEE", "id": coffeeID}, nil) // two reports, one target

	status := func(t *testing.T, targetID string) (open, actioned int) {
		t.Helper()
		if err := pool.QueryRow(ctx, `
			SELECT count(*) FILTER (WHERE status = 'OPEN'),
			       count(*) FILTER (WHERE status = 'ACTIONED' AND handled_by = $2 AND handled_at IS NOT NULL)
			FROM reports WHERE target_id = $1`, targetID, adminAuth.User.ID).Scan(&open, &actioned); err != nil {
			t.Fatal(err)
		}
		return open, actioned
	}

	for _, tc := range []struct {
		name, mutation, target string
		wantClosed             int
	}{
		{"comment deleted", `mutation($id: ID!) { deleteComment(id: $id, reason: "contact details") }`, commentID, 1},
		{"coffee taken down", `mutation($id: ID!) { adminUnpublishCoffee(id: $id, reason: "mislabelled") { id } }`, coffeeID, 2},
		{"shop suspended", `mutation($id: ID!) { suspendShop(id: $id, reason: "spam") { id } }`, shopID, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			admin.t = t
			defer func() { admin.t = nil }()
			admin.mustDo(tc.mutation, map[string]any{"id": tc.target}, nil)
			if open, actioned := status(t, tc.target); open != 0 || actioned != tc.wantClosed {
				t.Fatalf("open = %d, actioned = %d; want 0, %d", open, actioned, tc.wantClosed)
			}
		})
	}
	admin.t = t
	if open, _ := status(t, otherID); open != 1 {
		t.Fatalf("a report on another coffee was closed: open = %d", open)
	}
	// Reinstating closes and reopens nothing.
	admin.mustDo(`mutation($id: ID!) { unsuspendShop(id: $id, reason: "appeal") { id } }`, map[string]any{"id": shopID}, nil)
	if open, actioned := status(t, shopID); open != 0 || actioned != 1 {
		t.Fatalf("after reinstating: open = %d, actioned = %d", open, actioned)
	}
}

// TestSuspendUserClosesShopReports (#631): suspending a seller suspends their
// shop too, and that settles the shop's open reports like suspendShop does.
// Requires TEST_DATABASE_URL.
func TestSuspendUserClosesShopReports(t *testing.T) {
	url, pool := newTestServer(t)
	ctx := context.Background()
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	adminEmail := "suadmin+" + run + "@example.com"
	admin, adminAuth := register(t, url, adminEmail)
	seller, sellerAuth := register(t, url, "suseller+"+run+"@example.com")
	reporter, _ := register(t, url, "sureporter+"+run+"@example.com")
	if _, err := pool.Exec(ctx, `UPDATE users SET role = 'ADMIN' WHERE id = $1`, adminAuth.User.ID); err != nil {
		t.Fatal(err)
	}
	var relogin struct{ Login authPayload }
	admin.mustDo(`mutation($in: LoginInput!) { login(input: $in) { accessToken } }`,
		map[string]any{"in": map[string]any{"email": adminEmail, "password": "correct-horse-battery"}}, &relogin)
	admin.token = relogin.Login.AccessToken

	var shop struct{ CreateShop struct{ ID string } }
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "su-" + run, "name": "停權測試 " + run, "description": "", "city": "台南市"}}, &shop)
	shopID := shop.CreateShop.ID
	publishTestCoffee(t, pool, shopID)
	reporter.mustDo(`mutation($tt: ReportTargetType!, $id: ID!) { report(targetType: $tt, targetId: $id, reason: SPAM) }`,
		map[string]any{"tt": "SHOP", "id": shopID}, nil)

	admin.mustDo(`mutation($id: ID!) { suspendUser(id: $id, reason: "spam") { id } }`,
		map[string]any{"id": sellerAuth.User.ID}, nil)
	var open, actioned int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE status = 'OPEN'),
		       count(*) FILTER (WHERE status = 'ACTIONED' AND handled_by = $2)
		FROM reports WHERE target_id = $1`, shopID, adminAuth.User.ID).Scan(&open, &actioned); err != nil {
		t.Fatal(err)
	}
	if open != 0 || actioned != 1 {
		t.Fatalf("shop reports after suspending the owner: open = %d, actioned = %d; want 0, 1", open, actioned)
	}
}

// TestReportedCommentStays (#630, #660): the author can't delete or edit a
// comment while a report on it is open (CONFLICT, field "reports"); an unreported one goes as
// before. Deleting the account still works and settles the open report, so
// /admin isn't left with a report on nothing. Requires TEST_DATABASE_URL.
func TestReportedCommentStays(t *testing.T) {
	url, pool := newTestServer(t)
	ctx := context.Background()
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	seller, _ := register(t, url, "rcseller+"+run+"@example.com")
	author, _ := register(t, url, "rcauthor+"+run+"@example.com")
	reporter, _ := register(t, url, "rcreporter+"+run+"@example.com")

	var shop struct{ CreateShop struct{ ID string } }
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "rc-" + run, "name": "檢舉留言 " + run, "description": "", "city": "台南市"}}, &shop)
	publishTestCoffee(t, pool, shop.CreateShop.ID)
	var coffeeID string
	if err := pool.QueryRow(ctx, `SELECT id FROM coffees WHERE shop_id = $1`, shop.CreateShop.ID).Scan(&coffeeID); err != nil {
		t.Fatal(err)
	}
	comment := func(body string) string {
		var cm struct{ AddComment struct{ ID string } }
		author.mustDo(`mutation($in: AddCommentInput!) { addComment(input: $in) { id } }`,
			map[string]any{"in": map[string]any{"coffeeId": coffeeID, "body": body}}, &cm)
		return cm.AddComment.ID
	}
	reported, plain := comment("很難喝"), comment("還不錯")
	reporter.mustDo(`mutation($tt: ReportTargetType!, $id: ID!) { report(targetType: $tt, targetId: $id, reason: SPAM) }`,
		map[string]any{"tt": "COMMENT", "id": reported}, nil)

	// Nor rewrite it (#660): the admin must see the text that was reported.
	// Sending the same text is still a no-op, not a refusal; the other
	// comment can be edited.
	const upd = `mutation($id: ID!, $b: String!) { updateComment(id: $id, body: $b) { body } }`
	r := author.do(upd, map[string]any{"id": reported, "b": "還可以"}, nil)
	if len(r.Errors) == 0 || r.Errors[0].Extensions["code"] != "CONFLICT" || r.Errors[0].Extensions["field"] != "reports" {
		t.Fatalf("editing a reported comment: errors = %+v, want CONFLICT on reports", r.Errors)
	}
	var body string
	if err := pool.QueryRow(ctx, `SELECT body FROM comments WHERE id = $1`, reported).Scan(&body); err != nil {
		t.Fatal(err)
	}
	if body != "很難喝" {
		t.Fatalf("reported comment's body = %q, want it unchanged", body)
	}
	author.mustDo(upd, map[string]any{"id": reported, "b": "很難喝"}, nil)
	author.mustDo(upd, map[string]any{"id": plain, "b": "還算不錯"}, nil)

	const del = `mutation($id: ID!) { deleteComment(id: $id) }`
	r = author.do(del, map[string]any{"id": reported}, nil)
	if len(r.Errors) == 0 || r.Errors[0].Extensions["code"] != "CONFLICT" || r.Errors[0].Extensions["field"] != "reports" {
		t.Fatalf("deleting a reported comment: errors = %+v, want CONFLICT on reports", r.Errors)
	}
	author.mustDo(del, map[string]any{"id": plain}, nil)
	var left int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM comments WHERE id = ANY($1::uuid[])`,
		[]string{reported, plain}).Scan(&left); err != nil {
		t.Fatal(err)
	}
	if left != 1 {
		t.Fatalf("comments left = %d, want only the reported one", left)
	}

	author.mustDo(`mutation($p: String!) { deleteAccount(password: $p) }`, map[string]any{"p": "correct-horse-battery"}, nil)
	var status string
	if err := pool.QueryRow(ctx, `SELECT status FROM reports WHERE target_id = $1`, reported).Scan(&status); err != nil {
		t.Fatal(err)
	}
	if status != "ACTIONED" {
		t.Fatalf("report after the author deleted their account: %s, want ACTIONED", status)
	}
}

// TestAdminEditIsAudited (#632): an admin changing someone else's shop through
// a seller mutation leaves an ADMIN_EDIT entry naming the mutation; the
// owner's own edits leave none. Requires TEST_DATABASE_URL.
func TestAdminEditIsAudited(t *testing.T) {
	url, pool := newTestServer(t)
	ctx := context.Background()
	run := fmt.Sprintf("%d", time.Now().UnixNano())
	adminEmail := "aeadmin+" + run + "@example.com"
	admin, adminAuth := register(t, url, adminEmail)
	seller, _ := register(t, url, "aeseller+"+run+"@example.com")
	if _, err := pool.Exec(ctx, `UPDATE users SET role = 'ADMIN' WHERE id = $1`, adminAuth.User.ID); err != nil {
		t.Fatal(err)
	}
	var relogin struct{ Login authPayload }
	admin.mustDo(`mutation($in: LoginInput!) { login(input: $in) { accessToken } }`,
		map[string]any{"in": map[string]any{"email": adminEmail, "password": "correct-horse-battery"}}, &relogin)
	admin.token = relogin.Login.AccessToken

	var shop struct{ CreateShop struct{ ID string } }
	seller.mustDo(`mutation($in: CreateShopInput!) { createShop(input: $in) { id } }`,
		map[string]any{"in": map[string]any{"slug": "ae-" + run, "name": "修改測試 " + run, "description": "", "city": "台南市"}}, &shop)
	shopID := shop.CreateShop.ID
	const upd = `mutation($id: ID!, $d: String!) { updateShop(id: $id, input: {description: $d}) { id } }`
	entries := func() (n int, actor, reason string) {
		t.Helper()
		if err := pool.QueryRow(ctx, `
			SELECT count(*), coalesce(max(actor_id::text), ''), coalesce(max(reason), '')
			FROM audit_log WHERE action = 'ADMIN_EDIT' AND target_type = 'SHOP' AND target_id = $1`, shopID).Scan(&n, &actor, &reason); err != nil {
			t.Fatal(err)
		}
		return n, actor, reason
	}

	seller.mustDo(upd, map[string]any{"id": shopID, "d": "自家烘焙"}, nil)
	if n, _, _ := entries(); n != 0 {
		t.Fatalf("the owner's own edit was audited: %d entries", n)
	}
	admin.mustDo(upd, map[string]any{"id": shopID, "d": "已移除聯絡方式"}, nil)
	if n, actor, reason := entries(); n != 1 || actor != adminAuth.User.ID || reason != "updateShop" {
		t.Fatalf("admin edit: %d entries, actor %q, reason %q; want 1, the admin, updateShop", n, actor, reason)
	}
	// A refused admin write (bad input) records nothing.
	if r := admin.do(`mutation($id: ID!) { updateShop(id: $id, input: {name: ""}) { id } }`, map[string]any{"id": shopID}, nil); len(r.Errors) == 0 {
		t.Fatal("an empty name was accepted")
	}
	if n, _, _ := entries(); n != 1 {
		t.Fatalf("a refused admin edit was audited: %d entries", n)
	}
}
