use std::path::PathBuf;

use anyhow::Result;
use clap::{Parser, Subcommand};
use clawcopter_vision::{
    compare_observations, detect_observation, report::InspectionReport, FixtureModel,
};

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
        } => {
            let loaded = FixtureModel::load(&model)?;
            let before_obs = detect_observation(&loaded, &before)?;
            let after_obs = detect_observation(&loaded, &after)?;
            let comparison = compare_observations(&before_obs, &after_obs);
            let report = InspectionReport::new(&loaded.meta, comparison);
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
