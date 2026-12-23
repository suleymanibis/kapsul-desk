import type { AppLanguage } from '@shared/types';

export function getLocaleTag(lang: AppLanguage): string {
  switch (lang) {
    case 'tr':
      return 'tr-TR';
    case 'de':
      return 'de-DE';
    case 'es':
      return 'es-ES';
    case 'fr':
      return 'fr-FR';
    case 'pt':
      return 'pt-BR';
    default:
      return 'en-US';
  }
}
