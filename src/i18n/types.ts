import type {
  AppCategoryId,
  DesktopPatternId,
  JunkCategoryId,
  SemanticDesktopGroup,
  SubfolderCategoryGroup,
} from '@shared/types';
import type { TranslationKeys } from './index';

export interface LocaleBundle {
  categories: Record<AppCategoryId, { label: string; shortLabel: string; description: string }>;
  desktopPatterns: Record<DesktopPatternId, { name: string; tagline: string; description: string }>;
  junkCategories: Record<
    JunkCategoryId,
    { title: string; description: string; badge: string; badgeTone: 'info' | 'review' | 'neutral' }
  >;
  subfolderGroups: Record<SubfolderCategoryGroup, string>;
  semanticGroups: Record<SemanticDesktopGroup, string>;
  strings: Record<TranslationKeys, string>;
}
