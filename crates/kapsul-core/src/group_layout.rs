use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

use chrono::{DateTime, Datelike, Local};
use regex::Regex;

use crate::categories::{
    CategorizeInput, FileDomainCategory, categorize_app, categorize_file_extension,
};
use crate::crypto::turkish_lowercase;
use crate::types::{
    AppCategoryId, AppLanguage, AppSource, BucketSummary, ComputedDesktopZone,
    DesktopGroupAppearanceFields, DesktopGroupBorderStyle, DesktopGroupHeaderIcon,
    DesktopGroupHeaderStyle, DesktopGroupIconSize, DesktopGroupShadowStyle, DesktopGroupSortOrder,
    DesktopGroupSurfaceTheme, DesktopGroupTemplateId, DesktopGroupTitleAlign, DesktopGroupViewMode,
    DesktopGroupWindow, DesktopItem, DesktopPatternId, DesktopZoneDef, IconSpacing,
    LiveDesktopIcon, OrganizePlan, OrganizePlanOptions, PlannedMove, SemanticDesktopGroup,
    SkippedEntry, WorkAreaRect, ZoneIconPlacement, ZoneLayoutPlan, ZonePatternId,
};

pub const LAYOUT_HEADER_HEIGHT: f64 = 36.0;
pub const LAYOUT_MIN_GAP: f64 = 6.0;
pub const LAYOUT_EDGE_MARGIN: f64 = 8.0;
pub const LAYOUT_MIN_WIDTH: f64 = 220.0;
pub const LAYOUT_MIN_HEIGHT: f64 = 150.0;
pub const LAYOUT_GRID_SIZE: f64 = 24.0;

