// Writes one row to audit_logs (who, what, when, IP, device, details).
// Pass a transaction client as `db` so the log is saved together with the
// change it describes. NEVER put passwords or hashes in `details`.
async function writeAudit(db, req, { userId, action, module, details = {} }) {
  await db.query(
    `INSERT INTO audit_logs (user_id, action, module, details, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      userId ?? req.user?.id ?? null,
      action,
      module,
      details,
      req.ip ?? null,
      req.get('user-agent')?.slice(0, 500) ?? null,
    ],
  );
}

// Compares two objects and returns only the fields that changed:
// { old: { email: 'a@x.com' }, new: { email: 'b@x.com' } }
function changedFields(before, after, fields) {
  const result = { old: {}, new: {} };
  for (const field of fields) {
    if (before[field] !== after[field]) {
      result.old[field] = before[field];
      result.new[field] = after[field];
    }
  }
  return result;
}

module.exports = { writeAudit, changedFields };
