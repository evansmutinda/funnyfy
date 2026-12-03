-- Archive finished caricatures in Google Drive.
-- Safe to run on the Supabase SQL editor.

ALTER TABLE users ADD COLUMN IF NOT EXISTS drive_folder_id VARCHAR(255);
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS drive_file_id VARCHAR(255);

COMMENT ON COLUMN users.drive_folder_id IS 'Google Drive folder id under replicate/{userId}.';
COMMENT ON COLUMN jobs.drive_file_id IS 'Google Drive file id of the archived caricature.';
