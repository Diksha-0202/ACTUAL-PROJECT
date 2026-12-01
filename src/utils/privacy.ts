const ABSENT_TEXT = 'Not specified in the uploaded order';

/**
 * Masks personal names or sensitive identifiers for shared-screen privacy mode
 * without modifying underlying stored records.
 */
export function maskPersonalIdentifier(
  value: string | null | undefined,
  maskEnabled: boolean
): string {
  if (!value) return ABSENT_TEXT;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === ABSENT_TEXT.toLowerCase()) {
    return trimmed || ABSENT_TEXT;
  }
  if (!maskEnabled) return trimmed;

  return trimmed
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 2) return `${word[0] ?? '*'}*`;
      return `${word[0]}${'*'.repeat(Math.min(6, word.length - 1))}`;
    })
    .join(' ');
}

/**
 * Masks a case reference if it embeds a party name (e.g. "State vs. Name")
 * while keeping procedural prefix readable.
 */
export function maskCaseReference(
  value: string | null | undefined,
  maskEnabled: boolean
): string {
  if (!value) return '';
  if (!maskEnabled) return value;

  const vsMatch = value.match(/^(.*?\bvs\.?\s+)(.+)$/i);
  if (vsMatch) {
    return `${vsMatch[1]}${maskPersonalIdentifier(vsMatch[2], true)}`;
  }
  return value;
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
