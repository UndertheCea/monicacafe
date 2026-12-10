package store

import (
	"context"
	"errors"
)

// commentCols lists a comment's columns for the table or alias t, plus
// from_shop: whether the author owns the shop the coffee belongs to. It is
// computed from shops.owner_id on every read, so it follows ownership rather
// than being stored with the comment.
func commentCols(t string) string {
	return t + `.id, ` + t + `.user_id, ` + t + `.coffee_id, ` + t + `.body, ` + t + `.created_at, ` + t + `.edited_at,
		EXISTS (SELECT 1 FROM coffees fc JOIN shops fs ON fs.id = fc.shop_id
			WHERE fc.id = ` + t + `.coffee_id AND fs.owner_id = ` + t + `.user_id) AS from_shop`
}

// commentColumns is commentCols for the unaliased comments table.
var commentColumns = commentCols("comments")

func scanComment(row interface{ Scan(...any) error }) (*Comment, error) {
	var c Comment
	if err := row.Scan(&c.ID, &c.UserID, &c.CoffeeID, &c.Body, &c.CreatedAt, &c.EditedAt, &c.FromShop); err != nil {
		return nil, mapErr(err)
	}
	return &c, nil
}

// CreateComment inserts a comment.
func (s *Store) CreateComment(ctx context.Context, userID, coffeeID, body string) (*Comment, error) {
	return scanComment(s.db.QueryRow(ctx, `
		INSERT INTO comments (user_id, coffee_id, body) VALUES ($1, $2, $3)
		RETURNING `+commentColumns, userID, coffeeID, body))
}

// CommentByID fetches a single comment.
func (s *Store) CommentByID(ctx context.Context, id string) (*Comment, error) {
	return scanComment(s.db.QueryRow(ctx, `SELECT `+commentColumns+` FROM comments WHERE id = $1`, id))
}