pub const DESKTOP_GROUP_COLORS: [&str; 8] = [
    "#e4e4e7",
    "#94a3b8",
    "#6b8cae",
    "#5f9a82",
    "#c49a5c",
    "#b56b78",
    "#8b7cb8",
    "#b8845a",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ResolvedGroupAppearance {
    pub surface_theme: DesktopGroupSurfaceTheme,
    pub blur_enabled: bool,
    pub blur_strength: u32,
    pub corner_radius: u32,
    pub border_style: DesktopGroupBorderStyle,
    pub shadow_style: DesktopGroupShadowStyle,
    pub header_style: DesktopGroupHeaderStyle,
    pub title_align: DesktopGroupTitleAlign,
    pub header_icon: DesktopGroupHeaderIcon,
    pub show_item_count: bool,
    pub view_mode: DesktopGroupViewMode,
    pub icon_size: DesktopGroupIconSize,
    pub label_lines: u8,
    pub sort_order: DesktopGroupSortOrder,
}

impl Default for ResolvedGroupAppearance {
    fn default() -> Self {
        Self {
            surface_theme: DesktopGroupSurfaceTheme::Dark,
            blur_enabled: true,
            blur_strength: 20,
            corner_radius: 12,
            border_style: DesktopGroupBorderStyle::Subtle,
            shadow_style: DesktopGroupShadowStyle::Soft,
            header_style: DesktopGroupHeaderStyle::Bar,
            title_align: DesktopGroupTitleAlign::Left,
            header_icon: DesktopGroupHeaderIcon::Dot,
            show_item_count: true,
            view_mode: DesktopGroupViewMode::Grid,
            icon_size: DesktopGroupIconSize::Md,
            label_lines: 2,
            sort_order: DesktopGroupSortOrder::Manual,
        }
    }
}

pub fn resolve_group_appearance(raw: &DesktopGroupAppearanceFields) -> ResolvedGroupAppearance {
    let def = ResolvedGroupAppearance::default();
    ResolvedGroupAppearance {
        surface_theme: raw.surface_theme.unwrap_or(def.surface_theme),
        blur_enabled: raw.blur_enabled.unwrap_or(def.blur_enabled),
        blur_strength: raw
            .blur_strength
            .map(|v| v.clamp(6, 32))
            .unwrap_or(def.blur_strength),
        corner_radius: raw
            .corner_radius
            .map(|v| v.clamp(0, 24))
            .unwrap_or(def.corner_radius),
        border_style: raw.border_style.unwrap_or(def.border_style),
        shadow_style: raw.shadow_style.unwrap_or(def.shadow_style),
        header_style: raw.header_style.unwrap_or(def.header_style),
        title_align: raw.title_align.unwrap_or(def.title_align),
        header_icon: raw.header_icon.unwrap_or(def.header_icon),
        show_item_count: raw.show_item_count.unwrap_or(def.show_item_count),
        view_mode: raw.view_mode.unwrap_or(def.view_mode),
        icon_size: raw.icon_size.unwrap_or(def.icon_size),
        label_lines: raw.label_lines.filter(|&v| v <= 2).unwrap_or(def.label_lines),
        sort_order: raw.sort_order.unwrap_or(def.sort_order),
    }
}

pub fn extract_appearance_for_profile(
    raw: &DesktopGroupAppearanceFields,
) -> DesktopGroupAppearanceFields {
    let r = resolve_group_appearance(raw);
    let d = ResolvedGroupAppearance::default();
    DesktopGroupAppearanceFields {
        blur_enabled: Some(r.blur_enabled),
        surface_theme: (r.surface_theme != d.surface_theme).then_some(r.surface_theme),
        blur_strength: (r.blur_strength != d.blur_strength).then_some(r.blur_strength),
        corner_radius: (r.corner_radius != d.corner_radius).then_some(r.corner_radius),
        border_style: (r.border_style != d.border_style).then_some(r.border_style),
        shadow_style: (r.shadow_style != d.shadow_style).then_some(r.shadow_style),
        header_style: (r.header_style != d.header_style).then_some(r.header_style),
        title_align: (r.title_align != d.title_align).then_some(r.title_align),
        header_icon: (r.header_icon != d.header_icon).then_some(r.header_icon),
        show_item_count: (r.show_item_count != d.show_item_count).then_some(r.show_item_count),
        view_mode: (r.view_mode != d.view_mode).then_some(r.view_mode),
        icon_size: (r.icon_size != d.icon_size).then_some(r.icon_size),
        label_lines: (r.label_lines != d.label_lines).then_some(r.label_lines),
        sort_order: (r.sort_order != d.sort_order).then_some(r.sort_order),
    }
}

pub fn apply_appearance_patch(
    target: &mut DesktopGroupAppearanceFields,
    patch: &DesktopGroupAppearanceFields,
) {
    let clean = patch.sanitize();
    if let Some(v) = clean.surface_theme {
        target.surface_theme = Some(v);
    }
    if let Some(v) = clean.blur_enabled {
        target.blur_enabled = Some(v);
    }
    if let Some(v) = clean.blur_strength {
        target.blur_strength = Some(v);
    }
    if let Some(v) = clean.corner_radius {
        target.corner_radius = Some(v);
    }
    if let Some(v) = clean.border_style {
        target.border_style = Some(v);
    }
    if let Some(v) = clean.shadow_style {
        target.shadow_style = Some(v);
    }
    if let Some(v) = clean.header_style {
        target.header_style = Some(v);
    }
    if let Some(v) = clean.title_align {
        target.title_align = Some(v);
    }
    if let Some(v) = clean.header_icon {
        target.header_icon = Some(v);
    }
    if let Some(v) = clean.show_item_count {
        target.show_item_count = Some(v);
    }
    if let Some(v) = clean.view_mode {
        target.view_mode = Some(v);
    }
    if let Some(v) = clean.icon_size {
        target.icon_size = Some(v);
    }
    if let Some(v) = clean.label_lines {
        target.label_lines = Some(v);
    }
    if let Some(v) = clean.sort_order {
        target.sort_order = Some(v);
    }
}

// ============================================================================
// Group Layout & Elastic Reflow Engine (1:1 shared/groupLayoutEngine.ts)
// ============================================================================

#[derive(Debug, Clone, Copy)]
pub struct LayoutWorkArea {
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone)]
pub struct GroupBox {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub fn snap_coordinate_to_grid(value: f64, grid_size: f64, origin: f64) -> f64 {
    let step = grid_size.round().max(4.0);
    origin + ((value - origin) / step).round() * step
}

pub fn snap_size_to_grid(value: f64, min_size: f64, grid_size: f64) -> f64 {
    let step = grid_size.round().max(4.0);
    let snapped = (value / step).round() * step;
    snapped.max(min_size)
}

pub fn get_effective_group_height(height: f64, collapsed: bool) -> f64 {
    if collapsed {
        LAYOUT_HEADER_HEIGHT
    } else {
        height.max(LAYOUT_MIN_HEIGHT)
    }
}

pub fn boxes_overlap(a: &GroupBox, b: &GroupBox, gap: f64) -> bool {
    a.x < b.x + b.width + gap
        && a.x + a.width + gap > b.x
        && a.y < b.y + b.height + gap
        && a.y + a.height + gap > b.y
}

fn horizontal_overlap(a: &GroupBox, b: &GroupBox, gap: f64) -> bool {
    a.x < b.x + b.width + gap && a.x + a.width + gap > b.x
}

fn clamp_box_inside_bounds(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    bounds: LayoutWorkArea,
) -> (f64, f64) {
    let max_x = (bounds.width - width - LAYOUT_EDGE_MARGIN).max(LAYOUT_EDGE_MARGIN);
    let max_y = (bounds.height - height - LAYOUT_EDGE_MARGIN).max(LAYOUT_EDGE_MARGIN);
    (
        x.clamp(LAYOUT_EDGE_MARGIN, max_x).round(),
        y.clamp(LAYOUT_EDGE_MARGIN, max_y).round(),
    )
}

fn is_box_free(candidate: &GroupBox, obstacles: &[GroupBox], bounds: LayoutWorkArea, gap: f64) -> bool {
    if candidate.x < LAYOUT_EDGE_MARGIN
        || candidate.y < LAYOUT_EDGE_MARGIN
        || candidate.x + candidate.width > bounds.width - LAYOUT_EDGE_MARGIN
        || candidate.y + candidate.height > bounds.height - LAYOUT_EDGE_MARGIN
    {
        return false;
    }
    for obs in obstacles {
        if obs.id == candidate.id {
            continue;
        }
        if boxes_overlap(candidate, obs, gap) {
            return false;
        }
    }
    true
}

#[allow(clippy::too_many_arguments)]
pub fn find_nearest_free_position(
    target_id: &str,
    desired_x: f64,
    desired_y: f64,
    width: f64,
    height: f64,
    obstacles: &[GroupBox],
    bounds: LayoutWorkArea,
    gap: f64,
) -> Option<(f64, f64)> {
    let (cx, cy) = clamp_box_inside_bounds(desired_x, desired_y, width, height, bounds);
    let direct = GroupBox {
        id: target_id.to_string(),
        x: cx,
        y: cy,
        width,
        height,
    };
    if is_box_free(&direct, obstacles, bounds, gap) {
        return Some((cx, cy));
    }

    let mut candidates = Vec::new();
    for obs in obstacles {
        if obs.id == target_id || !boxes_overlap(&direct, obs, gap) {
            continue;
        }
        candidates.extend_from_slice(&[
            (cx, obs.y - height - gap),
            (cx, obs.y + obs.height + gap),
            (obs.x - width - gap, cy),
            (obs.x + obs.width + gap, cy),
            (obs.x, obs.y - height - gap),
            (obs.x, obs.y + obs.height + gap),
            (obs.x - width - gap, obs.y),
            (obs.x + obs.width + gap, obs.y),
        ]);
    }

    let mut best: Option<(f64, f64)> = None;
    let mut best_dist_sq = f64::INFINITY;

    #[allow(clippy::too_many_arguments)]
    fn evaluate_candidate(
        target_id: &str,
        cx: f64,
        cy: f64,
        width: f64,
        height: f64,
        obstacles: &[GroupBox],
        bounds: LayoutWorkArea,
        raw_x: f64,
        raw_y: f64,
        test_gap: f64,
        best: &mut Option<(f64, f64)>,
        best_dist_sq: &mut f64,
    ) {
        let (px, py) = clamp_box_inside_bounds(raw_x, raw_y, width, height, bounds);
        let candidate = GroupBox {
            id: target_id.to_string(),
            x: px,
            y: py,
            width,
            height,
        };
        if !is_box_free(&candidate, obstacles, bounds, test_gap) {
            return;
        }
        let dx = px - cx;
        let dy = py - cy;
        let dist_sq = dx * dx + dy * dy;
        if dist_sq < *best_dist_sq {
            *best_dist_sq = dist_sq;
            *best = Some((px, py));
        }
    }

    for (cand_x, cand_y) in candidates {
        evaluate_candidate(
            target_id,
            cx,
            cy,
            width,
            height,
            obstacles,
            bounds,
            cand_x,
            cand_y,
            gap,
            &mut best,
            &mut best_dist_sq,
        );
    }
    if best.is_some() {
        return best;
    }

    let step = 16i32;
    let max_rings = ((bounds.width.max(bounds.height) / f64::from(step)).ceil() as i32).min(48);
    for ring in 1..=max_rings {
        let offset = ring * step;
        let mut dx = -offset;
        while dx <= offset {
            evaluate_candidate(
                target_id,
                cx,
                cy,
                width,
                height,
                obstacles,
                bounds,
                cx + f64::from(dx),
                cy - f64::from(offset),
                gap,
                &mut best,
                &mut best_dist_sq,
            );
            evaluate_candidate(
                target_id,
                cx,
                cy,
                width,
                height,
                obstacles,
                bounds,
                cx + f64::from(dx),
                cy + f64::from(offset),
                gap,
                &mut best,
                &mut best_dist_sq,
            );
            dx += step;
        }
        let mut dy = -offset + step;
        while dy <= offset - step {
            evaluate_candidate(
                target_id,
                cx,
                cy,
                width,
                height,
                obstacles,
                bounds,
                cx - f64::from(offset),
                cy + f64::from(dy),
                gap,
                &mut best,
                &mut best_dist_sq,
            );
            evaluate_candidate(
                target_id,
                cx,
                cy,
                width,
                height,
                obstacles,
                bounds,
                cx + f64::from(offset),
                cy + f64::from(dy),
                gap,
                &mut best,
                &mut best_dist_sq,
            );
            dy += step;
        }
        if best.is_some() {
            return best;
        }
    }

    if gap > 1.0 {
        return find_nearest_free_position(
            target_id,
            desired_x,
            desired_y,
            width,
            height,
            obstacles,
            bounds,
            1.0,
        );
    }
    None
}

#[allow(clippy::too_many_arguments)]
pub fn resolve_group_drag_position(
    groups: &[DesktopGroupWindow],
    moving_id: &str,
    desired_x: f64,
    desired_y: f64,
    bounds: LayoutWorkArea,
    fallback_x: f64,
    fallback_y: f64,
    grid_snap: bool,
) -> (f64, f64) {
    let Some(moving) = groups.iter().find(|g| g.id == moving_id) else {
        return (fallback_x, fallback_y);
    };

    let grid_size = LAYOUT_GRID_SIZE;
    let target_x = if grid_snap {
        snap_coordinate_to_grid(desired_x, grid_size, LAYOUT_EDGE_MARGIN)
    } else {
        desired_x
    };
    let target_y = if grid_snap {
        snap_coordinate_to_grid(desired_y, grid_size, LAYOUT_EDGE_MARGIN)
    } else {
        desired_y
    };

    let eff_h = get_effective_group_height(moving.height, moving.collapsed);
    let obstacles: Vec<GroupBox> = groups
        .iter()
        .filter(|g| g.id != moving_id)
        .map(|g| GroupBox {
            id: g.id.clone(),
            x: g.x,
            y: g.y,
            width: g.width,
            height: get_effective_group_height(g.height, g.collapsed),
        })
        .collect();

    if grid_snap {
        let (dx, dy) = clamp_box_inside_bounds(target_x, target_y, moving.width, eff_h, bounds);
        let direct = GroupBox {
            id: moving_id.to_string(),
            x: dx,
            y: dy,
            width: moving.width,
            height: eff_h,
        };
        if is_box_free(&direct, &obstacles, bounds, LAYOUT_MIN_GAP) {
            return (dx, dy);
        }
    }

    if let Some(pos) = find_nearest_free_position(
        moving_id,
        target_x,
        target_y,
        moving.width,
        eff_h,
        &obstacles,
        bounds,
        LAYOUT_MIN_GAP,
    ) {
        return pos;
    }

    clamp_box_inside_bounds(fallback_x, fallback_y, moving.width, eff_h, bounds)
}

struct ReflowNode {
    id: String,
    anchor_x: f64,
    anchor_y: f64,
    x: f64,
    y: f64,
    width: f64,
    eff_h: f64,
}

impl ReflowNode {
    fn to_box(&self) -> GroupBox {
        GroupBox {
            id: self.id.clone(),
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.eff_h,
        }
    }
}

pub fn resolve_desktop_group_reflow(
    groups: &[DesktopGroupWindow],
    bounds: LayoutWorkArea,
    priority_group_id: Option<&str>,
) -> Vec<DesktopGroupWindow> {
    if groups.is_empty() {
        return Vec::new();
    }

    let work_w = bounds.width.round().max(400.0);
    let work_h = bounds.height.round().max(300.0);
    let safe_bounds = LayoutWorkArea {
        width: work_w,
        height: work_h,
    };
    let min_top = LAYOUT_EDGE_MARGIN;
    let max_bottom = work_h - LAYOUT_EDGE_MARGIN;

    let mut nodes: Vec<ReflowNode> = groups
        .iter()
        .map(|g| {
            let width = g
                .width
                .round()
                .clamp(LAYOUT_MIN_WIDTH, (work_w - LAYOUT_EDGE_MARGIN * 2.0).max(LAYOUT_MIN_WIDTH));
            let eff_h = get_effective_group_height(g.height, g.collapsed)
                .min((work_h - LAYOUT_EDGE_MARGIN * 2.0).max(LAYOUT_HEADER_HEIGHT));
            let raw_ax = g
                .anchor_x
                .filter(|v| v.is_finite())
                .unwrap_or(g.x)
                .round();
            let raw_ay = g
                .anchor_y
                .filter(|v| v.is_finite())
                .unwrap_or(g.y)
                .round();
            let (cx, cy) = clamp_box_inside_bounds(raw_ax, raw_ay, width, eff_h, safe_bounds);
            ReflowNode {
                id: g.id.clone(),
                anchor_x: raw_ax,
                anchor_y: raw_ay,
                x: cx,
                y: cy,
                width,
                eff_h,
            }
        })
        .collect();

    let mut has_overlap = false;
    'outer: for i in 0..nodes.len() {
        for j in (i + 1)..nodes.len() {
            if boxes_overlap(&nodes[i].to_box(), &nodes[j].to_box(), LAYOUT_MIN_GAP) {
                has_overlap = true;
                break 'outer;
            }
        }
    }

