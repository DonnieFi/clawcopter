use std::path::Path;

use anyhow::{bail, Context, Result};
use serde::Deserialize;
use tract_onnx::prelude::*;

/// Whether a caller is asking for photographic evidence or explicitly testing
/// the synthetic fixture domain.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EvaluationMode {
    /// Real observation path. A model marked `generatedFixture` may not be
    /// used in this mode.
    Photographic,
    /// Explicit fixture mode. Output must be labelled as synthetic evidence.
    Fixture,
}

/// Refuse to let a generated fixture model emit a photographic claim unless
/// the caller explicitly selected fixture mode.
pub fn ensure_mode_allows_model(meta: &ModelMeta, mode: EvaluationMode) -> Result<()> {
    if meta.generated_fixture && mode != EvaluationMode::Fixture {
        bail!(
            "model {} declares generatedFixture=true; refusing to emit a photographic claim \
             without explicit fixture mode",
            meta.model
        );
    }
    Ok(())
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassMeta {
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelMeta {
    pub model: String,
    #[serde(default)]
    pub generated_fixture: bool,
    pub description: String,
    pub weight_origin: String,
    pub input_name: String,
    pub output_name: String,
    pub input_shape: Vec<usize>,
    pub width: usize,
    pub height: usize,
    pub score_type: String,
    pub score_threshold: f32,
    pub occluder_threshold: f32,
    pub classes: Vec<ClassMeta>,
}

pub struct FixtureModel {
    pub meta: ModelMeta,
    plan: Box<dyn Runnable>,
}

impl FixtureModel {
    /// Load a model and its JSON metadata sidecar.
    ///
    /// The sidecar carries label names/kinds and preprocessing dimensions. It
    /// contains no expected boxes or fixture answers.
    pub fn load(model_path: &Path) -> Result<Self> {
        let meta_path = model_path.with_extension("json");
        let meta_text = std::fs::read_to_string(&meta_path)
            .with_context(|| format!("reading model metadata {}", meta_path.display()))?;
        let meta: ModelMeta = serde_json::from_str(&meta_text)
            .with_context(|| format!("parsing model metadata {}", meta_path.display()))?;

        let n_pixels = meta.width * meta.height;
        if meta.input_shape != vec![n_pixels, 3] {
            anyhow::bail!(
                "model metadata inputShape {:?} does not match width*height x 3 ({}, 3)",
                meta.input_shape,
                n_pixels
            );
        }

        let plan = tract_onnx::onnx()
            .model_for_path(model_path)
            .with_context(|| format!("loading ONNX model {}", model_path.display()))?
            .with_input_fact(
                0,
                InferenceFact::dt_shape(f32::datum_type(), tvec!(n_pixels as i64, 3i64)),
            )?
            .into_optimized()?
            .into_runnable()?;

        Ok(Self {
            meta,
            plan: Box::new(plan),
        })
    }

    /// Run per-pixel class similarity inference. Input is flattened RGB in
    /// 0..=1 with shape [width*height, 3]; output is row-major [N, classes].
    pub fn infer(&self, rgb: &[f32]) -> Result<Vec<f32>> {
        let n_pixels = self.meta.width * self.meta.height;
        if rgb.len() != n_pixels * 3 {
            anyhow::bail!("expected {} RGB values, got {}", n_pixels * 3, rgb.len());
        }

        let input = tract_ndarray::Array2::from_shape_vec((n_pixels, 3), rgb.to_vec())
            .context("building model input tensor")?;
        let input: Tensor = input.into();
        let outputs = self.plan.run(tvec!(input.into()))?;
        let view = outputs[0]
            .to_plain_array_view::<f32>()
            .context("reading model output tensor")?;

        let expected = n_pixels * self.meta.classes.len();
        if view.len() != expected {
            anyhow::bail!(
                "model output has {} values, expected {}",
                view.len(),
                expected
            );
        }
        Ok(view.iter().copied().collect())
    }
}

pub fn class_kind(meta: &ModelMeta, class_index: usize) -> &str {
    meta.classes
        .get(class_index)
        .map(|c| c.kind.as_str())
        .unwrap_or("unknown")
}
