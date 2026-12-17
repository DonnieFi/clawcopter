use std::collections::VecDeque;
use std::path::Path;

use anyhow::{Context, Result};
use image::imageops::FilterType;
use serde::Serialize;

use crate::model::FixtureModel;

const MIN_AREA_FRACTION: f32 = 0.0009;
const MAX_AREA_FRACTION: f32 = 0.20;
const MIN_FILL: f32 = 0.25;
const MIN_DETECTION_CONFIDENCE: f32 = 0.92;

// Global image-quality gates. These are intentionally separate from the
// detector so a poor view abstains rather than manufacturing changes.
const INSUFFICIENT_MEAN_LUMA: f32 = 0.06;
const INSUFFICIENT_CONTRAST: f32 = 0.03;
const INSUFFICIENT_SHARPNESS: f32 = 0.006;
const INSUFFICIENT_OCCLUDER_FRACTION: f32 = 0.28;

const DEGRADED_MEAN_LUMA: f32 = 0.085;
const DEGRADED_CONTRAST: f32 = 0.045;
const DEGRADED_SHARPNESS: f32 = 0.009;
const DEGRADED_OCCLUDER_FRACTION: f32 = 0.18;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Detection {
    pub class: String,
    /// Normalised [x, y, width, height] in 0..=1.
    pub bbox: [f32; 4],
    pub centroid: [f32; 2],
    pub area_fraction: f32,
    pub confidence: f32,
    pub partial: bool,
    pub occluder_contact: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QualityMetrics {
    pub mean_luma: f32,
    pub contrast: f32,
    pub sharpness: f32,
    pub occluder_fraction: f32,
    pub classified_fraction: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Quality {
    pub status: String,
    pub reasons: Vec<String>,
    pub metrics: QualityMetrics,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ObservationSummary {
    pub gifts: Vec<Detection>,
    pub gift_count: usize,
    /// "present" when at least one gift is visible, otherwise "absent".
    pub gift_visibility: String,
    pub quality: Quality,
}

#[derive(Debug, Clone)]
pub struct Observation {
    pub summary: ObservationSummary,
    pub width: usize,
    pub height: usize,
    pub occluder_mask: Vec<bool>,
}

impl Observation {
    pub fn gifts(&self) -> &[Detection] {
        &self.summary.gifts
    }

    /// Fraction of pixels inside a normalised bbox classified as occluder.
    pub fn occluder_coverage(&self, bbox: [f32; 4]) -> f32 {
        let x0 = ((bbox[0] * self.width as f32).floor() as isize).clamp(0, self.width as isize);
        let y0 = ((bbox[1] * self.height as f32).floor() as isize).clamp(0, self.height as isize);
        let x1 = (((bbox[0] + bbox[2]) * self.width as f32).ceil() as isize)
            .clamp(0, self.width as isize);
        let y1 = (((bbox[1] + bbox[3]) * self.height as f32).ceil() as isize)
            .clamp(0, self.height as isize);
        let mut total = 0usize;
        let mut occluded = 0usize;
        for y in y0..y1 {
            for x in x0..x1 {
                total += 1;
                if self.occluder_mask[y as usize * self.width + x as usize] {
                    occluded += 1;
                }
            }
        }
        if total == 0 {
            0.0
        } else {
            occluded as f32 / total as f32
        }
    }
}

pub fn detect_observation(model: &FixtureModel, image_path: &Path) -> Result<Observation> {
    let width = model.meta.width;
    let height = model.meta.height;
    let dynamic = image::open(image_path)
        .with_context(|| format!("opening image {}", image_path.display()))?
        .to_rgb8();
    let resized = if dynamic.dimensions() != (width as u32, height as u32) {
        image::imageops::resize(&dynamic, width as u32, height as u32, FilterType::Triangle)
    } else {
        dynamic
    };

    let n = width * height;
    let mut rgb = Vec::with_capacity(n * 3);
    let mut luma = Vec::with_capacity(n);
    for p in resized.pixels() {
        let r = p[0] as f32 / 255.0;
        let g = p[1] as f32 / 255.0;
        let b = p[2] as f32 / 255.0;
        rgb.extend_from_slice(&[r, g, b]);
        luma.push(0.2126 * r + 0.7152 * g + 0.0722 * b);
    }

    let leaf_scale = width.min(height) as f32;
    let mean_luma = luma.iter().sum::<f32>() / n as f32;
    let variance = luma
        .iter()
        .map(|v| (v - mean_luma) * (v - mean_luma))
        .sum::<f32>()
        / n as f32;
    let contrast = variance.sqrt();

    let mut sharp_sum = 0.0f32;
    let mut sharp_count = 0usize;
    for y in 0..height {
        for x in 0..width {
            let idx = y * width + x;
            if x + 1 < width {
                sharp_sum += (luma[idx] - luma[idx + 1]).abs();
                sharp_count += 1;
            }
            if y + 1 < height {
                sharp_sum += (luma[idx] - luma[idx + width]).abs();
                sharp_count += 1;
            }
        }
    }
    // Normalise edges across a fixed reference width so the gate is
    // resolution-independent for resized inputs.
    let sharpness = if sharp_count == 0 {
        0.0
    } else {
        (sharp_sum / sharp_count as f32) * (160.0 / leaf_scale.max(1.0))
    };

    let scores = model.infer(&rgb)?;
    let class_count = model.meta.classes.len();
    let mut labels = vec![-1i32; n];
    let mut occluder_mask = vec![false; n];
    let mut classified = 0usize;
    for i in 0..n {
        let row = &scores[i * class_count..(i + 1) * class_count];
        let mut best_idx = 0usize;
        let mut best_score = f32::MIN;
        for (c, &score) in row.iter().enumerate() {
            if score > best_score {
                best_score = score;
                best_idx = c;
            }
        }
        let class = &model.meta.classes[best_idx];
        if best_score >= model.meta.score_threshold {
            classified += 1;
        }
        if class.kind == "gift" && best_score >= model.meta.score_threshold {
            labels[i] = best_idx as i32;
        } else if class.kind == "occluder" && best_score >= model.meta.occluder_threshold {
            occluder_mask[i] = true;
        }
    }

    // Remove isolated occluder specks from pixel noise; a real occluder is a
    // contiguous region, while single misclassified boundary pixels are not.
    occluder_mask = denoise_occluder_mask(&occluder_mask, width, height);
    let occluder_fraction = occluder_mask.iter().filter(|&&v| v).count() as f32 / n as f32;
    let classified_fraction = classified as f32 / n as f32;
    let quality = evaluate_quality(
        mean_luma,
        contrast,
        sharpness,
        occluder_fraction,
        classified_fraction,
    );

    let mut visited = vec![false; n];
    let mut gifts = Vec::new();
    let min_area_px = (MIN_AREA_FRACTION * n as f32).ceil().max(1.0) as usize;
    let max_area_px = (MAX_AREA_FRACTION * n as f32) as usize;

    for start in 0..n {
        if visited[start] || labels[start] < 0 {
            continue;
        }
        let class_idx = labels[start] as usize;
        let mut queue = VecDeque::new();
        let mut pixels: Vec<usize> = Vec::new();
        let mut score_sum = 0.0f32;
        visited[start] = true;
        queue.push_back(start);
        while let Some(idx) = queue.pop_front() {
            pixels.push(idx);
            score_sum += scores[idx * class_count + class_idx];
            let x = (idx % width) as isize;
            let y = (idx / width) as isize;
            for dy in -1isize..=1 {
                for dx in -1isize..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let nx = x + dx;
                    let ny = y + dy;
                    if nx < 0 || ny < 0 || nx >= width as isize || ny >= height as isize {
                        continue;
                    }
                    let nidx = ny as usize * width + nx as usize;
                    if !visited[nidx] && labels[nidx] == class_idx as i32 {
                        visited[nidx] = true;
                        queue.push_back(nidx);
                    }
                }
            }
        }

        let area = pixels.len();
        if area < min_area_px || area > max_area_px {
            continue;
        }
        let mut min_x = width;
        let mut min_y = height;
        let mut max_x = 0usize;
        let mut max_y = 0usize;
        let mut sum_x = 0.0f32;
        let mut sum_y = 0.0f32;
        let mut contact_edges = 0usize;
        let mut perimeter_edges = 0usize;
        for &idx in &pixels {
            let x = idx % width;
            let y = idx / width;
            min_x = min_x.min(x);
            min_y = min_y.min(y);
            max_x = max_x.max(x);
            max_y = max_y.max(y);
            sum_x += x as f32 + 0.5;
            sum_y += y as f32 + 0.5;
            let neighbors = [
                (x.wrapping_sub(1), y, x > 0),
                (x + 1, y, x + 1 < width),
                (x, y.wrapping_sub(1), y > 0),
                (x, y + 1, y + 1 < height),
            ];
            for (nx, ny, valid) in neighbors {
                if !valid {
                    continue;
                }
                let nidx = ny * width + nx;
                if labels[nidx] != class_idx as i32 {
                    perimeter_edges += 1;
                    if occluder_mask[nidx] {
                        contact_edges += 1;
                    }
                }
            }
        }
        let bbox_w = max_x + 1 - min_x;
        let bbox_h = max_y + 1 - min_y;
        let fill = area as f32 / (bbox_w * bbox_h) as f32;
        if fill < MIN_FILL {
            continue;
        }
        let confidence = score_sum / area as f32;
        if confidence < MIN_DETECTION_CONFIDENCE {
            continue;
        }
        let occluder_contact = if perimeter_edges == 0 {
            0.0
        } else {
            contact_edges as f32 / perimeter_edges as f32
        };
        let partial = contact_edges >= 4 && occluder_contact >= 0.10;

        gifts.push(Detection {
            class: model.meta.classes[class_idx].name.clone(),
            bbox: [
                min_x as f32 / width as f32,
                min_y as f32 / height as f32,
                bbox_w as f32 / width as f32,
                bbox_h as f32 / height as f32,
            ],
            centroid: [
                sum_x / area as f32 / width as f32,
                sum_y / area as f32 / height as f32,
            ],
            area_fraction: area as f32 / n as f32,
            confidence,
            partial,
            occluder_contact,
        });
    }

    // Stable order helps reports and tests stay deterministic.
    gifts.sort_by(|a, b| {
        a.centroid[0]
            .partial_cmp(&b.centroid[0])
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(
                a.centroid[1]
                    .partial_cmp(&b.centroid[1])
                    .unwrap_or(std::cmp::Ordering::Equal),
            )
    });

    let gift_count = gifts.len();
    let gift_visibility = if gift_count == 0 { "absent" } else { "present" }.to_string();
    Ok(Observation {
        summary: ObservationSummary {
            gifts,
            gift_count,
            gift_visibility,
            quality,
        },
        width,
        height,
        occluder_mask,
    })
}

fn denoise_occluder_mask(mask: &[bool], width: usize, height: usize) -> Vec<bool> {
    let n = width * height;
    let min_area = ((0.0005 * n as f32).ceil() as usize).max(8);
    let mut visited = vec![false; n];
    let mut cleaned = vec![false; n];
    let mut queue = VecDeque::new();
    let mut component = Vec::new();
    for start in 0..n {
        if !mask[start] || visited[start] {
            continue;
        }
        component.clear();
        visited[start] = true;
        queue.push_back(start);
        while let Some(idx) = queue.pop_front() {
            component.push(idx);
            let x = (idx % width) as isize;
            let y = (idx / width) as isize;
            for dy in -1isize..=1 {
                for dx in -1isize..=1 {
                    if dx == 0 && dy == 0 {
                        continue;
                    }
                    let nx = x + dx;
                    let ny = y + dy;
                    if nx < 0 || ny < 0 || nx >= width as isize || ny >= height as isize {
                        continue;
                    }
                    let nidx = ny as usize * width + nx as usize;
                    if mask[nidx] && !visited[nidx] {
                        visited[nidx] = true;
                        queue.push_back(nidx);
                    }
                }
            }
        }
        if component.len() >= min_area {
            for &idx in &component {
                cleaned[idx] = true;
            }
        }
    }
    cleaned
}

fn evaluate_quality(
    mean_luma: f32,
    contrast: f32,
    sharpness: f32,
    occluder_fraction: f32,
    classified_fraction: f32,
) -> Quality {
    let mut reasons = Vec::new();
    if mean_luma < INSUFFICIENT_MEAN_LUMA {
        reasons.push("image_too_dark".to_string());
    }
    if contrast < INSUFFICIENT_CONTRAST {
        reasons.push("insufficient_contrast".to_string());
    }
    if sharpness < INSUFFICIENT_SHARPNESS {
        reasons.push("image_too_blurry".to_string());
    }
    if occluder_fraction > INSUFFICIENT_OCCLUDER_FRACTION {
        reasons.push("heavy_occlusion".to_string());
    }
    // `classified_fraction` is reported for diagnostics; an empty tree has
    // zero gifts, so it is not by itself evidence of an unusable image.
    let _ = classified_fraction;

    let status = if !reasons.is_empty() {
        "insufficient_evidence".to_string()
    } else {
        let mut degraded_reasons = Vec::new();
        if mean_luma < DEGRADED_MEAN_LUMA {
            degraded_reasons.push("low_light".to_string());
        }
        if contrast < DEGRADED_CONTRAST {
            degraded_reasons.push("low_contrast".to_string());
        }
        if sharpness < DEGRADED_SHARPNESS {
            degraded_reasons.push("slightly_blurry".to_string());
        }
        if occluder_fraction > DEGRADED_OCCLUDER_FRACTION {
            degraded_reasons.push("partial_view_occlusion".to_string());
        }
        if degraded_reasons.is_empty() {
            "good".to_string()
        } else {
            reasons = degraded_reasons;
            "degraded".to_string()
        }
    };

    Quality {
        status,
        reasons,
        metrics: QualityMetrics {
            mean_luma,
            contrast,
            sharpness,
            occluder_fraction,
            classified_fraction,
        },
    }
}
