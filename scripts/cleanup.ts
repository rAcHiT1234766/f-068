import { db } from "../app/db.ts";
try {
  const { rowCount } =
    await db.query(`DELETE FROM users u WHERE email IS NULL AND EXISTS
 (SELECT 1 FROM sessions WHERE owner=u.id AND kind='eval' AND expires_at<now())
 AND NOT EXISTS(SELECT 1 FROM sessions WHERE owner=u.id AND NOT revoked AND expires_at>now())`);
  console.log("Expired evaluation accounts removed:", rowCount);
} finally {
  await db.end();
}
