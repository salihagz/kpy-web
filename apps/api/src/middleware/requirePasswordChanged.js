'use strict';

function requirePasswordChanged(req, res, next) {
  if (req.user && req.user.mustChangePassword) {
    return res.status(403).json({
      ok: false,
      error: 'Devam edebilmek için parolanızı değiştirmeniz gerekmektedir.',
      code: 'PASSWORD_CHANGE_REQUIRED',
    });
  }
  next();
}

module.exports = requirePasswordChanged;
