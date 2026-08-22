'use strict';

/**
 * open-ended.validation.js — Açık uçlu yanıt kaydetme gövdesinin yapısal doğrulaması.
 * Uzunluk/şablon/varlık kontrolleri DB gerektirir → serviste yapılır.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Kontrol karakteri / null byte (\t \n \r hariç).
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/;

function invalid(msg) { return { ok: false, code: 'OPEN_ENDED_ANSWER_INVALID', error: msg }; }

// { ok, answers } | { ok:false, code, error }
function parseSaveAnswers(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return invalid('Geçersiz istek gövdesi.');
  // Bilinmeyen üst düzey alanlar reddedilir (yalnız answers beklenir).
  var keys = Object.keys(body);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i] !== 'answers') return invalid('Yalnızca answers alanı gönderilebilir.');
  }
  if (!Array.isArray(body.answers)) return invalid('answers bir dizi olmalıdır.');
  if (body.answers.length > 200) return invalid('Çok fazla yanıt gönderildi.');

  var out = [];
  var seen = {};
  for (var j = 0; j < body.answers.length; j++) {
    var a = body.answers[j];
    if (!a || typeof a !== 'object' || Array.isArray(a)) return invalid('Yanıt öğesi nesne olmalıdır.');
    if (typeof a.questionId !== 'string' || !UUID_RE.test(a.questionId)) return invalid('Geçersiz soru kimliği.');
    if (seen[a.questionId]) return invalid('Aynı soru birden fazla kez gönderildi.');
    seen[a.questionId] = true;
    if (a.answerText !== null && a.answerText !== undefined && typeof a.answerText !== 'string') {
      return invalid('Yanıt metni düz metin olmalıdır.');
    }
    var text = typeof a.answerText === 'string' ? a.answerText : '';
    if (CONTROL_RE.test(text)) return invalid('Yanıt metninde geçersiz karakter var.');
    out.push({ questionId: a.questionId, answerText: text });
  }
  return { ok: true, answers: out };
}

module.exports = { parseSaveAnswers, UUID_RE };
