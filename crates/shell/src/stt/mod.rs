//! Local speech-to-text.

mod audio;
pub mod commands;
pub mod download;
pub mod engine;
pub mod models;

pub use engine::Engine;
