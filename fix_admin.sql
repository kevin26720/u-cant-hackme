UPDATE users 
SET password_hash = '$2b$10$X7fThOSPcpUIOJMDoqKOCer9J5nghxsovSfBhaYqHtF8dowd6CfgO'
WHERE email = 'admin@ctf.local';

SELECT id, email, role, auth_provider, length(password_hash) as hash_len FROM users WHERE email = 'admin@ctf.local';
