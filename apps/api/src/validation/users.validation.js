'use strict';

const { normalizeUsername, validateFullName, validatePassword } = require('./auth.validation');

const VALID_ROLES = ['admin', 'field_expert', 'viewer', 'company_user'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function validateRole(role) {
  if (typeof role !== 'string' || !VALID_ROLES.includes(role)) {
    return 'Geçersiz rol seçildi. Geçerli değerler: admin, field_expert, viewer, company_user.';
  }
  return null;
}

function validateActiveStatus(value) {
  if (typeof value !== 'boolean') {
    return 'isActive alanı boolean olmalıdır.';
  }
  return null;
}

function validateUserId(id) {
  if (typeof id !== 'string' || !UUID_RE.test(id)) {
    return 'Geçersiz kullanıcı kimliği formatı.';
  }
  return null;
}

function validateCreateUser(input) {
  if (!input || typeof input !== 'object') {
    return [{ field: 'body', error: 'Geçersiz istek gövdesi.' }];
  }

  const { username, fullName, password, passwordConfirmation, role } = input;
  const errors = [];

  const normalizedUsername = normalizeUsername(username);
  if (!normalizedUsername) {
    errors.push('Kullanıcı adı 3-50 karakter olmalı; yalnızca küçük harf, rakam, nokta, tire ve alt çizgi içerebilir.');
  }

  const normalizedFullName = validateFullName(fullName);
  if (!normalizedFullName) {
    errors.push('Ad soyad 3-100 karakter arasında olmalıdır.');
  }

  const roleError = validateRole(role);
  if (roleError) {
    errors.push(roleError);
  }

  if (typeof password !== 'string' || typeof passwordConfirmation !== 'string') {
    errors.push('Parola alanları eksik.');
    return errors;
  }

  if (password !== passwordConfirmation) {
    errors.push('Parola ve parola tekrarı eşleşmiyor.');
  } else {
    const pwError = validatePassword(password, normalizedUsername);
    if (pwError) {
      errors.push(pwError);
    }
  }

  return errors;
}

function validateAdminResetPassword(input) {
  if (!input || typeof input !== 'object') {
    return ['Geçersiz istek gövdesi.'];
  }

  const { temporaryPassword, temporaryPasswordConfirmation } = input;
  const errors = [];

  if (typeof temporaryPassword !== 'string' || typeof temporaryPasswordConfirmation !== 'string') {
    errors.push('Parola alanları eksik.');
    return errors;
  }

  if (temporaryPassword !== temporaryPasswordConfirmation) {
    errors.push('Geçici parola ve tekrarı eşleşmiyor.');
  } else {
    const pwError = validatePassword(temporaryPassword, null);
    if (pwError) {
      errors.push(pwError);
    }
  }

  return errors;
}

module.exports = {
  validateRole,
  validateActiveStatus,
  validateUserId,
  validateCreateUser,
  validateAdminResetPassword,
  VALID_ROLES,
  UUID_RE,
};
