'use strict';

function createRequireAuth(pool) {
  return async function requireAuth(req, res, next) {
    if (!req.session || !req.session.userId) {
      return res.status(401).json({ ok: false, error: 'Oturum açmanız gerekiyor.' });
    }

    try {
      const { rows } = await pool.query(
        `SELECT id, username, full_name, role, company_id, is_active, must_change_password, locked_until, last_login_at
         FROM users WHERE id = $1`,
        [req.session.userId]
      );

      if (rows.length === 0 || !rows[0].is_active) {
        req.session.destroy(() => {});
        return res.status(401).json({ ok: false, error: 'Oturum geçersiz.' });
      }

      const user = rows[0];

      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        return res.status(423).json({ ok: false, error: 'Hesabınız geçici olarak kilitlendi.' });
      }

      req.user = {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
        companyId: user.company_id || null,
        isActive: user.is_active,
        mustChangePassword: user.must_change_password,
        lastLoginAt: user.last_login_at,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = { createRequireAuth };