    if !has_overlap {
        let by_id: HashMap<&str, &ReflowNode> = nodes.iter().map(|n| (n.id.as_str(), n)).collect();
        return groups
            .iter()
            .map(|g| {
                let n = by_id[g.id.as_str()];
                let mut next = g.clone();
                next.x = n.x;
                next.y = n.y;
                next.anchor_x = Some(n.anchor_x);
                next.anchor_y = Some(n.anchor_y);
                next.width = n.width;
                next
            })
            .collect();
    }

    let desired_gap = |upper: &ReflowNode, lower: &ReflowNode| -> f64 {
        let collapsed_gap = lower.anchor_y - (upper.anchor_y + LAYOUT_HEADER_HEIGHT);
        if (LAYOUT_MIN_GAP..=20.0).contains(&collapsed_gap) {
            collapsed_gap
        } else {
            LAYOUT_MIN_GAP
        }
    };

    nodes.sort_by(|a, b| {
        a.anchor_y
            .total_cmp(&b.anchor_y)
            .then_with(|| match priority_group_id {
                Some(pid) if a.id == pid => std::cmp::Ordering::Less,
                Some(pid) if b.id == pid => std::cmp::Ordering::Greater,
                _ => std::cmp::Ordering::Equal,
            })
            .then_with(|| a.anchor_x.total_cmp(&b.anchor_x))
    });

    // 1. Downward cascade push
    for _ in 0..10 {
        let mut moved = false;
        for i in 0..nodes.len() {
            for j in (i + 1)..nodes.len() {
                if !horizontal_overlap(&nodes[i].to_box(), &nodes[j].to_box(), LAYOUT_MIN_GAP) {
                    continue;
                }
                let sep = desired_gap(&nodes[i], &nodes[j]);
                let min_lower_y = nodes[i].y + nodes[i].eff_h + sep;
                if nodes[j].y < min_lower_y {
                    nodes[j].y = min_lower_y;
                    moved = true;
                }
            }
        }
        if !moved {
            break;
        }
    }

    // 2. Bottom boundary recovery
    {
        let mut worst_overflow = 0.0f64;
        let mut overflow_idx: Option<usize> = None;
        for i in (0..nodes.len()).rev() {
            let ov = nodes[i].y + nodes[i].eff_h - max_bottom;
            if ov > worst_overflow {
                worst_overflow = ov;
                overflow_idx = Some(i);
            }
        }
        if let Some(ov_idx) = overflow_idx {
            nodes[ov_idx].y = max_bottom - nodes[ov_idx].eff_h;
            for j in (0..=ov_idx).rev() {
                for i in (0..j).rev() {
                    if !horizontal_overlap(&nodes[i].to_box(), &nodes[j].to_box(), LAYOUT_MIN_GAP) {
                        continue;
                    }
                    let sep = desired_gap(&nodes[i], &nodes[j]);
                    let max_upper_y = nodes[j].y - nodes[i].eff_h - sep;
                    if nodes[i].y > max_upper_y {
                        nodes[i].y = max_upper_y;
                    }
                }
            }

            let min_y_found = nodes.iter().map(|n| n.y).fold(f64::INFINITY, f64::min);
            if min_y_found < min_top {
                for n in &mut nodes {
                    if n.y < min_top {
                        n.y = min_top;
                    }
                }
                for i in 0..nodes.len() {
                    for j in (i + 1)..nodes.len() {
                        if !horizontal_overlap(
                            &nodes[i].to_box(),
                            &nodes[j].to_box(),
                            LAYOUT_MIN_GAP,
                        ) {
                            continue;
                        }
                        let min_lower_y = nodes[i].y + nodes[i].eff_h + LAYOUT_MIN_GAP;
                        if nodes[j].y < min_lower_y {
                            nodes[j].y = min_lower_y;
                        }
                    }
                }

                for i in (0..nodes.len()).rev() {
                    if nodes[i].y + nodes[i].eff_h <= max_bottom {
                        continue;
                    }
                    let obstacles: Vec<GroupBox> = nodes
                        .iter()
                        .enumerate()
                        .filter(|(idx, o)| *idx != i && o.y + o.eff_h <= max_bottom)
                        .map(|(_, o)| o.to_box())
                        .collect();
                    let slot = find_nearest_free_position(
                        &nodes[i].id,
                        nodes[i].x,
                        nodes[i].anchor_y,
                        nodes[i].width,
                        nodes[i].eff_h,
                        &obstacles,
                        safe_bounds,
                        LAYOUT_MIN_GAP,
                    );
                    if let Some((sx, sy)) = slot {
                        nodes[i].x = sx;
                        nodes[i].y = sy;
                    } else {
                        let (cx, cy) = clamp_box_inside_bounds(
                            nodes[i].x,
                            nodes[i].y,
                            nodes[i].width,
                            nodes[i].eff_h,
                            safe_bounds,
                        );
                        nodes[i].x = cx;
                        nodes[i].y = cy;
                    }
                }
            }
        }
    }

    // 3. Final safety sweep to guarantee zero overlapping pairs
    let mut order: Vec<usize> = (0..nodes.len()).collect();
    order.sort_by(|&ia, &ib| {
        let a = &nodes[ia];
        let b = &nodes[ib];
        match priority_group_id {
            Some(pid) if a.id == pid => std::cmp::Ordering::Less,
            Some(pid) if b.id == pid => std::cmp::Ordering::Greater,
            _ => a.y.total_cmp(&b.y).then_with(|| a.x.total_cmp(&b.x)),
        }
    });

    let mut placed: Vec<GroupBox> = Vec::with_capacity(nodes.len());
    for idx in order {
        let (cx, cy) = clamp_box_inside_bounds(
            nodes[idx].x,
            nodes[idx].y,
            nodes[idx].width,
            nodes[idx].eff_h,
            safe_bounds,
        );
        nodes[idx].x = cx;
        nodes[idx].y = cy;
        if !is_box_free(&nodes[idx].to_box(), &placed, safe_bounds, LAYOUT_MIN_GAP) {
            if let Some((sx, sy)) = find_nearest_free_position(
                &nodes[idx].id,
                nodes[idx].x,
                nodes[idx].y,
                nodes[idx].width,
                nodes[idx].eff_h,
                &placed,
                safe_bounds,
                LAYOUT_MIN_GAP,
            ) {
                nodes[idx].x = sx;
                nodes[idx].y = sy;
            }
        }
        placed.push(nodes[idx].to_box());
    }

    let by_id: HashMap<&str, &ReflowNode> = nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    groups
        .iter()
        .map(|g| {
            let n = by_id[g.id.as_str()];
            let mut next = g.clone();
            next.x = n.x;
            next.y = n.y;
            next.anchor_x = Some(n.anchor_x);
            next.anchor_y = Some(n.anchor_y);
            next.width = n.width;
            next
        })
        .collect()
}

pub fn resolve_group_resize(
    groups: &[DesktopGroupWindow],
    resizing_id: &str,
    desired_width: f64,
    desired_height: f64,
    bounds: LayoutWorkArea,
    grid_snap: bool,
) -> (f64, f64, Vec<DesktopGroupWindow>) {
    let Some(target) = groups.iter().find(|g| g.id == resizing_id) else {
        return (desired_width, desired_height, groups.to_vec());
    };

    let snapped_w = if grid_snap {
        snap_size_to_grid(desired_width, LAYOUT_MIN_WIDTH, LAYOUT_GRID_SIZE)
    } else {
        desired_width
    };
    let snapped_h = if grid_snap {
        snap_size_to_grid(desired_height, LAYOUT_MIN_HEIGHT, LAYOUT_GRID_SIZE)
    } else {
        desired_height
    };

    let max_w = (bounds.width - target.x - LAYOUT_EDGE_MARGIN).max(LAYOUT_MIN_WIDTH);
    let max_h = (bounds.height - target.y - LAYOUT_EDGE_MARGIN).max(LAYOUT_MIN_HEIGHT);
    let mut next_w = snapped_w.round().clamp(LAYOUT_MIN_WIDTH, max_w);
    let next_h = snapped_h.round().clamp(LAYOUT_MIN_HEIGHT, max_h);

    for other in groups {
        if other.id == resizing_id {
            continue;
        }
        let other_h = get_effective_group_height(other.height, other.collapsed);
        let vert_overlap = target.y < other.y + other_h + LAYOUT_MIN_GAP
            && target.y + next_h + LAYOUT_MIN_GAP > other.y;
        if vert_overlap && other.x >= target.x + target.width - 2.0 {
            let limit_w = other.x - LAYOUT_MIN_GAP - target.x;
            if limit_w >= LAYOUT_MIN_WIDTH {
                next_w = next_w.min(limit_w);
            }
        }
    }

    let updated: Vec<DesktopGroupWindow> = groups
        .iter()
        .map(|g| {
            if g.id == resizing_id {
                let mut next = g.clone();
                next.width = next_w;
                next.height = next_h;
                next.anchor_x = Some(g.x);
                next.anchor_y = Some(g.y);
                next
            } else {
                g.clone()
            }
        })
        .collect();

    let reflowed = resolve_desktop_group_reflow(&updated, bounds, Some(resizing_id));
    let resolved_w = reflowed
        .iter()
        .find(|g| g.id == resizing_id)
        .map(|g| g.width)
        .unwrap_or(next_w);
    (resolved_w, next_h, reflowed)
}

