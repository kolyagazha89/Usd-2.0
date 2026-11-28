/** Apply only when setting a NEW password. Existing credentials remain usable.
 * bcrypt accepts at most 72 UTF-8 bytes without silently truncating input. */
export function passwordPolicyError(password: string): string | null {
  if (typeof password !== 'string' || [...password].length < 15 || Buffer.byteLength(password, 'utf8') > 72) {
    return 'Новый пароль: минимум 15 символов и не более 72 байт UTF-8';
  }
  const normalized = password.toLowerCase().trim();
  if (/^([\s\S])\1+$/.test(normalized) || /^\d+$/.test(normalized) ||
      /^(?:password|qwerty|admin|пароль|1234567890)[\d!@#$%^&*._-]*$/.test(normalized) ||
      /^(?:qwertyuiop|asdfghjkl|1234567890)+$/.test(normalized)) {
    return 'Слишком простой пароль. Используйте длинную уникальную парольную фразу';
  }
  return null;
}
