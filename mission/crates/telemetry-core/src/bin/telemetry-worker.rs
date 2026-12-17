fn main() {
    if let Err(error) = telemetry_core::protocol::run_stdio() {
        eprintln!("clawcopter telemetry-worker: fatal I/O error: {error}");
        std::process::exit(1);
    }
}
