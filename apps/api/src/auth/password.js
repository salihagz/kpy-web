'use strict';

const crypto = require('node:crypto');

const SCRYPT_KEYLEN = 64;

function scryptAsync(password, salt, keylen) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keylen, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(derivedKey);
    });
  });
}

async function hashPassword(password) {
  const saltHex = crypto.randomBytes(16).toString('hex');
  const saltBuf = Buffer.from(saltHex, 'hex');
  const derived = await scryptAsync(password, saltBuf, SCRYPT_KEYLEN);
  return { hash: derived.toString('hex'), salt: saltHex };
}

async function verifyPassword(password, storedHash, storedSalt, algorithm = 'scrypt') {
  if (algorithm !== 'scrypt') {
    throw new Error(`Desteklenmeyen parola algoritması: ${algorithm}`);
  }
  const hashBuf = Buffer.from(storedHash, 'hex');
  const saltBuf = Buffer.from(storedSalt, 'hex');
  const derived = await scryptAsync(password, saltBuf, SCRYPT_KEYLEN);
  try {
    return crypto.timingSafeEqual(hashBuf, derived);
  } catch {
    return false;
  }
}

module.exports = { hashPassword, verifyPassword };
