import type {
  AppCategoryId,
  DesktopPatternId,
  JunkCategoryId,
  SemanticDesktopGroup,
  SubfolderCategoryGroup,
  ZonePatternId,
} from '@shared/types';
import type { TranslationKeys } from './index';

export interface ZonePatternTranslation {
  name: string;
  tagline: string;
  description: string;
  zones: Record<string, { title: string; subtitle: string }>;
}

export interface LocaleBundle {
  categories: Record<AppCategoryId, { label: string; shortLabel: string; description: string }>;
  desktopPatterns: Record<DesktopPatternId, { name: string; tagline: string; description: string }>;
  zonePatterns: Record<ZonePatternId, ZonePatternTranslation>;
  junkCategories: Record<
    JunkCategoryId,
    { title: string; description: string; badge: string; badgeTone: 'info' | 'review' | 'neutral' }
  >;
  subfolderGroups: Record<SubfolderCategoryGroup, string>;
  semanticGroups: Record<SemanticDesktopGroup, string>;
  strings: Record<TranslationKeys, string>;
}