pub fn pick_non_overlapping_group_coords(
    existing: &[DesktopGroupWindow],
    bounds: LayoutWorkArea,
    preferred_x: Option<f64>,
    preferred_y: Option<f64>,
    preferred_w: Option<f64>,
    preferred_h: Option<f64>,
) -> (f64, f64, f64, f64) {
    let work_w = bounds.width.round().max(400.0);
    let work_h = bounds.height.round().max(300.0);
    let width = preferred_w
        .unwrap_or(340.0)
        .round()
        .clamp(LAYOUT_MIN_WIDTH, (work_w - 24.0).max(LAYOUT_MIN_WIDTH));
    let height = preferred_h
        .unwrap_or(280.0)
        .round()
        .clamp(LAYOUT_MIN_HEIGHT, (work_h - 24.0).max(LAYOUT_MIN_HEIGHT));

    let pref_x = preferred_x
        .map(f64::round)
        .unwrap_or_else(|| 36.0 + ((existing.len() % 5) as f64) * 44.0);
    let pref_y = preferred_y
        .map(f64::round)
        .unwrap_or_else(|| 36.0 + ((existing.len() % 5) as f64) * 44.0);

    let obstacles: Vec<GroupBox> = existing
        .iter()
        .map(|g| GroupBox {
            id: g.id.clone(),
            x: g.x,
            y: g.y,
            width: g.width,
            height: get_effective_group_height(g.height, g.collapsed),
        })
        .collect();

    let safe_bounds = LayoutWorkArea {
        width: work_w,
        height: work_h,
    };

    if let Some((sx, sy)) = find_nearest_free_position(
        "__new__",
        pref_x,
        pref_y,
        width,
        height,
        &obstacles,
        safe_bounds,
        LAYOUT_MIN_GAP,
    ) {
        return (sx, sy, width, height);
    }

    let (fx, fy) = clamp_box_inside_bounds(pref_x, pref_y, width, height, safe_bounds);
    (fx, fy, width, height)
}

pub fn is_point_outside_all_groups(
    x: f64,
    y: f64,
    work_area: WorkAreaRect,
    groups: &[DesktopGroupWindow],
) -> bool {
    let rel_x = x - f64::from(work_area.x);
    let rel_y = y - f64::from(work_area.y);
    if rel_x < 0.0
        || rel_y < 0.0
        || rel_x > f64::from(work_area.width)
        || rel_y > f64::from(work_area.height)
    {
        return false;
    }
    for g in groups {
        let eff_h = if g.collapsed {
            LAYOUT_HEADER_HEIGHT
        } else {
            g.height
        };
        if rel_x >= g.x && rel_x <= g.x + g.width && rel_y >= g.y && rel_y <= g.y + eff_h {
            return false;
        }
    }
    true
}

// ============================================================================
// Built-in Desktop Group Templates (1:1 shared/groupTemplates.ts)
// ============================================================================

#[derive(Debug, Clone)]
pub struct GroupTemplateSlotSpec {
    pub title: String,
    pub color: &'static str,
    pub bg_opacity: f64,
    pub x_pct: f64,
    pub y_pct: f64,
    pub w_pct: f64,
    pub h_pct: f64,
    pub match_groups: Vec<SemanticDesktopGroup>,
    pub is_fallback: bool,
}

fn lang_pick(
    lang: AppLanguage,
    tr: &'static str,
    en: &'static str,
    de: &'static str,
    es: &'static str,
    fr: &'static str,
    pt: &'static str,
) -> String {
    match lang {
        AppLanguage::Tr => tr,
        AppLanguage::En => en,
        AppLanguage::De => de,
        AppLanguage::Es => es,
        AppLanguage::Fr => fr,
        AppLanguage::Pt => pt,
    }
    .to_string()
}

pub fn get_group_template_slots(
    template_id: DesktopGroupTemplateId,
    lang: AppLanguage,
) -> Vec<GroupTemplateSlotSpec> {
    use SemanticDesktopGroup::*;
    match template_id {
        DesktopGroupTemplateId::CommandQuad => vec![
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Uygulamalar",
                    "Applications",
                    "Anwendungen",
                    "Aplicaciones",
                    "Applications",
                    "Aplicativos",
                ),
                color: "#6b8cae",
                bg_opacity: 0.72,
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 31.0,
                h_pct: 45.0,
                match_groups: vec![
                    Browsers,
                    Communication,
                    Productivity,
                    Security,
                    Utilities,
                    System,
                    Other,
                ],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Geliştirme & Araçlar",
                    "Dev & Tools",
                    "Entwicklung & Tools",
                    "Desarrollo y herramientas",
                    "Dév & Outils",
                    "Dev e Ferramentas",
                ),
                color: "#c49a5c",
                bg_opacity: 0.72,
                x_pct: 2.0,
                y_pct: 51.0,
                w_pct: 31.0,
                h_pct: 45.0,
                match_groups: vec![Dev, Creative],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Belgeler & Klasörler",
                    "Docs & Folders",
                    "Dokumente & Ordner",
                    "Documentos y carpetas",
                    "Documents & Dossiers",
                    "Documentos e Pastas",
                ),
                color: "#5f9a82",
                bg_opacity: 0.72,
                x_pct: 67.0,
                y_pct: 3.0,
                w_pct: 31.0,
                h_pct: 45.0,
                match_groups: vec![Folders, Documents, Misc],
                is_fallback: true,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Oyunlar & Medya",
                    "Games & Media",
                    "Spiele & Medien",
                    "Juegos y multimedia",
                    "Jeux & Médias",
                    "Jogos e Mídia",
                ),
                color: "#b56b78",
                bg_opacity: 0.72,
                x_pct: 67.0,
                y_pct: 51.0,
                w_pct: 31.0,
                h_pct: 45.0,
                match_groups: vec![Games, Media],
                is_fallback: false,
            },
        ],
        DesktopGroupTemplateId::MinimalRails => vec![
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Hızlı Başlat",
                    "Quick Launch",
                    "Schnellstart",
                    "Inicio rápido",
                    "Lancement rapide",
                    "Início rápido",
                ),
                color: "#6b8cae",
                bg_opacity: 0.68,
                x_pct: 1.5,
                y_pct: 4.0,
                w_pct: 23.0,
                h_pct: 90.0,
                match_groups: vec![
                    Dev,
                    Browsers,
                    Communication,
                    Games,
                    Creative,
                    Productivity,
                    Security,
                    Utilities,
                    System,
                    Other,
                ],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Dosyalar & Projeler",
                    "Files & Projects",
                    "Dateien & Projekte",
                    "Archivos y proyectos",
                    "Fichiers & Projets",
                    "Arquivos e Projetos",
                ),
                color: "#c49a5c",
                bg_opacity: 0.68,
                x_pct: 75.5,
                y_pct: 4.0,
                w_pct: 23.0,
                h_pct: 90.0,
                match_groups: vec![Folders, Documents, Media, Misc],
                is_fallback: true,
            },
        ],
        DesktopGroupTemplateId::DevWorkbench => vec![
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "IDE & Terminaller",
                    "IDE & Terminals",
                    "IDE & Terminals",
                    "IDE y terminales",
                    "IDE & Terminaux",
                    "IDE e Terminais",
                ),
                color: "#6b8cae",
                bg_opacity: 0.74,
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 28.0,
                h_pct: 56.0,
                match_groups: vec![Dev, Utilities, Security],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Tarayıcı & İletişim",
                    "Browsers & Comms",
                    "Browser & Kommunikation",
                    "Navegadores y comunicación",
                    "Navigateurs & Communication",
                    "Navegadores e Comunicação",
                ),
                color: "#8b7cb8",
                bg_opacity: 0.74,
                x_pct: 2.0,
                y_pct: 62.0,
                w_pct: 28.0,
                h_pct: 34.0,
                match_groups: vec![Browsers, Communication, Productivity],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Projeler & Belgeler",
                    "Projects & Docs",
                    "Projekte & Dokumente",
                    "Proyectos y documentos",
                    "Projets & Documents",
                    "Projetos e Documentos",
                ),
                color: "#5f9a82",
                bg_opacity: 0.74,
                x_pct: 70.0,
                y_pct: 3.0,
                w_pct: 28.0,
                h_pct: 56.0,
                match_groups: vec![Folders, Documents, Creative],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Gelen Kutusu",
                    "Inbox & Misc",
                    "Eingang & Sonstiges",
                    "Entrada y varios",
                    "Boîte de réception",
                    "Entrada e Outros",
                ),
                color: "#b8845a",
                bg_opacity: 0.74,
                x_pct: 70.0,
                y_pct: 62.0,
                w_pct: 28.0,
                h_pct: 34.0,
                match_groups: vec![Games, Media, System, Other, Misc],
                is_fallback: true,
            },
        ],
        DesktopGroupTemplateId::GamerArena => vec![
            GroupTemplateSlotSpec {
                title: lang_pick(lang, "Oyunlar", "Games", "Spiele", "Juegos", "Jeux", "Jogos"),
                color: "#b56b78",
                bg_opacity: 0.72,
                x_pct: 2.0,
                y_pct: 4.0,
                w_pct: 34.0,
                h_pct: 90.0,
                match_groups: vec![Games],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "İletişim & Yayın",
                    "Comms & Stream",
                    "Chat & Streaming",
                    "Chat y transmisión",
                    "Chat & Streaming",
                    "Chat e Streaming",
                ),
                color: "#8b7cb8",
                bg_opacity: 0.72,
                x_pct: 68.0,
                y_pct: 4.0,
                w_pct: 30.0,
                h_pct: 43.0,
                match_groups: vec![Communication, Browsers, Media, Creative],
                is_fallback: false,
            },
            GroupTemplateSlotSpec {
                title: lang_pick(
                    lang,
                    "Sistem & Dosyalar",
                    "System & Files",
                    "System & Dateien",
                    "Sistema y archivos",
                    "Système & Fichiers",
                    "Sistema e Arquivos",
                ),
                color: "#6b8cae",
                bg_opacity: 0.72,
                x_pct: 68.0,
                y_pct: 51.0,
                w_pct: 30.0,
                h_pct: 43.0,
                match_groups: vec![
                    Dev,
                    Productivity,
                    Security,
                    Utilities,
                    Folders,
                    Documents,
                    System,
                    Other,
                    Misc,
                ],
                is_fallback: true,
            },
        ],
        DesktopGroupTemplateId::BlankStarter => vec![GroupTemplateSlotSpec {
            title: lang_pick(
                lang,
                "Yeni Grup",
                "New Group",
                "Neue Gruppe",
                "Nuevo grupo",
                "Nouveau groupe",
                "Novo grupo",
            ),
            color: "#c49a5c",
            bg_opacity: 0.72,
            x_pct: 4.0,
            y_pct: 6.0,
            w_pct: 28.0,
            h_pct: 42.0,
            match_groups: Vec::new(),
            is_fallback: false,
        }],
    }
}

