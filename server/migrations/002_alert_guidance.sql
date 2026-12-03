-- Every alert answers three questions in plain words: what happened (explanation), why it matters, what to do.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS why text;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS action text;
