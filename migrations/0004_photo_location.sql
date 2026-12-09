ALTER TABLE photos ADD COLUMN location TEXT CHECK (location IS NULL OR json_valid(location));
