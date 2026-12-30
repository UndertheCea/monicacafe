-- 041: compose text stored before #1026 to NFC (#1030).
--
-- Since #1026 the API stores seller and user text NFC-composed (cleanTextMode,
-- cleanFlavorNotes) and searches fold queries to composed form, so a row saved
-- earlier with decomposed accents ("Narin\u0303o") never matched a search, and
-- resending it unchanged compared NFC input with the raw stored bytes. Only
-- rows that aren't NFC already are touched. Composing can lengthen text: the
-- composition exclusions (U+0958, U+FB1D, U+0344, …) become two code points, so
-- a row that would no longer fit its length CHECK (001, 010, 018, 019, 031)
-- keeps its stored text instead of aborting the migration and the stack with
-- it (#1056); the API has counted after NFC since #1026. Flavour notes that become the same note
-- (case-insensitively, as cleanFlavorNotes de-duplicates) keep the first.
-- audit_log reasons stay as written: the log is append-only (017's trigger
-- refuses the UPDATE and the whole migration with it, #1047) and is never
-- searched or compared.
UPDATE coffees SET name = normalize(name, NFC)
  WHERE name IS NOT NFC NORMALIZED AND char_length(normalize(name, NFC)) <= 120;
UPDATE coffees SET description = normalize(description, NFC)
  WHERE description IS NOT NFC NORMALIZED AND char_length(normalize(description, NFC)) <= 5000;
UPDATE coffees SET producer = normalize(producer, NFC)
  WHERE producer IS NOT NFC NORMALIZED AND char_length(normalize(producer, NFC)) <= 100;
UPDATE coffees SET region = normalize(region, NFC)
  WHERE region IS NOT NFC NORMALIZED AND char_length(normalize(region, NFC)) <= 100;
UPDATE coffees SET flavor_notes = ARRAY(
    SELECT n FROM (
      SELECT normalize(u.n, NFC) AS n, u.ord,
             row_number() OVER (PARTITION BY lower(normalize(u.n, NFC)) ORDER BY u.ord) AS rn
      FROM unnest(flavor_notes) WITH ORDINALITY AS u(n, ord)
    ) x WHERE rn = 1 ORDER BY ord)
  WHERE EXISTS (SELECT 1 FROM unnest(flavor_notes) AS n WHERE n IS NOT NFC NORMALIZED)
    AND NOT EXISTS (SELECT 1 FROM unnest(flavor_notes) AS n WHERE char_length(normalize(n, NFC)) > 30);
UPDATE shops SET name = normalize(name, NFC)
  WHERE name IS NOT NFC NORMALIZED AND char_length(normalize(name, NFC)) <= 80;
UPDATE shops SET description = normalize(description, NFC)
  WHERE description IS NOT NFC NORMALIZED AND char_length(normalize(description, NFC)) <= 2000;
UPDATE shops SET city = normalize(city, NFC)
  WHERE city IS NOT NFC NORMALIZED AND char_length(normalize(city, NFC)) <= 40;
UPDATE comments SET body = normalize(body, NFC)
  WHERE body IS NOT NFC NORMALIZED AND char_length(normalize(body, NFC)) <= 500;
UPDATE users SET display_name = normalize(display_name, NFC)
  WHERE display_name IS NOT NFC NORMALIZED AND char_length(normalize(display_name, NFC)) <= 50;
UPDATE reports SET note = normalize(note, NFC)
  WHERE note IS NOT NFC NORMALIZED AND char_length(normalize(note, NFC)) <= 500;

-- The baseline marker (scripts/migrate.sh) and a note for whoever reads the schema.
COMMENT ON COLUMN coffees.flavor_notes IS 'Stored NFC-composed and de-duplicated case-insensitively (graph cleanFlavorNotes, #1026, #1030)';
