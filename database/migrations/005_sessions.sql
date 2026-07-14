-- 005_sessions.sql — Production session store tablosu (connect-pg-simple uyumlu)
-- express-session + connect-pg-simple için kalıcı PostgreSQL session deposu.
-- Kolonlar connect-pg-simple'ın beklediği şema ile birebir uyumludur: sid, sess, expire.
-- Tablo transaction içinde tek seferde uygulanır (migration-runner BEGIN/COMMIT sarar).
--
-- Session cleanup davranışı:
--   connect-pg-simple varsayılan olarak süresi dolmuş satırları periyodik olarak
--   (pruneSessionInterval, ~15 dk) `DELETE ... WHERE expire < NOW()` ile temizler.
--   `expire` üzerindeki index bu temizliğin ve süre kontrolü sorgularının hızlı olmasını sağlar.
--   Ek olarak istenirse harici bir cron da aynı DELETE'i çalıştırabilir.

CREATE TABLE IF NOT EXISTS user_sessions (
  sid    VARCHAR       NOT NULL,
  sess   JSON          NOT NULL,
  expire TIMESTAMP(6)  NOT NULL,
  CONSTRAINT user_sessions_pkey PRIMARY KEY (sid)
);

-- Süresi dolmuş session'ların hızlı taranması / temizlenmesi için index.
CREATE INDEX IF NOT EXISTS "IDX_user_sessions_expire" ON user_sessions (expire);
