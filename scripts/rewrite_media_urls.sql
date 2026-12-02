-- Moni Cafe — point saved image URLs at a new media origin (#624).
--
--   psql "$DATABASE_URL" -v old=https://monicafe.tw/media -v new=https://cdn.monicafe.tw/media \
--        -f scripts/rewrite_media_urls.sql
--
-- Every saved image URL (shop logo / banner, coffee gallery) is the media base
-- (MEDIA_PUBLIC_URL, or S3_ENDPOINT/S3_BUCKET when that is empty) + "/" + the
-- object key. After changing that base, run this with the old and new values,
-- or sellers can't save their galleries (the API accepts only URLs under the
-- current base) and the old links fall outside the CSP's img-src. Only the
-- prefix changes, keys stay, so the bucket and the orphan sweep are untouched.
-- A trailing "/" on either value is ignored. Prints how many rows changed; safe
-- to re-run (a second run finds nothing under the old base).

\set ON_ERROR_STOP on

SELECT rtrim(:'old', '/') AS old_base, rtrim(:'new', '/') AS new_base \gset

SELECT :'old_base' ~ '^https?://[^/?#]+' AND :'new_base' ~ '^https?://[^/?#]+' AND :'old_base' <> :'new_base' AS bases_ok \gset
\if :bases_ok
\else
  \echo 'rewrite_media_urls: -v old=… and -v new=… must be two different http(s) media bases'
  -- ON_ERROR_STOP turns this into psql exit status 3, before anything is changed.
  SELECT 1 / 0;
\endif

BEGIN;

CREATE TEMP TABLE media_base ON COMMIT DROP AS
  SELECT :'old_base' || '/' AS old_prefix, :'new_base' || '/' AS new_prefix;

CREATE FUNCTION pg_temp.rebase(u text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN starts_with(u, b.old_prefix) THEN b.new_prefix || substr(u, length(b.old_prefix) + 1) ELSE u END
  FROM media_base b
$$;

WITH b AS (SELECT old_prefix FROM media_base)
UPDATE shops s SET logo_url = pg_temp.rebase(logo_url), banner_url = pg_temp.rebase(banner_url)
FROM b WHERE starts_with(s.logo_url, b.old_prefix) OR starts_with(s.banner_url, b.old_prefix);

WITH b AS (SELECT old_prefix FROM media_base)
UPDATE coffees c SET image_urls = ARRAY(SELECT pg_temp.rebase(u) FROM unnest(c.image_urls) WITH ORDINALITY AS t(u, n) ORDER BY n)
FROM b WHERE EXISTS (SELECT 1 FROM unnest(c.image_urls) AS u WHERE starts_with(u, b.old_prefix));

COMMIT;
