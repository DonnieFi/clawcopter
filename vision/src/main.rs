use std::path::PathBuf;

use anyhow::Result;
use clap::{Parser, Subcommand};
use clawcopter_vision::{evaluate_ordered_images, EvaluationMode};

#[derive(Parser)]
#[command(
    name = "clawcopter-vision",
    about = "Local gift-inspection comparison pipeline"
)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Compare two observation images and print an inspection report.
    Inspect {
        /// Earlier observation image (PNG/JPEG/PPM).
        #[arg(long)]
        before: PathBuf,
        /// Later observation image (PNG/JPEG/PPM).
        #[arg(long)]
        after: PathBuf,
        /// ONNX model path; expects a JSON metadata sidecar beside it.
        #[arg(long)]
        model: PathBuf,
        /// Emit compact JSON (always JSON; flag kept explicit for callers).
        #[arg(long)]
        json: bool,
        /// Explicitly evaluate synthetic fixture images. Required for a model
        /// whose metadata declares generatedFixture=true.
        #[arg(long)]
        fixture_mode: bool,
    },
}

fn main() -> Result<()> {
    let cli = Cli::parse();
    match cli.command {
        Command::Inspect {
            before,
            after,
            model,
            json,
            fixture_mode,
        } => {
            let mode = if fixture_mode {
                EvaluationMode::Fixture
            } else {
                EvaluationMode::Photographic
            };
            let report = evaluate_ordered_images(&model, [&before, &after], mode)?;
            let text = if json {
                serde_json::to_string(&report)?
            } else {
                serde_json::to_string_pretty(&report)?
            };
            println!("{text}");
        }
    }
    Ok(())
}
