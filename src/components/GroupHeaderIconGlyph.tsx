import {
  Briefcase,
  Code2,
  Folder,
  Gamepad2,
  Image as ImageIcon,
  LayoutGrid,
  Music,
  Shield,
  Star,
} from 'lucide-react';
import type { DesktopGroupHeaderIcon } from '@shared/types';

interface GroupHeaderIconGlyphProps {
  icon: DesktopGroupHeaderIcon;
  color: string;
  size?: number;
  dotClassName?: string;
}

export function GroupHeaderIconGlyph({
  icon,
  color,
  size = 12,
  dotClassName = 'dg-accent-dot',
}: GroupHeaderIconGlyphProps) {
  if (icon === 'none') return null;
  if (icon === 'dot') {
    return <span className={dotClassName} style={{ background: color }} />;
  }
  const style = { flexShrink: 0 } as const;
  switch (icon) {
    case 'folder':
      return <Folder size={size} color={color} style={style} />;
    case 'apps':
      return <LayoutGrid size={size} color={color} style={style} />;
    case 'gamepad':
      return <Gamepad2 size={size} color={color} style={style} />;
    case 'code':
      return <Code2 size={size} color={color} style={style} />;
    case 'star':
      return <Star size={size} color={color} style={style} />;
    case 'briefcase':
      return <Briefcase size={size} color={color} style={style} />;
    case 'music':
      return <Music size={size} color={color} style={style} />;
    case 'image':
      return <ImageIcon size={size} color={color} style={style} />;
    case 'shield':
      return <Shield size={size} color={color} style={style} />;
    default:
      return <span className={dotClassName} style={{ background: color }} />;
  }
}