// CommentsByIDs batch-fetches comments keyed by ID; ids that do not exist are
// absent from the map. Empty input runs no query.
func (s *Store) CommentsByIDs(ctx context.Context, ids []string) (map[string]*Comment, error) {
	out := make(map[string]*Comment, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := s.db.Query(ctx, `SELECT `+commentColumns+` FROM comments WHERE id = ANY($1::uuid[])`, ids)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	for rows.Next() {
		c, err := scanComment(rows)
		if err != nil {
			return nil, err
		}
		out[c.ID] = c
	}
	return out, mapErr(rows.Err())
}

// UpdateCommentBody replaces a comment's text and sets edited_at. Text equal
// to the current body changes nothing (edited_at stays as it was). A comment
// with an open report keeps its text until an admin has looked at it (#660,
// as deletes do, #630): ErrCommentReported. The check and the update are one
// statement, run after the comment row is locked (lockComment, #761): a report
// being filed holds a share lock on that row, so the statement starts only once
// it has committed and its fresh snapshot sees the report. Returns ErrNotFound
// if the comment does not exist.
func (s *Store) UpdateCommentBody(ctx context.Context, id, body string) (*Comment, error) {
	var c *Comment
	err := s.InTx(ctx, func(tx *Store) error {
		if err := tx.lockComment(ctx, id); err != nil {
			return err
		}
		var err error
		c, err = tx.updateCommentBody(ctx, id, body)
		return err
	})
	if err != nil {
		return nil, err
	}
	return c, nil
}

// lockComment takes the comment's row lock (FOR UPDATE), or ErrNotFound. Lock
// order for the report race (#761): comment row first, then the check-and-write
// statement; CreateReport takes FOR SHARE on the same row before its insert.
func (s *Store) lockComment(ctx context.Context, id string) error {
	var one int
	return mapErr(s.db.QueryRow(ctx, `SELECT 1 FROM comments WHERE id = $1 FOR UPDATE`, id).Scan(&one))
}

func (s *Store) updateCommentBody(ctx context.Context, id, body string) (*Comment, error) {
	c, err := scanComment(s.db.QueryRow(ctx, `
		WITH upd AS (
			UPDATE comments SET body = $2, edited_at = now()
			WHERE id = $1 AND body IS DISTINCT FROM $2
			  AND NOT EXISTS (SELECT 1 FROM reports
				WHERE target_type = 'COMMENT' AND target_id = $1 AND status = 'OPEN')
			RETURNING id, user_id, coffee_id, body, created_at, edited_at
		)
		SELECT `+commentCols("upd")+` FROM upd
		UNION ALL
		SELECT `+commentColumns+` FROM comments WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM upd)`, id, body))
	if err != nil {
		return nil, err
	}
	// The row came back unchanged although the text differs: only an open
	// report stops the update.
	if c.Body != body {
		return nil, ErrCommentReported
	}
	return c, nil
}

// DeleteComment removes a comment. Returns ErrNotFound if it does not exist.
func (s *Store) DeleteComment(ctx context.Context, id string) error {
	tag, err := s.db.Exec(ctx, `DELETE FROM comments WHERE id = $1`, id)
	if err != nil {
		return mapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

// ErrCommentReported: the author tried to delete (#630) or edit (#660) a
// comment that has an open report; it stays as it is until an admin has
// looked at it.
var ErrCommentReported = errors.New("store: the comment has an open report")

// DeleteOwnComment removes a comment for its author unless a report on it is
// open (#630), so whoever wrote reported text can't erase it before an admin
// sees it (deleteCoffee has the same rule, #282). The check and the delete
// are one statement, run after the row is locked (lockComment, #761) so a
// report committing meanwhile is seen. ErrNotFound if the comment doesn't exist.
func (s *Store) DeleteOwnComment(ctx context.Context, id string) error {
	return s.InTx(ctx, func(tx *Store) error {
		if err := tx.lockComment(ctx, id); err != nil {
			return err
		}
		return tx.deleteOwnComment(ctx, id)
	})
}

func (s *Store) deleteOwnComment(ctx context.Context, id string) error {
	var deleted, reported bool
	err := s.db.QueryRow(ctx, `
		WITH open AS (
			SELECT EXISTS (SELECT 1 FROM reports
				WHERE target_type = 'COMMENT' AND target_id = $1 AND status = 'OPEN') AS reported
		), del AS (
			DELETE FROM comments WHERE id = $1 AND NOT (SELECT reported FROM open) RETURNING id
		)
		SELECT EXISTS (SELECT 1 FROM del), (SELECT reported FROM open)`, id).Scan(&deleted, &reported)
	switch {
	case err != nil:
		return mapErr(err)
	case deleted:
		return nil
	case reported:
		return ErrCommentReported
	}
	return ErrNotFound
}

// CommentsByCoffee lists a page of a coffee's comments, newest first (ties
// broken by id, so pages don't overlap).
func (s *Store) CommentsByCoffee(ctx context.Context, coffeeID string, limit, offset int) ([]*Comment, error) {
	rows, err := s.db.Query(ctx, `
		SELECT `+commentColumns+` FROM comments
		WHERE coffee_id = $1 AND user_id NOT IN (`+suspendedUserIDs+`)
		ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`, coffeeID, limit, offset)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	var out []*Comment
	for rows.Next() {
		c, err := scanComment(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
	}
	return out, mapErr(rows.Err())
}

// CommentCountsByCoffeeIDs batch-counts comments per coffee. Coffees with no
// comments are absent from the map (callers should treat that as zero).
func (s *Store) CommentCountsByCoffeeIDs(ctx context.Context, coffeeIDs []string) (map[string]int, error) {
	rows, err := s.db.Query(ctx, `
		SELECT coffee_id, count(*) FROM comments
		WHERE coffee_id = ANY($1::uuid[]) AND user_id NOT IN (`+suspendedUserIDs+`)
		GROUP BY coffee_id`, coffeeIDs)
	if err != nil {
		return nil, mapErr(err)
	}
	defer rows.Close()
	out := make(map[string]int, len(coffeeIDs))
	for rows.Next() {
		var (
			id string
			n  int
		)
		if err := rows.Scan(&id, &n); err != nil {
			return nil, mapErr(err)
		}
		out[id] = n
	}
	return out, mapErr(rows.Err())
}

// CommentsByShop lists a page of the comments on every coffee of a shop
// (drafts included, archived coffees not: they resolve to no coffee, #432),
// newest first, plus the total.
func (s *Store) CommentsByShop(ctx context.Context, shopID string, limit, offset int) ([]*Comment, int, error) {
	return s.commentPage(ctx, `FROM comments cm JOIN coffees c ON c.id = cm.coffee_id
		WHERE c.shop_id = $1 AND c.archived_at IS NULL AND cm.user_id NOT IN (`+suspendedUserIDs+`)`, shopID, limit, offset)
}

// commentPage runs a newest-first, offset-paged comment listing over `from`
// (a FROM … WHERE clause aliasing comments as cm, with one parameter $1).
func (s *Store) commentPage(ctx context.Context, from string, arg any, limit, offset int) ([]*Comment, int, error) {
	var (
		total int
		out   []*Comment
	)
	err := s.inSnapshot(ctx, func(db DB) error {
		if err := db.QueryRow(ctx, `SELECT count(*) `+from, arg).Scan(&total); err != nil {
			return mapErr(err)
		}
		rows, err := db.Query(ctx, `SELECT `+commentCols("cm")+` `+from+`
			ORDER BY cm.created_at DESC, cm.id LIMIT $2 OFFSET $3`, arg, limit, offset)
		if err != nil {
			return mapErr(err)
		}
		defer rows.Close()
		out = []*Comment{}
		for rows.Next() {
			c, err := scanComment(rows)
			if err != nil {
				return err
			}
			out = append(out, c)
		}
		return mapErr(rows.Err())
	})
	if err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// suspendedUserIDs lists accounts an admin suspended (#224). Their comments are
// hidden from coffee pages, counts and the seller's inbox; the author's own
// list (CommentsByUser) still shows them.
const suspendedUserIDs = `SELECT id FROM users WHERE suspended_at IS NOT NULL`

// CommentsByUser lists a page of a user's comments, newest first, plus the total.
func (s *Store) CommentsByUser(ctx context.Context, userID string, limit, offset int) ([]*Comment, int, error) {
	return s.commentPage(ctx, `FROM comments cm WHERE cm.user_id = $1`, userID, limit, offset)
}
