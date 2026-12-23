use serde::{Deserialize, Serialize};

/// CSS-pixel bounding box of an overlay group window (mirrors `DesktopGroupRect` in `shared/types.ts`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopGroupRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub radius: Option<f64>,
}

/// Physical-pixel rounded rectangle ready for Win32 `CreateRoundRectRgn` / `CreateRectRgn`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhysicalRegionRect {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub radius: i32,
}

/// Converts CSS-pixel group bounding boxes into DPI-scaled physical-pixel region rectangles.
/// Mirrors `formatRegionCommand` semantics in `electron/services/desktopWindowBridge.ts`.
pub fn scale_group_rects_to_physical(
    rects: &[DesktopGroupRect],
    scale_factor: f64,
) -> Vec<PhysicalRegionRect> {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };

    rects
        .iter()
        .filter(|r| {
            r.x.is_finite()
                && r.y.is_finite()
                && r.width.is_finite()
                && r.height.is_finite()
                && r.width > 0.0
                && r.height > 0.0
        })
        .map(|r| {
            let x = (r.x * scale).round().max(0.0) as i32;
            let y = (r.y * scale).round().max(0.0) as i32;
            let width = (r.width * scale).round().max(1.0) as i32;
            let height = (r.height * scale).round().max(1.0) as i32;
            let raw_radius = r.radius.filter(|v| v.is_finite()).unwrap_or(14.0);
            let max_radius = (width.min(height) / 2).max(0);
            let radius = ((raw_radius * scale).round().max(0.0) as i32).min(max_radius);
            PhysicalRegionRect {
                x,
                y,
                width,
                height,
                radius,
            }
        })
        .collect()
}

/// Single icon entry read from Windows Explorer `IFolderView2`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveDesktopIconCoord {
    pub index: i32,
    pub name: String,
    pub parsing_path: String,
    pub x: i32,
    pub y: i32,
}

/// Snapshot of desktop metrics and icon positions from Explorer `IFolderView2`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopViewSnapshot {
    pub screen_width: i32,
    pub screen_height: i32,
    pub work_x: i32,
    pub work_y: i32,
    pub work_width: i32,
    pub work_height: i32,
    pub dpi: u32,
    pub spacing_x: i32,
    pub spacing_y: i32,
    pub folder_flags: u32,
    pub wallpaper_path: String,
    pub icons: Vec<LiveDesktopIconCoord>,
}

/// Desired target coordinate for a single desktop icon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionIconTarget {
    pub parsing_path: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
}

/// Outcome of positioning desktop icons via `IFolderView2::SelectAndPositionItems`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PositionIconsResult {
    pub positioned: usize,
    pub unplaced: Vec<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_rects_at_100_125_150_dpi() {
        let input = vec![DesktopGroupRect {
            x: 100.0,
            y: 40.0,
            width: 300.0,
            height: 200.0,
            radius: Some(14.0),
        }];

        let s100 = scale_group_rects_to_physical(&input, 1.0);
        assert_eq!(
            s100,
            vec![PhysicalRegionRect {
                x: 100,
                y: 40,
                width: 300,
                height: 200,
                radius: 14,
            }]
        );

        let s125 = scale_group_rects_to_physical(&input, 1.25);
        assert_eq!(
            s125,
            vec![PhysicalRegionRect {
                x: 125,
                y: 50,
                width: 375,
                height: 250,
                radius: 18,
            }]
        );

        let s150 = scale_group_rects_to_physical(&input, 1.5);
        assert_eq!(
            s150,
            vec![PhysicalRegionRect {
                x: 150,
                y: 60,
                width: 450,
                height: 300,
                radius: 21,
            }]
        );
    }

    #[test]
    fn filters_empty_and_clamps_invalid_values() {
        let input = vec![
            DesktopGroupRect {
                x: -12.0,
                y: 10.0,
                width: 20.0,
                height: 16.0,
                radius: Some(50.0),
            },
            DesktopGroupRect {
                x: 0.0,
                y: 0.0,
                width: 0.0,
                height: 100.0,
                radius: Some(10.0),
            },
            DesktopGroupRect {
                x: f64::NAN,
                y: 10.0,
                width: 100.0,
                height: 100.0,
                radius: None,
            },
        ];

        let result = scale_group_rects_to_physical(&input, -2.0);
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].x, 0);
        assert_eq!(result[0].y, 10);
        assert_eq!(result[0].width, 20);
        assert_eq!(result[0].height, 16);
        assert_eq!(result[0].radius, 8);
    }
}