// ============================================================================
// Built-in Zone Patterns (1:1 shared/zonePatterns.ts)
// ============================================================================

pub fn default_zones_for_pattern(pattern_id: ZonePatternId) -> Vec<DesktopZoneDef> {
    use SemanticDesktopGroup::*;
    match pattern_id {
        ZonePatternId::CommandQuad => vec![
            DesktopZoneDef {
                id: "dev".into(),
                title: "GELİŞTİRME & IDE".into(),
                subtitle: "Kod editörleri, terminaller ve araçlar".into(),
                accent: "#38bdf8".into(),
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 47.0,
                h_pct: 45.0,
                match_groups: vec![Dev],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "games".into(),
                title: "OYUNLAR".into(),
                subtitle: "Steam, Epic, Riot ve oyun kısayolları".into(),
                accent: "#f43f5e".into(),
                x_pct: 51.0,
                y_pct: 3.0,
                w_pct: 47.0,
                h_pct: 45.0,
                match_groups: vec![Games],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "web-comm".into(),
                title: "TARAYICI & İLETİŞİM".into(),
                subtitle: "Web, mesajlaşma, medya ve ofis".into(),
                accent: "#f59e0b".into(),
                x_pct: 2.0,
                y_pct: 51.0,
                w_pct: 47.0,
                h_pct: 45.0,
                match_groups: vec![Browsers, Communication, Creative, Productivity],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "files-sys".into(),
                title: "KLASÖRLER & SİSTEM".into(),
                subtitle: "Klasörler, belgeler, sistem ve diğer".into(),
                accent: "#34d399".into(),
                x_pct: 51.0,
                y_pct: 51.0,
                w_pct: 47.0,
                h_pct: 45.0,
                match_groups: vec![
                    Folders, Documents, Media, System, Utilities, Security, Other, Misc,
                ],
                is_fallback: Some(true),
            },
        ],
        ZonePatternId::DevWorkbench => vec![
            DesktopZoneDef {
                id: "dev-main".into(),
                title: "IDE & GELİŞTİRME".into(),
                subtitle: "VS Code, IntelliJ, Git, Terminal".into(),
                accent: "#38bdf8".into(),
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 33.0,
                h_pct: 93.0,
                match_groups: vec![Dev],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "projects".into(),
                title: "KLASÖRLER & PROJELER".into(),
                subtitle: "Çalışma klasörleri ve depolar".into(),
                accent: "#f59e0b".into(),
                x_pct: 37.0,
                y_pct: 3.0,
                w_pct: 33.0,
                h_pct: 45.0,
                match_groups: vec![Folders],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "docs-media".into(),
                title: "BELGELER & OYUNLAR".into(),
                subtitle: "Dosyalar, medya ve oyunlar".into(),
                accent: "#e879f9".into(),
                x_pct: 37.0,
                y_pct: 51.0,
                w_pct: 33.0,
                h_pct: 45.0,
                match_groups: vec![Documents, Media, Games, Creative, Misc, Other],
                is_fallback: Some(true),
            },
            DesktopZoneDef {
                id: "tools-dock".into(),
                title: "TARAYICI & SİSTEM".into(),
                subtitle: "Web, iletişim ve sistem simgeleri".into(),
                accent: "#34d399".into(),
                x_pct: 72.0,
                y_pct: 3.0,
                w_pct: 26.0,
                h_pct: 93.0,
                match_groups: vec![Browsers, Communication, Productivity, Utilities, Security, System],
                is_fallback: None,
            },
        ],
        ZonePatternId::EdgeMinimal => vec![
            DesktopZoneDef {
                id: "left-rail".into(),
                title: "UYGULAMALAR & KOD".into(),
                subtitle: "IDE, tarayıcı ve günlük araçlar".into(),
                accent: "#f59e0b".into(),
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 24.0,
                h_pct: 93.0,
                match_groups: vec![
                    Dev,
                    Browsers,
                    Communication,
                    Productivity,
                    Creative,
                    Utilities,
                    Security,
                    Other,
                ],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "right-rail".into(),
                title: "OYUNLAR & KLASÖRLER".into(),
                subtitle: "Oyunlar, klasörler ve sistem".into(),
                accent: "#38bdf8".into(),
                x_pct: 74.0,
                y_pct: 3.0,
                w_pct: 24.0,
                h_pct: 93.0,
                match_groups: vec![Games, Folders, Documents, Media, System, Misc],
                is_fallback: Some(true),
            },
        ],
        ZonePatternId::GamerArena => vec![
            DesktopZoneDef {
                id: "arena-games".into(),
                title: "OYUN ARENASI".into(),
                subtitle: "Oyunlar ve oyun istemcileri".into(),
                accent: "#f43f5e".into(),
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 48.0,
                h_pct: 93.0,
                match_groups: vec![Games],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "stream-comm".into(),
                title: "İLETİŞİM & MEDYA".into(),
                subtitle: "Discord, tarayıcı, müzik ve yayın".into(),
                accent: "#e879f9".into(),
                x_pct: 52.0,
                y_pct: 3.0,
                w_pct: 46.0,
                h_pct: 45.0,
                match_groups: vec![Communication, Creative, Browsers],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "workspace-sys".into(),
                title: "ÇALIŞMA & DOSYALAR".into(),
                subtitle: "Geliştirme, klasörler ve sistem".into(),
                accent: "#38bdf8".into(),
                x_pct: 52.0,
                y_pct: 51.0,
                w_pct: 46.0,
                h_pct: 45.0,
                match_groups: vec![
                    Dev,
                    Folders,
                    Documents,
                    Media,
                    Productivity,
                    Utilities,
                    Security,
                    System,
                    Other,
                    Misc,
                ],
                is_fallback: Some(true),
            },
        ],
        ZonePatternId::SixDeck => vec![
            DesktopZoneDef {
                id: "z-dev".into(),
                title: "GELİŞTİRME".into(),
                subtitle: "IDE ve geliştirici araçları".into(),
                accent: "#38bdf8".into(),
                x_pct: 2.0,
                y_pct: 3.0,
                w_pct: 30.5,
                h_pct: 45.0,
                match_groups: vec![Dev],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "z-web".into(),
                title: "TARAYICI & İLETİŞİM".into(),
                subtitle: "Web, sohbet ve ofis".into(),
                accent: "#fb923c".into(),
                x_pct: 34.75,
                y_pct: 3.0,
                w_pct: 30.5,
                h_pct: 45.0,
                match_groups: vec![Browsers, Communication, Productivity],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "z-games".into(),
                title: "OYUNLAR".into(),
                subtitle: "Oyunlar ve başlatıcılar".into(),
                accent: "#f43f5e".into(),
                x_pct: 67.5,
                y_pct: 3.0,
                w_pct: 30.5,
                h_pct: 45.0,
                match_groups: vec![Games],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "z-folders".into(),
                title: "KLASÖRLER".into(),
                subtitle: "Masaüstü klasörleri".into(),
                accent: "#f59e0b".into(),
                x_pct: 2.0,
                y_pct: 51.0,
                w_pct: 30.5,
                h_pct: 45.0,
                match_groups: vec![Folders],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "z-media".into(),
                title: "BELGE & MEDYA".into(),
                subtitle: "PDF, görsel, video, tasarım".into(),
                accent: "#e879f9".into(),
                x_pct: 34.75,
                y_pct: 51.0,
                w_pct: 30.5,
                h_pct: 45.0,
                match_groups: vec![Documents, Media, Creative],
                is_fallback: None,
            },
            DesktopZoneDef {
                id: "z-sys".into(),
                title: "SİSTEM & ARAÇLAR".into(),
                subtitle: "Sistem simgeleri ve diğer".into(),
                accent: "#34d399".into(),
                x_pct: 67.5,
                y_pct: 51.0,
                w_pct: 30.5,
                h_pct: 45.0,
                match_groups: vec![System, Utilities, Security, Other, Misc],
                is_fallback: Some(true),
            },
        ],
    }
}

