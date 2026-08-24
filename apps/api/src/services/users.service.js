'use strict';

const crypto = require('node:crypto');
const { hashPassword } = require('../auth/password');
const { normalizeUsername, validateFullName, validatePassword } = require('../validation/auth.validation');
const { writeAuditLog } = require('./auth.service');

const VALID_ROLES = ['admin', 'field_expert', 'viewer', 'company_user'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapUser(r) {
  return {
    id: r.id,
    username: r.username,
    fullName: r.full_name,
    role: r.role,
    companyId: r.company_id || null,
    isActive: r.is_active,
    mustChangePassword: r.must_change_password,
    failedLoginCount: r.failed_login_count,
    lockedUntil: r.locked_until,
    lastLoginAt: r.last_login_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function listUsers(pool) {
  const res = await pool.query(
    `SELECT id, username, full_name, role, company_id, is_active, must_change_password,
            failed_login_count, locked_until, last_login_at, created_at, updated_at
     FROM users
     ORDER BY created_at ASC`
  );
  return res.rows.map(mapUser);
}

async function getUserById(userId, pool) {
  if (!UUID_RE.test(userId)) return null;
  const res = await pool.query(
    `SELECT id, username, full_name, role, company_id, is_active, must_change_password,
            failed_login_count, locked_until, last_login_at, created_at, updated_at
     FROM users WHERE id = $1`,
    [userId]
  );
  if (res.rows.length === 0) return null;
  return mapUser(res.rows[0]);
}

async function createUser(input, actorId, pool) {
  const { username, fullName, password, passwordConfirmation, role, companyId } = input || {};

  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) {
    return {
      ok: false,
      status: 400,
      error: 'Kullanıcı adı 3-50 karakter olmalı; yalnızca küçük harf, rakam, nokta, tire ve alt çizgi içerebilir.',
    };
  }

  const normalizedFullName = validateFullName(fullName);
  if (!normalizedFullName) {
    return { ok: false, status: 400, error: 'Ad soyad 3-100 karakter arasında olmalıdır.' };
  }

  if (!VALID_ROLES.includes(role)) {
    return { ok: false, status: 400, error: 'Geçersiz rol seçildi.' };
  }

  // Firma kullanıcısı bir firmaya BAĞLI olmalı; diğer roller firmaya bağlanamaz.
  let boundCompanyId = null;
  if (role === 'company_user') {
    if (!UUID_RE.test(companyId || '')) {
      return { ok: false, status: 400, error: 'Firma kullanıcısı için geçerli bir firma seçilmelidir.' };
    }
    const co = await pool.query('SELECT id, is_archived FROM companies WHERE id = $1', [companyId]);
    if (co.rows.length === 0) {
      return { ok: false, status: 400, error: 'Seçilen firma bulunamadı.' };
    }
    if (co.rows[0].is_archived) {
      return { ok: false, status: 400, error: 'Arşivlenmiş firmaya kullanıcı bağlanamaz.' };
    }
    boundCompanyId = companyId;
  } else if (companyId) {
    return { ok: false, status: 400, error: 'Yalnız firma kullanıcısı bir firmaya bağlanabilir.' };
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

  const { hash, salt } = await hashPassword(password);
  const id = crypto.randomUUID();

  try {
    await pool.query(
      `INSERT INTO users
         (id, username, full_name, password_hash, password_salt, password_algorithm,
          role, company_id, is_active, must_change_password)
       VALUES ($1, $2, $3, $4, $5, 'scrypt', $6, $7, true, true)`,
      [id, normalizedUsername, normalizedFullName, hash, salt, role, boundCompanyId]
    );
  } catch (err) {
    if (err.code === '23505') {
      return { ok: false, status: 409, error: 'Bu kullanıcı adı zaten kullanılıyor.' };
    }
    throw err;
  }

  await writeAuditLog(
    {
      userId: actorId,
      usernameAttempt: normalizedUsername,
      eventType: 'USER_CREATED',
      success: true,
      details: 'role=' + role,
    },
    pool
  );

  return { ok: true };
}

async function updateUserRole(userId, newRole, actorId, pool) {
  if (!UUID_RE.test(userId)) {
    return { ok: false, status: 400, error: 'Geçersiz kullanıcı kimliği formatı.' };
  }

  if (!VALID_ROLES.includes(newRole)) {
    return { ok: false, status: 400, error: 'Geçersiz rol seçildi.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE users IN EXCLUSIVE MODE');

    const res = await client.query(
      'SELECT id, role, is_active FROM users WHERE id = $1',
      [userId]
    );

    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Kullanıcı bulunamadı.' };
    }

    const target = res.rows[0];

    if (target.role === newRole) {
      await client.query('ROLLBACK');
      return { ok: true };
    }

    // Firma kullanıcısı rolü firma bağıyla bütünleşiktir (users.company_id tutarlılık
    // kısıtı). Rol değiştirme akışıyla company_user'a geçiş / çıkış desteklenmez;
    // firma kullanıcısı ayrı oluşturulur/silinir.
    if (target.role === 'company_user' || newRole === 'company_user') {
      await client.query('ROLLBACK');
      return { ok: false, status: 400, error: 'Firma kullanıcısı rolü bu akışla değiştirilemez.' };
    }

    if (target.role === 'admin' && newRole !== 'admin') {
      const countRes = await client.query(
        "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = true"
      );
      if (parseInt(countRes.rows[0].c, 10) <= 1) {
        await client.query('ROLLBACK');
        return { ok: false, status: 403, error: 'Son aktif yönetici hesabının rolü düşürülemez.' };
      }
    }

    await client.query(
      'UPDATE users SET role = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [newRole, userId]
    );

    await client.query(
      `INSERT INTO auth_audit_logs (id, user_id, event_type, success, details)
       VALUES ($1, $2, 'USER_ROLE_CHANGED', true, $3)`,
      [crypto.randomUUID(), actorId, 'target=' + userId + ' newRole=' + newRole]
    );

    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function setUserActive(userId, isActive, actorId, pool) {
  if (!UUID_RE.test(userId)) {
    return { ok: false, status: 400, error: 'Geçersiz kullanıcı kimliği formatı.' };
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE users IN EXCLUSIVE MODE');

    const res = await client.query(
      'SELECT id, role, is_active FROM users WHERE id = $1',
      [userId]
    );

    if (res.rows.length === 0) {
      await client.query('ROLLBACK');
      return { ok: false, status: 404, error: 'Kullanıcı bulunamadı.' };
    }

    const target = res.rows[0];

    if (!isActive) {
      if (target.role === 'admin' && target.is_active) {
        const countRes = await client.query(
          "SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND is_active = true"
        );
        if (parseInt(countRes.rows[0].c, 10) <= 1) {
          await client.query('ROLLBACK');
          return { ok: false, status: 403, error: 'Son aktif yönetici hesabı pasifleştirilemez.' };
        }
      }

      if (actorId === userId) {
        await client.query('ROLLBACK');
        return { ok: false, status: 403, error: 'Kendi hesabınızı pasifleştiremezsiniz.' };
      }
    }

    await client.query(
      'UPDATE users SET is_active = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2',
      [isActive, userId]
    );

    const eventType = isActive ? 'USER_REACTIVATED' : 'USER_DEACTIVATED';
    await client.query(
      `INSERT INTO auth_audit_logs (id, user_id, event_type, success, details)
       VALUES ($1, $2, $3, true, $4)`,
      [crypto.randomUUID(), actorId, eventType, 'target=' + userId]
    );

    await client.query('COMMIT');
    return { ok: true };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function adminResetPassword(targetUserId, input, actorId, pool) {
  if (!UUID_RE.test(targetUserId)) {
    return { ok: false, status: 400, error: 'Geçersiz kullanıcı kimliği formatı.' };
  }

  if (actorId === targetUserId) {
    await writeAuditLog(
      {
        userId: actorId,
        eventType: 'PASSWORD_RESET_DENIED',
        success: false,
        details: 'self_reset_attempt',
      },
      pool
    );
    return {
      ok: false,
      status: 403,
      error: 'Kendi parolanızı bu yöntemle sıfırlayamazsınız. "Parolamı Değiştir" seçeneğini kullanın.',
    };
  }

  const { temporaryPassword, temporaryPasswordConfirmation } = input || {};

  if (typeof temporaryPassword !== 'string' || typeof temporaryPasswordConfirmation !== 'string') {
    return { ok: false, status: 400, error: 'Parola alanları eksik.' };
  }

  if (temporaryPassword !== temporaryPasswordConfirmation) {
    return { ok: false, status: 400, error: 'Geçici parola ve tekrarı eşleşmiyor.' };
  }

  const targetRes = await pool.query(
    'SELECT id, username FROM users WHERE id = $1',
    [targetUserId]
  );

  if (targetRes.rows.length === 0) {
    return { ok: false, status: 404, error: 'Kullanıcı bulunamadı.' };
  }

  const target = targetRes.rows[0];

  const pwError = validatePassword(temporaryPassword, target.username);
  if (pwError) {
    return { ok: false, status: 400, error: pwError };
  }

  const { hash, salt } = await hashPassword(temporaryPassword);

  await pool.query(
    `UPDATE users SET
       password_hash = $1,
       password_salt = $2,
       password_algorithm = 'scrypt',
       must_change_password = true,
       password_reset_at = CURRENT_TIMESTAMP,
       password_reset_by = $3,
       failed_login_count = 0,
       locked_until = NULL,
       updated_at = CURRENT_TIMESTAMP
     WHERE id = $4`,
    [hash, salt, actorId, targetUserId]
  );

  await writeAuditLog(
    {
      userId: actorId,
      eventType: 'PASSWORD_RESET_BY_ADMIN',
      success: true,
      details: 'target=' + targetUserId,
    },
    pool
  );

  return { ok: true };
}

module.exports = {
  listUsers,
  getUserById,
  createUser,
  updateUserRole,
  setUserActive,
  adminResetPassword,
};
