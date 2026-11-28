export function displayKeyword(value) {
  const text = String(value ?? '');
  if (!text) return '';
  return text.charAt(0).toLocaleUpperCase() + text.slice(1);
}