// ============================================================================
// Desktop Icon Classification & Zone Planner (1:1 electron/services/zonePlanner.ts)
// ============================================================================

fn app_cat_to_semantic(cat: AppCategoryId) -> SemanticDesktopGroup {
    match cat {
        AppCategoryId::Dev => SemanticDesktopGroup::Dev,
        AppCategoryId::Browsers => SemanticDesktopGroup::Browsers,
        AppCategoryId::Games => SemanticDesktopGroup::Games,
        AppCategoryId::Creative => SemanticDesktopGroup::Creative,
        AppCategoryId::Communication => SemanticDesktopGroup::Communication,
        AppCategoryId::Productivity => SemanticDesktopGroup::Productivity,
        AppCategoryId::Security => SemanticDesktopGroup::Security,
        AppCategoryId::Utilities => SemanticDesktopGroup::Utilities,
        AppCategoryId::Other => SemanticDesktopGroup::Other,
    }
}

pub fn classify_desktop_icon(
    name: &str,
    parsing_path: &str,
    is_directory: bool,
    shortcut_target: Option<&str>,
    category_overrides: Option<&BTreeMap<String, AppCategoryId>>,
) -> SemanticDesktopGroup {
    if parsing_path.starts_with("::") {
        return SemanticDesktopGroup::System;
    }

    let lower_name = turkish_lowercase(name);

    if is_directory {
        if contains_any(&lower_name, &["oyun", "game", "steam", "epic"]) {
            return SemanticDesktopGroup::Games;
        }
        if contains_any(
            &lower_name,
            &["geliştir", "gelistir", "kod", "code", "ide", "programlama"],
        ) || lower_name == "dev"
            || lower_name.starts_with("dev ")
            || lower_name.ends_with(" dev")
        {
            return SemanticDesktopGroup::Dev;
        }
        if contains_any(
            &lower_name,
            &["sosyal", "iletişim", "iletisim", "sohbet", "discord"],
        ) {
            return SemanticDesktopGroup::Communication;
        }
        if contains_any(
            &lower_name,
            &["medya", "video", "foto", "müzik", "muzik", "tasarım", "tasarim"],
        ) {
            return SemanticDesktopGroup::Media;
        }
        if contains_any(
            &lower_name,
            &["ofis", "office", "belge", "doküman", "dokuman"],
        ) {
            return SemanticDesktopGroup::Documents;
        }
        return SemanticDesktopGroup::Folders;
    }

    let ext_source = if !parsing_path.is_empty() {
        parsing_path
    } else {
        name
    };
    let ext = Path::new(ext_source)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    let is_shortcut = matches!(ext.as_str(), "lnk" | "url" | "appref-ms");
    let is_executable = matches!(ext.as_str(), "exe" | "bat" | "cmd" | "com");

    if is_shortcut || is_executable {
        let clean_name = Path::new(name)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(name);
        let clean_norm = turkish_lowercase(clean_name);
        let target_str = shortcut_target.unwrap_or("");
        let target_lower = target_str.to_ascii_lowercase();
        let target_base = if !target_str.is_empty() {
            Path::new(target_str)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("")
        } else {
            ""
        };
        let target_norm = turkish_lowercase(target_base);

        if let Some(overrides) = category_overrides {
            if let Some(&cat) = overrides
                .get(clean_name)
                .or_else(|| overrides.get(&clean_norm))
            {
                return app_cat_to_semantic(cat);
            }
        }

        let is_game_uri = target_lower.starts_with("steam://")
            || target_lower.starts_with("com.epicgames.launcher://")
            || target_lower.starts_with("uplay://")
            || target_lower.starts_with("battlenet://")
            || target_lower.starts_with("riotclient://")
            || target_lower.starts_with("roblox-player://");
        let sources: &[AppSource] = if target_lower.starts_with("steam://") {
            &[AppSource::Steam]
        } else if target_lower.starts_with("com.epicgames.launcher://") {
            &[AppSource::Epic]
        } else if is_game_uri {
            &[AppSource::Riot]
        } else {
            &[AppSource::Desktop]
        };

        let launch_target = Some(if !target_str.is_empty() {
            target_str.to_string()
        } else {
            parsing_path.to_string()
        });
        let cat_by_name = categorize_app(&CategorizeInput {
            name: clean_name.to_string(),
            publisher: None,
            install_location: None,
            launch_target: launch_target.clone(),
            sources: sources.to_vec(),
        });
        if cat_by_name.category != AppCategoryId::Other {
            return app_cat_to_semantic(cat_by_name.category);
        }

        if !target_base.is_empty() && target_norm != clean_norm {
            let cat_by_target = categorize_app(&CategorizeInput {
                name: target_base.to_string(),
                publisher: None,
                install_location: None,
                launch_target,
                sources: sources.to_vec(),
            });
            if cat_by_target.category != AppCategoryId::Other {
                return app_cat_to_semantic(cat_by_target.category);
            }
        }

        return SemanticDesktopGroup::Other;
    }

    match categorize_file_extension(&ext) {
        FileDomainCategory::KodVeVeri => SemanticDesktopGroup::Dev,
        FileDomainCategory::Belgeler | FileDomainCategory::EKitaplar => {
            SemanticDesktopGroup::Documents
        }
        FileDomainCategory::Gorseller
        | FileDomainCategory::Videolar
        | FileDomainCategory::Ses
        | FileDomainCategory::TasarimVe3D => SemanticDesktopGroup::Media,
        _ => SemanticDesktopGroup::Misc,
    }
}

fn contains_any(haystack: &str, needles: &[&str]) -> bool {
    needles.iter().any(|n| haystack.contains(n))
}

pub fn pick_zone_for_icon<'a>(
    icon: &LiveDesktopIcon,
    zones: &'a [DesktopZoneDef],
    manual_overrides: &BTreeMap<String, String>,
) -> Option<&'a DesktopZoneDef> {
    if zones.is_empty() {
        return None;
    }
    if let Some(ov_id) = manual_overrides
        .get(&icon.parsing_path)
        .or_else(|| manual_overrides.get(&icon.name))
    {
        if let Some(found) = zones.iter().find(|z| &z.id == ov_id) {
            return Some(found);
        }
    }
    if let Some(found) = zones
        .iter()
        .find(|z| z.match_groups.contains(&icon.semantic_group))
    {
        return Some(found);
    }
    zones
        .iter()
        .find(|z| z.is_fallback.unwrap_or(false))
        .or_else(|| zones.last())
}

pub fn compute_zone_layout_plan(
    work_area: WorkAreaRect,
    dpi: u32,
    spacing: IconSpacing,
    icons: &[LiveDesktopIcon],
    zones: &[DesktopZoneDef],
    manual_overrides: &BTreeMap<String, String>,
) -> ZoneLayoutPlan {
    let scale = (f64::from(if dpi == 0 { 96 } else { dpi }) / 96.0).max(1.0);
    let header_h = (52.0 * scale).round() as i32;
    let pad_x = (16.0 * scale).round() as i32;
    let pad_top = (12.0 * scale).round() as i32;
    let pad_bottom = (12.0 * scale).round() as i32;

    let cell_w = (if spacing.x > 0 { spacing.x } else { 76 }).max((86.0 * scale).round() as i32);
    let cell_h = (if spacing.y > 0 { spacing.y } else { 100 }).max((102.0 * scale).round() as i32);

    let mut zone_buckets: HashMap<&str, Vec<&LiveDesktopIcon>> =
        zones.iter().map(|z| (z.id.as_str(), Vec::new())).collect();

    for icon in icons {
        if let Some(target_zone) = pick_zone_for_icon(icon, zones, manual_overrides) {
            if let Some(bucket) = zone_buckets.get_mut(target_zone.id.as_str()) {
                bucket.push(icon);
            }
        }
    }

    let mut placements = Vec::new();
    let mut overflow_count = 0usize;
    let mut computed_zones = Vec::with_capacity(zones.len());

    for zone in zones {
        let px_rect = WorkAreaRect {
            x: (f64::from(work_area.x) + (zone.x_pct / 100.0) * f64::from(work_area.width)).round()
                as i32,
            y: (f64::from(work_area.y) + (zone.y_pct / 100.0) * f64::from(work_area.height)).round()
                as i32,
            width: ((zone.w_pct / 100.0) * f64::from(work_area.width)).round() as i32,
            height: ((zone.h_pct / 100.0) * f64::from(work_area.height)).round() as i32,
        };

        let inner_x = px_rect.x + pad_x;
        let inner_y = px_rect.y + header_h + pad_top;
        let inner_w = (px_rect.width - pad_x * 2).max(cell_w);
        let inner_h = (px_rect.height - header_h - pad_top - pad_bottom).max(cell_h);

        let cols = (inner_w / cell_w).max(1) as usize;
        let rows = (inner_h / cell_h).max(1) as usize;
        let capacity = cols * rows;

        let mut zone_icons = zone_buckets.remove(zone.id.as_str()).unwrap_or_default();
        zone_icons.sort_by(|a, b| {
            b.is_system_icon
                .cmp(&a.is_system_icon)
                .then_with(|| b.is_directory.cmp(&a.is_directory))
                .then_with(|| turkish_lowercase(&a.name).cmp(&turkish_lowercase(&b.name)))
        });

        let mut zone_placements = Vec::with_capacity(zone_icons.len());
        for (idx, icon) in zone_icons.into_iter().enumerate() {
            let overflow = idx >= capacity;
            if overflow {
                overflow_count += 1;
            }
            let (x, y) = if !overflow {
                let col = (idx % cols) as i32;
                let row = (idx / cols) as i32;
                (inner_x + col * cell_w, inner_y + row * cell_h)
            } else {
                let extra_idx = (idx - capacity) as i32;
                let max_x = (px_rect.x + px_rect.width - cell_w).max(inner_x);
                let step_x = (28.0 * scale).round() as i32;
                let span = (cols as i32 * 2).max(1);
                let x = (inner_x + (extra_idx % span) * step_x).min(max_x);
                let y = (px_rect.y + px_rect.height - cell_h - (6.0 * scale).round() as i32)
                    .max(inner_y);
                (x, y)
            };

            let placement = ZoneIconPlacement {
                name: icon.name.clone(),
                parsing_path: icon.parsing_path.clone(),
                zone_id: zone.id.clone(),
                x,
                y,
                overflow,
            };
            placements.push(placement.clone());
            zone_placements.push(placement);
        }

        computed_zones.push(ComputedDesktopZone {
            zone: zone.clone(),
            px_rect,
            capacity,
            icons: zone_placements,
        });
    }

    ZoneLayoutPlan {
        zones: computed_zones,
        placements,
        overflow_count,
    }
}

