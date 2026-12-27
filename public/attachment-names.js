// Cutting a name can split a character in two. Safari before 16.4 has no toWellFormed().
const wellFormed = text => text.toWellFormed?.() ?? text.replace(/[\uD800-\uDBFF]$/, '');

// Reserve names for one issue, including earlier files in the same upload.
// Keep the extension and the counter inside the storage limit.
export function attachmentNames(existing = []) {
  const key = name => name.normalize().toLowerCase();
  const used = new Set(existing.map(file => key(file.name)));
  return original => {
    const name = original.trim() || 'attachment';
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 && name.length - dot <= 32 ? name.slice(dot) : '';
    const stem = name.slice(0, name.length - extension.length);
    for (let n = 1; ; n++) {
      const suffix = (n === 1 ? '' : ' (' + n + ')') + extension;
      const candidate = wellFormed(stem.slice(0, 180 - suffix.length)) + suffix;
      const normalized = key(candidate);
      if (used.has(normalized)) continue;
      used.add(normalized);
      return candidate;
    }
  };
}
