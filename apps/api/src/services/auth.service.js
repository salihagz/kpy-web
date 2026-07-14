'use strict';

const crypto = require('node:crypto');
const { hashPassword, verifyPassword } = require('../auth/password');
const { normalizeUsername, validateFullName, validatePassword } = require('../validation/auth.validation');

const LOCK_THRESHOLD = 5;
const LOCK_MINUTES = 5;

async function writeAuditLog({ userId, usernameAttempt, eventType, success, details }, pool) {
  try {
    await pool.query(
      `INSERT INTO auth_audit_logs (id, user_id, username_attempt, event_type, success, details)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        crypto.randomUUID(),
        userId || null,
        usernameAttempt || null,
        eventType,
        success,
        details || null,
      ]
    );
  } catch {
    // Audit log hataları ana akışı durdurmamalı.
  }
}

async function getBootstrapStatus(pool) {
  const res = await pool.query('SELECT COUNT(*) AS c FROM users');
  return { requiresFirstAdmin: parseInt(res.rows[0].c, 10) === 0 };
}

async function createFirstAdmin({ username, fullName, password, passwordConfirmation }, pool) {
  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) {
    return {
      ok: false,
      status: 400,
      error:
        'Kullanıcı adı 3-50 karakter olmalı; yalnızca küçük harf, rakam, nokta, tire ve alt çizgi içerebilir.',
    };
  }

  const normalizedFullName = validateFullName(fullName);
  if (!normalizedFullName) {
    return { ok: false, status: 400, error: 'Ad soyad 3-100 karakter arasında olmalıdır.' };
  }

  if (typeof password !== 'string' || typeof passwordConfirmation !== 'string') {
    return { ok: false, status: 400, error: 'Parola alanları eksik.' };
  }

  if (password !== passwordConfirmation) {
    return { ok: false, status: 400, error: 'Parola ve parola tekrarı eşleşmiyor.' };
  }

  const pwError = validatePassword(password, normalizedUsername);
  if (pwError) {
    return { ok: false, status: 400, error: pwError };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE users IN EXCLUSIVE MODE');

    const check = await client.query('SELECT COUNT(*) AS c FROM users');
    if (parseInt(check.rows[0].c, 10) > 0) {
      await client.query('ROLLBACK');
      return {
        ok: false,
        status: 409,
        error: 'Sistem zaten yapılandırılmış. Yönetici hesabı oluşturulamaz.',
      };
    }

    const { hash, salt } = await hashPassword(password);
    const id = crypto.randomUUID();

    await client.query(
      `INSERT INTO users
         (id, username, full_name, password_hash, password_salt, password_algorithm,
          role, is_active, must_change_password, password_changed_at)
       VALUES ($1, $2, $3, $4, $5, 'scrypt', 'admin', true, false, CURRENT_TIMESTAMP)`,
      [id, normalizedUsername, normalizedFullName, hash, salt]
    );

    await client.query(
      `INSERT INTO auth_audit_logs (id, user_id, username_attempt, event_type, success)
       VALUES ($1, $2, $3, 'first_admin_created', true)`,
      [crypto.randomUUID(), id, normalizedUsername]
    );

    await client.query('COMMIT');

    return {
      ok: true,
      user: { id, username: normalizedUsername, fullName: normalizedFullName, role: 'admin' },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function login({ username, password }, pool) {
  const GENERIC_ERROR = 'Kullanıcı adı veya parola hatalı.';

  if (typeof username !== 'string' || typeof password !== 'string') {
    return { ok: false, status: 401, error: GENERIC_ERROR };
  }

  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) {
    await writeAuditLog(
      {
        usernameAttempt: String(username).slice(0, 100),
        eventType: 'login_failed',
        success: false,
        details: 'invalid_username_format',
      },
      pool
    );
    return { ok: false, status: 401, error: GENERIC_ERROR };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query(
      `SELECT id, username, full_name, role, is_active,
              password_hash, password_salt, password_algorithm,
              failed_login_count, locked_until, must_change_password
       FROM users WHERE LOWER(username) = $1 FOR UPDATE`,
      [normalizedUsername]
    );

    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      await writeAuditLog(
        { usernameAttempt: normalizedUsername, eventType: 'login_failed', success: false, details: 'user_not_found' },
        pool
      );
      return { ok: false, status: 401, error: GENERIC_ERROR };
    }

    const user = res.rows[0];

    if (!user.is_active) {
      await client.query('ROLLBACK');
      await writeAuditLog(
        { userId: user.id, usernameAttempt: normalizedUsername, eventType: 'login_failed', success: false, details: 'account_inactive' },
        pool
      );
      return { ok: false, status: 403, error: 'Hesabınız pasif durumda. Yönetici ile iletişime geçin.' };
    }

    if (user.locked_until) {
      const lockedUntil = new Date(user.locked_until);
      if (lockedUntil > new Date()) {
        await client.query('ROLLBACK');
        const remainingMs = lockedUntil - new Date();
        const remaining = Math.max(1, Math.ceil(remainingMs / 1000 / 60));
        await writeAuditLog(
          { userId: user.id, usernameAttempt: normalizedUsername, eventType: 'login_failed', success: false, details: 'account_locked' },
          pool
        );
        return {
          ok: false,
          status: 423,
          error: `Hesabınız geçici olarak kilitlendi. ${remaining} dakika sonra tekrar deneyin.`,
        };
      }
    }

    const passwordOk = await verifyPassword(
      password,
      user.password_hash,
      user.password_salt,
      user.password_algorithm
    );

    if (!passwordOk) {
      const newCount = user.failed_login_count + 1;
      const willLock = newCount >= LOCK_THRESHOLD;
      const lockUntil = willLock ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000) : null;

      await client.query(
        'UPDATE users SET failed_login_count = $1, locked_until = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3',
        [newCount, lockUntil, user.id]
      );

      const auditDetails = willLock ? 'account_locked_now' : 'wrong_password';
      await client.query(
        `INSERT INTO auth_audit_logs (id, user_id, username_attempt, event_type, success, details)
         VALUES ($1, $2, $3, 'login_failed', false, $4)`,
        [crypto.randomUUID(), user.id, normalizedUsername, auditDetails]
      );

      await client.query('COMMIT');

      if (willLock) {
        return {
          ok: false,
          status: 423,
          error: `Çok fazla başarısız deneme. Hesabınız ${LOCK_MINUTES} dakika kilitlendi.`,
        };
      }
      return { ok: false, status: 401, error: GENERIC_ERROR };
    }

    await client.query(
      'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [user.id]
    );

    await client.query(
      `INSERT INTO auth_audit_logs (id, user_id, username_attempt, event_type, success)
       VALUES ($1, $2, $3, 'login_success', true)`,
      [crypto.randomUUID(), user.id, normalizedUsername]
    );

    if (user.must_change_password) {
      await client.query(
        `INSERT INTO auth_audit_logs (id, user_id, username_attempt, event_type, success)
         VALUES ($1, $2, $3, 'PASSWORD_CHANGE_REQUIRED', true)`,
        [crypto.randomUUID(), user.id, normalizedUsername]
      );
    }

    await client.query('COMMIT');

    return {
      ok: true,
      requiresPasswordChange: user.must_change_password,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
      },
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function logout(userId, pool) {
  if (userId) {
    await writeAuditLog({ userId, eventType: 'logout', success: true }, pool);
  }
}

async function getCurrentUser(userId, pool) {
  const res = await pool.query(
    `SELECT id, username, full_name, role, is_active, must_change_password, last_login_at
     FROM users WHERE id = $1`,
    [userId]
  );
  if (res.rows.length === 0) return null;
  const u = res.rows[0];
  return {
    id: u.id,
    username: u.username,
    fullName: u.full_name,
    role: u.role,
    isActive: u.is_active,
    mustChangePassword: u.must_change_password,
    lastLoginAt: u.last_login_at,
  };
}

async function changePassword(userId, { currentPassword, newPassword, newPasswordConfirmation }, pool) {
  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    typeof newPasswordConfirmation !== 'string'
  ) {
    return { ok: false, status: 400, error: 'Tüm parola alanlarını doldurun.' };
  }

  if (newPassword !== newPasswordConfirmation) {
    return { ok: false, status: 400, error: 'Yeni parola ve tekrarı eşleşmiyor.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const res = await client.query(
      'SELECT id, username, password_hash, password_salt, password_algorithm, must_change_password FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );

    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Kullanıcı bulunamadı.' };
    }

    const user = res.rows[0];

    const currentOk = await verifyPassword(
      currentPassword,
      user.password_hash,
      user.password_salt,
      user.password_algorithm
    );

    if (!currentOk) {
      await client.query('ROLLBACK');
      await writeAuditLog(
        { userId, eventType: 'PASSWORD_CHANGE_FAILED', success: false, details: 'wrong_current_password' },
        pool
      );
      return { ok: false, status: 400, error: 'Mevcut parola hatalı.' };
    }

    const sameAsOld = await verifyPassword(
      newPassword,
      user.password_hash,
      user.password_salt,
      user.password_algorithm
    );

    if (sameAsOld) {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: 'Yeni parola mevcut parolanızla aynı olamaz.' };
    }

    const pwError = validatePassword(newPassword, user.username);
    if (pwError) {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: pwError };
    }

    const { hash, salt } = await hashPassword(newPassword);
    const wasRequired = user.must_change_password;

    await client.query(
      `UPDATE users SET
         password_hash = $1,
         password_salt = $2,
         password_algorithm = 'scrypt',
         must_change_password = false,
         password_changed_at = CURRENT_TIMESTAMP,
         password_reset_at = NULL,
         password_reset_by = NULL,
         failed_login_count = 0,
         locked_until = NULL,
         updated_at = CURRENT_TIMESTAMP
       WHERE id = $3`,
      [hash, salt, userId]
    );

    await client.query(
      `INSERT INTO auth_audit_logs (id, user_id, event_type, success)
       VALUES ($1, $2, 'PASSWORD_CHANGED', true)`,
      [crypto.randomUUID(), userId]
    );

    if (wasRequired) {
      await client.query(
        `INSERT INTO auth_audit_logs (id, user_id, event_type, success)
         VALUES ($1, $2, 'PASSWORD_CHANGE_COMPLETED', true)`,
        [crypto.randomUUID(), userId]
      );
    }

    await client.query('COMMIT');

    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  getBootstrapStatus,
  createFirstAdmin,
  login,
  logout,
  getCurrentUser,
  changePassword,
  writeAuditLog,
};