pub fn find_free_slot_in_zone(
    work_area: WorkAreaRect,
    dpi: u32,
    spacing: IconSpacing,
    zone: &DesktopZoneDef,
    existing_icons: &[(i32, i32, String)],
    ignore_parsing_path: Option<&str>,
) -> (i32, i32) {
    let scale = (f64::from(if dpi == 0 { 96 } else { dpi }) / 96.0).max(1.0);
    let header_h = (52.0 * scale).round() as i32;
    let pad_x = (16.0 * scale).round() as i32;
    let pad_top = (12.0 * scale).round() as i32;
    let pad_bottom = (12.0 * scale).round() as i32;
    let cell_w = (if spacing.x > 0 { spacing.x } else { 76 }).max((86.0 * scale).round() as i32);
    let cell_h = (if spacing.y > 0 { spacing.y } else { 100 }).max((102.0 * scale).round() as i32);

    let px_x =
        (f64::from(work_area.x) + (zone.x_pct / 100.0) * f64::from(work_area.width)).round() as i32;
    let px_y = (f64::from(work_area.y) + (zone.y_pct / 100.0) * f64::from(work_area.height)).round()
        as i32;
    let px_w = ((zone.w_pct / 100.0) * f64::from(work_area.width)).round() as i32;
    let px_h = ((zone.h_pct / 100.0) * f64::from(work_area.height)).round() as i32;

    let inner_x = px_x + pad_x;
    let inner_y = px_y + header_h + pad_top;
    let inner_w = (px_w - pad_x * 2).max(cell_w);
    let inner_h = (px_h - header_h - pad_top - pad_bottom).max(cell_h);

    let cols = (inner_w / cell_w).max(1);
    let rows = (inner_h / cell_h).max(1);
    let tol_x = (f64::from(cell_w) * 0.55).round() as i32;
    let tol_y = (f64::from(cell_h) * 0.55).round() as i32;

    let ignore_lower = ignore_parsing_path.map(|s| s.to_ascii_lowercase());
    let others: Vec<(i32, i32)> = existing_icons
        .iter()
        .filter(|(_, _, p)| {
            ignore_lower
                .as_deref()
                .is_none_or(|ig| p.to_ascii_lowercase() != ig)
        })
        .map(|(x, y, _)| (*x, *y))
        .collect();

    for row in 0..rows {
        for col in 0..cols {
            let cx = inner_x + col * cell_w;
            let cy = inner_y + row * cell_h;
            let occupied = others
                .iter()
                .any(|&(ox, oy)| (ox - cx).abs() < tol_x && (oy - cy).abs() < tol_y);
            if !occupied {
                return (cx, cy);
            }
        }
    }

    (
        inner_x,
        (px_y + px_h - cell_h - (6.0 * scale).round() as i32).max(inner_y),
    )
}

pub fn is_icon_inside_zone(
    x: i32,
    y: i32,
    work_area: WorkAreaRect,
    dpi: u32,
    zone: &DesktopZoneDef,
) -> bool {
    let scale = (f64::from(if dpi == 0 { 96 } else { dpi }) / 96.0).max(1.0);
    let header_h = (52.0 * scale).round() as i32;
    let pad_tol = (12.0 * scale).round() as i32;

    let px_x =
        (f64::from(work_area.x) + (zone.x_pct / 100.0) * f64::from(work_area.width)).round() as i32;
    let px_y = (f64::from(work_area.y) + (zone.y_pct / 100.0) * f64::from(work_area.height)).round()
        as i32;
    let px_w = ((zone.w_pct / 100.0) * f64::from(work_area.width)).round() as i32;
    let px_h = ((zone.h_pct / 100.0) * f64::from(work_area.height)).round() as i32;

    let min_x = px_x - pad_tol;
    let max_x = px_x + px_w - pad_tol;
    let min_y = px_y + header_h - pad_tol;
    let max_y = px_y + px_h - pad_tol;

    x >= min_x && x <= max_x && y >= min_y && y <= max_y
}

// ============================================================================
// Desktop Folder Organizer Planner (1:1 electron/services/desktopOrganizer.ts)
// ============================================================================

fn known_desktop_bucket_names() -> HashSet<&'static str> {
    [
        "gelistirme",
        "tarayici_ve_iletisim",
        "oyunlar",
        "belgeler",
        "medya_ve_tasarim",
        "arsiv_ve_kurulum",
        "araclar_ve_diger",
        "ide_ve_araclar",
        "projeler_ve_kod",
        "dokumanlar_ve_notlar",
        "medya_ve_gorseller",
        "gecici_ve_diger",
        "yayin_ve_iletisim",
        "tarayici_ve_uygulamalar",
        "klipler_ve_ekrangoruntuleri",
        "dosyalar_ve_diger",
        "uygulamalar",
        "kisayollar",
        "gorseller",
        "videolar",
        "ses",
        "kod",
        "arsivler",
        "kurulumlar",
        "diger",
    ]
    .into_iter()
    .collect()
}

fn strip_number_prefix(name: &str) -> String {
    let bytes = name.as_bytes();
    if bytes.len() > 3
        && bytes[0].is_ascii_digit()
        && bytes[1].is_ascii_digit()
        && bytes[2] == b'_'
    {
        name[3..].to_ascii_lowercase()
    } else {
        name.to_ascii_lowercase()
    }
}

fn format_year_month(iso: &str) -> String {
    if let Ok(dt) = DateTime::parse_from_rfc3339(iso) {
        let local = dt.with_timezone(&Local);
        return format!("{:04}-{:02}", local.year(), local.month());
    }
    "Bilinmeyen_Tarih".to_string()
}

