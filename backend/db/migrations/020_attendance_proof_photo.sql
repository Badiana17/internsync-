CREATE TABLE attendance_proof_photos (
  attendance_record_id integer PRIMARY KEY REFERENCES attendance_records (id) ON DELETE CASCADE,
  jpeg_base64 text NOT NULL CHECK (length(jpeg_base64) BETWEEN 1 AND 43692),
  created_at timestamptz NOT NULL DEFAULT now()
);
