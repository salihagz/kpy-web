'use strict';

const USERNAME_RE = /^[a-z0-9._-]+$/;

function normalizeUsername(raw) {
  if (typeof raw !== 'string') return null;
  const u = raw.trim().toLowerCase();
  if (u.length < 3 || u.length > 50) return null;
  if (!USERNAME_RE.test(u)) return null;
  return u;
}

function validateFullName(raw) {
  if (typeof raw !== 'string') return null;
  const n = raw.trim();
  if (n.length < 3 || n.length > 100) return null;
  return n;
}

function validatePassword(password, username) {
  if (typeof password !== 'string' || password.trim().length === 0) {
    return 'Parola boş olamaz.';
  }
  if (password.length < 10) {
    return 'Parola en az 10 karakter olmalıdır.';
  }
  if (!/[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(password)) {
    return 'Parola en az bir harf içermelidir.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Parola en az bir rakam içermelidir.';
  }
  if (username && password.toLowerCase() === String(username).toLowerCase()) {
    return 'Parola kullanıcı adıyla aynı olamaz.';
  }
  return null;
}

module.exports = { normalizeUsername, validateFullName, validatePassword };