fn classify_desktop_pattern_item(
    item: &DesktopItem,
    pattern_id: DesktopPatternId,
) -> (String, u32, String) {
    match pattern_id {
        DesktopPatternId::DeveloperStudio => {
            if item.is_shortcut {
                let cat = item.detected_app_category.unwrap_or(AppCategoryId::Other);
                return match cat {
                    AppCategoryId::Dev => {
                        ("IDE_ve_Araclar".into(), 1, "IDE / Geliştirici aracı".into())
                    }
                    AppCategoryId::Browsers | AppCategoryId::Communication => (
                        "IDE_ve_Araclar".into(),
                        1,
                        "Çalışma tarayıcısı / iletişim".into(),
                    ),
                    _ => (
                        "Gecici_ve_Diger".into(),
                        5,
                        "Diğer uygulama kısayolu".into(),
                    ),
                };
            }
            let domain = categorize_file_extension(&item.extension);
            if matches!(domain, FileDomainCategory::KodVeVeri) || item.is_directory {
                return (
                    "Projeler_ve_Kod".into(),
                    2,
                    if item.is_directory {
                        "Proje klasörü".into()
                    } else {
                        "Kaynak kod / veri".into()
                    },
                );
            }
            if matches!(
                domain,
                FileDomainCategory::Belgeler | FileDomainCategory::EKitaplar
            ) {
                return ("Dokumanlar_ve_Notlar".into(), 3, "Doküman / not".into());
            }
            if matches!(
                domain,
                FileDomainCategory::Gorseller
                    | FileDomainCategory::Videolar
                    | FileDomainCategory::TasarimVe3D
                    | FileDomainCategory::Ses
            ) {
                return (
                    "Medya_ve_Gorseller".into(),
                    4,
                    "Görsel / tasarım / medya".into(),
                );
            }
            (
                "Gecici_ve_Diger".into(),
                5,
                "Arşiv, kurulum veya diğer".into(),
            )
        }
        DesktopPatternId::GamerCockpit => {
            if item.is_shortcut {
                let cat = item.detected_app_category.unwrap_or(AppCategoryId::Other);
                return match cat {
                    AppCategoryId::Games => ("Oyunlar".into(), 1, "Oyun / başlatıcı".into()),
                    AppCategoryId::Communication | AppCategoryId::Creative => (
                        "Yayin_ve_Iletisim".into(),
                        2,
                        "Discord / yayın / medya".into(),
                    ),
                    _ => (
                        "Tarayici_ve_Uygulamalar".into(),
                        3,
                        "Günlük uygulama".into(),
                    ),
                };
            }
            let domain = categorize_file_extension(&item.extension);
            if matches!(
                domain,
                FileDomainCategory::Videolar
                    | FileDomainCategory::Gorseller
                    | FileDomainCategory::Ses
            ) {
                return (
                    "Klipler_ve_EkranGoruntuleri".into(),
                    4,
                    "Klip veya ekran görüntüsü".into(),
                );
            }
            ("Dosyalar_ve_Diger".into(), 5, "Genel dosya".into())
        }
        DesktopPatternId::MinimalistZen => {
            let now = Local::now();
            let archive_root = format!("Masaustu_Arsivi_{:04}-{:02}", now.year(), now.month());
            if item.is_shortcut {
                return ("Uygulamalar".into(), 1, "Uygulama kısayolu".into());
            }
            let domain = categorize_file_extension(&item.extension);
            match domain {
                FileDomainCategory::Belgeler
                | FileDomainCategory::EKitaplar
                | FileDomainCategory::KodVeVeri => (
                    format!("{archive_root}\\Belgeler"),
                    2,
                    "Arşivlenen belge".into(),
                ),
                FileDomainCategory::Gorseller
                | FileDomainCategory::Videolar
                | FileDomainCategory::Ses
                | FileDomainCategory::TasarimVe3D => (
                    format!("{archive_root}\\Medya"),
                    3,
                    "Arşivlenen medya".into(),
                ),
                FileDomainCategory::Arsivler | FileDomainCategory::Kurulumlar => (
                    format!("{archive_root}\\Arsivler"),
                    4,
                    "Arşiv/kurulum paketi".into(),
                ),
                _ => (format!("{archive_root}\\Diger"), 5, "Arşivlenen öğe".into()),
            }
        }
        DesktopPatternId::ByFileType => {
            if item.is_shortcut {
                return ("Kisayollar".into(), 1, "Masaüstü kısayolu".into());
            }
            let domain = categorize_file_extension(&item.extension);
            match domain {
                FileDomainCategory::Belgeler | FileDomainCategory::EKitaplar => {
                    ("Belgeler".into(), 2, format!("Dosya türü: {}", domain.as_str()))
                }
                FileDomainCategory::Gorseller | FileDomainCategory::TasarimVe3D => {
                    ("Gorseller".into(), 3, format!("Dosya türü: {}", domain.as_str()))
                }
                FileDomainCategory::Videolar => {
                    ("Videolar".into(), 4, format!("Dosya türü: {}", domain.as_str()))
                }
                FileDomainCategory::Ses => {
                    ("Ses".into(), 5, format!("Dosya türü: {}", domain.as_str()))
                }
                FileDomainCategory::KodVeVeri => {
                    ("Kod".into(), 6, format!("Dosya türü: {}", domain.as_str()))
                }
                FileDomainCategory::Arsivler => {
                    ("Arsivler".into(), 7, format!("Dosya türü: {}", domain.as_str()))
                }
                FileDomainCategory::Kurulumlar => {
                    ("Kurulumlar".into(), 8, format!("Dosya türü: {}", domain.as_str()))
                }
                _ => ("Diger".into(), 9, "Diğer dosya".into()),
            }
        }
        DesktopPatternId::Chronological => {
            if item.is_shortcut {
                return ("Kisayollar".into(), 1, "Uygulama kısayolu".into());
            }
            let ym = format_year_month(&item.modified_at);
            (format!("Arsiv_{ym}"), 2, format!("Değiştirilme tarihi: {ym}"))
        }
        DesktopPatternId::SmartCategories => {
            if item.is_shortcut {
                let cat = item.detected_app_category.unwrap_or(AppCategoryId::Other);
                return match cat {
                    AppCategoryId::Dev => {
                        ("Gelistirme".into(), 1, "Geliştirme / IDE kısayolu".into())
                    }
                    AppCategoryId::Browsers | AppCategoryId::Communication => (
                        "Tarayici_ve_Iletisim".into(),
                        2,
                        "Tarayıcı veya iletişim uygulaması".into(),
                    ),
                    AppCategoryId::Games => {
                        ("Oyunlar".into(), 3, "Oyun veya oyun başlatıcısı".into())
                    }
                    AppCategoryId::Creative => (
                        "Medya_ve_Tasarim".into(),
                        5,
                        "Medya / tasarım uygulaması".into(),
                    ),
                    AppCategoryId::Productivity => (
                        "Belgeler".into(),
                        4,
                        "Ofis / verimlilik uygulaması".into(),
                    ),
                    _ => (
                        "Araclar_ve_Diger".into(),
                        7,
                        "Sistem veya yardımcı uygulama".into(),
                    ),
                };
            }
            let domain = categorize_file_extension(&item.extension);
            match domain {
                FileDomainCategory::KodVeVeri => (
                    "Gelistirme".into(),
                    1,
                    format!("Kod/veri dosyası (.{})", item.extension),
                ),
                FileDomainCategory::Belgeler | FileDomainCategory::EKitaplar => (
                    "Belgeler".into(),
                    4,
                    format!("Belge dosyası (.{})", item.extension),
                ),
                FileDomainCategory::Gorseller
                | FileDomainCategory::Videolar
                | FileDomainCategory::Ses
                | FileDomainCategory::TasarimVe3D => (
                    "Medya_ve_Tasarim".into(),
                    5,
                    format!("Medya/tasarım dosyası (.{})", item.extension),
                ),
                FileDomainCategory::Arsivler | FileDomainCategory::Kurulumlar => (
                    "Arsiv_ve_Kurulum".into(),
                    6,
                    format!("Arşiv/kurulum (.{})", item.extension),
                ),
                _ => (
                    "Araclar_ve_Diger".into(),
                    7,
                    if item.is_directory {
                        "Klasör".into()
                    } else {
                        "Diğer dosya".into()
                    },
                ),
            }
        }
    }
}

pub fn build_desktop_plan(
    items: &[DesktopItem],
    root_path: &str,
    pattern_id: DesktopPatternId,
    options: &OrganizePlanOptions,
) -> OrganizePlan {
    let known = known_desktop_bucket_names();
    let archive_re = Regex::new(r"(?i)^(masaustu_arsivi|arsiv)_\d{4}-\d{2}$").unwrap();

    let mut moves = Vec::new();
    let mut skipped = Vec::new();
    let mut bucket_map: BTreeMap<String, (usize, u64, Vec<String>)> = BTreeMap::new();

    for item in items {
        if item.is_public_desktop {
            skipped.push(SkippedEntry {
                name: item.name.clone(),
                full_path: item.full_path.clone(),
                reason: "Ortak Masaüstü (yönetici korumalı sistem kısayolu)".into(),
            });
            continue;
        }

        if item.is_directory {
            let norm_dir = strip_number_prefix(&item.name);
            if known.contains(norm_dir.as_str()) || archive_re.is_match(&item.name) {
                skipped.push(SkippedEntry {
                    name: item.name.clone(),
                    full_path: item.full_path.clone(),
                    reason: "Zaten düzenleme kategori klasörü".into(),
                });
                continue;
            }
            if !options.include_existing_folders {
                skipped.push(SkippedEntry {
                    name: item.name.clone(),
                    full_path: item.full_path.clone(),
                    reason: "Mevcut klasör korundu".into(),
                });
                continue;
            }
        }

        if item.is_shortcut && options.keep_shortcuts_loose {
            skipped.push(SkippedEntry {
                name: item.name.clone(),
                full_path: item.full_path.clone(),
                reason: "Kısayollar masaüstünde bırakıldı".into(),
            });
            continue;
        }

        let (bucket, order, reason) = classify_desktop_pattern_item(item, pattern_id);
        let use_prefix = options.prefix_numbers
            && pattern_id != DesktopPatternId::Chronological
            && !bucket.contains('\\')
            && !bucket.contains('/');
        let final_bucket = if use_prefix {
            format!("{order:02}_{bucket}")
        } else {
            bucket
        };

        let target_dir = Path::new(root_path).join(&final_bucket);
        let target_path = target_dir.join(&item.name);
        let display_bucket = final_bucket.replace('\\', "/");

        moves.push(PlannedMove {
            id: format!("mv-{}", moves.len() + 1),
            source_path: item.full_path.clone(),
            target_dir: target_dir.to_string_lossy().into_owned(),
            target_path: target_path.to_string_lossy().into_owned(),
            file_name: item.name.clone(),
            bucket: display_bucket.clone(),
            size_bytes: item.size_bytes,
            is_directory: item.is_directory,
            reason,
            enabled: true,
            collision_rename: None,
        });

        let entry = bucket_map
            .entry(display_bucket)
            .or_insert_with(|| (0, 0, Vec::new()));
        entry.0 += 1;
        entry.1 += item.size_bytes;
        entry.2.push(item.name.clone());
    }

    let buckets: Vec<BucketSummary> = bucket_map
        .into_iter()
        .map(|(name, (count, total_size_bytes, items))| BucketSummary {
            name,
            count,
            total_size_bytes,
            items,
        })
        .collect();

    let total_size_bytes = moves.iter().map(|m| m.size_bytes).sum();
    let total_files = moves.len();

    OrganizePlan {
        root_path: root_path.to_string(),
        pattern_id: pattern_id.as_str().to_string(),
        pattern_name: pattern_id.display_name().to_string(),
        moves,
        skipped,
        buckets,
        total_files,
        total_size_bytes,
    }
}
