'use strict';

const { hasPermission } = require('../auth/permissions');

function requirePermission(permission) {
  return function (req, res, next) {
    if (!req.user) {
      return res.status(401).json({ ok: false, error: 'Oturum açmanız gerekiyor.' });
    }
    if (!hasPermission(req.user.role, permission)) {
      return res.status(403).json({ ok: false, error: 'Bu işlem için yetkiniz yok.' });
    }
    next();
  };
}

module.exports = requirePermission;
