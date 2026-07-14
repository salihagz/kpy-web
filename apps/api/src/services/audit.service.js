'use strict';

const crypto = require('node:crypto');

const SENSITIVE_KEYS = new Set([
  'password', 'password_hash', 'passwordhash', 'hash',
  'salt', 'password_salt', 'passwordsalt',
  'token', 'accesstoken', 'refreshtoken',
  'secret', 'sessionsecret',
  'cookie', 'sessionid', 'session_id',
  'database_url', 'databaseurl',
]);

function isSensitiveKey(key) {
  const lower = key.toLowerCase().replace(/[_-]/g, '');
  return SENSITIVE_KEYS.has(lower) || lower.includes('password') || lower.includes('secret') ||
    lower.includes('token') || lower.includes('cookie') || lower.includes('session');
}

function safeJsonReplacer(key, value) {
  if (key && isSensitiveKey(key)) return '[REDACTED]';
  if (typeof value === 'function') return undefined;
  return value;
}

async function writeAuditLog(executor, { actorUserId, action, entityType, entityId, details }) {
  let detailsJson = '{}';
  if (details !== null && details !== undefined) {
    try {
      detailsJson = JSON.stringify(details, safeJsonReplacer);
    } catch (_) {
      detailsJson = JSON.stringify({ error: 'details_serialization_failed' });
    }
  }

  await executor.query(
    `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details_json)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      crypto.randomUUID(),
      actorUserId || null,
      action,
      entityType,
      entityId || null,
      detailsJson,
    ]
  );
}

module.exports = { writeAuditLog };
