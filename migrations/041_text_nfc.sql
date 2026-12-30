-- 041: compose text stored before #1026 to NFC (#1030).
--
-- Since #1026 the API stores seller and user text NFC-composed (cleanTextMode,
-- cleanFlavorNotes) and searches fold queries to composed form, so a row saved
-- earlier with decomposed accents ("Narin\u0303o") never matched a search, and
-- resending it unchanged compared NFC input with the raw stored bytes. Only
-- rows that aren't NFC already are touched. Composing never lengthens text, so
-- the length CHECKs still hold. Flavour notes that become the same note
-- (case-insensitively, as cleanFlavorNotes de-duplicates) keep the first.
-- audit_log reasons stay as written: the log is append-only (017's trigger
-- refuses the UPDATE and the whole migration with it, #1047) and is never
-- searched or compared.
UPDATE coffees SET name = normalize(name, NFC) WHERE name IS NOT NFC NORMALIZED;
UPDATE coffees SET description = normalize(description, NFC) WHERE description IS NOT NFC NORMALIZED;
UPDATE coffees SET producer = normalize(producer, NFC) WHERE producer IS NOT NFC NORMALIZED;
UPDATE coffees SET region = normalize(region, NFC) WHERE region IS NOT NFC NORMALIZED;
UPDATE coffees SET flavor_notes = ARRAY(
    SELECT n FROM (
      SELECT normalize(u.n, NFC) AS n, u.ord,
             row_number() OVER (PARTITION BY lower(normalize(u.n, NFC)) ORDER BY u.ord) AS rn
      FROM unnest(flavor_notes) WITH ORDINALITY AS u(n, ord)
    ) x WHERE rn = 1 ORDER BY ord)
  WHERE EXISTS (SELECT 1 FROM unnest(flavor_notes) AS n WHERE n IS NOT NFC NORMALIZED);
UPDATE shops SET name = normalize(name, NFC) WHERE name IS NOT NFC NORMALIZED;
UPDATE shops SET description = normalize(description, NFC) WHERE description IS NOT NFC NORMALIZED;
UPDATE shops SET city = normalize(city, NFC) WHERE city IS NOT NFC NORMALIZED;
UPDATE comments SET body = normalize(body, NFC) WHERE body IS NOT NFC NORMALIZED;
UPDATE users SET display_name = normalize(display_name, NFC) WHERE display_name IS NOT NFC NORMALIZED;
UPDATE reports SET note = normalize(note, NFC) WHERE note IS NOT NFC NORMALIZED;

-- The baseline marker (scripts/migrate.sh) and a note for whoever reads the schema.
COMMENT ON COLUMN coffees.flavor_notes IS 'Stored NFC-composed and de-duplicated case-insensitively (graph cleanFlavorNotes, #1026, #1030)';
