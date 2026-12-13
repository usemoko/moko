// Ported from hex (https://github.com/anomalyco/hex), MIT License,
// Copyright (c) 2026 Christopher Langton.

use std::ops::Range;

pub const SAMPLE_RATE: usize = 16_000;

const MINIMUM_SAMPLES: usize = SAMPLE_RATE * 3 / 2;

pub fn pad_to_minimum(samples: &mut Vec<f32>) {
    samples.resize(samples.len().max(MINIMUM_SAMPLES), 0.0);
}

/// The longest clip, in samples, to hand the model in one run. Whisper decodes
/// 30 s windows; given more, it fills the near-silent remainder with invented
/// text. `None` means the whole clip goes in one run.
pub fn window_samples(architecture: &str, max_audio_ms: i64) -> Option<usize> {
    let limit_ms = match (architecture, max_audio_ms) {
        ("whisper", limit) if limit > 0 => limit.min(30_000),
        ("whisper", _) => 30_000,
        (_, limit) => limit,
    };
    usize::try_from(limit_ms)
        .ok()
        .filter(|&ms| ms > 0)
        .map(|ms| ms * (SAMPLE_RATE / 1_000))
}

/// Reads the webview's `Float32Array` bytes (little-endian) back into samples.
pub fn pcm_from_le_bytes(bytes: &[u8]) -> Result<Vec<f32>, String> {
    if !bytes.len().is_multiple_of(4) {
        return Err(format!(
            "audio is {} bytes, not a whole number of 32-bit samples",
            bytes.len()
        ));
    }
    Ok(bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|&sample| f32::from_le_bytes(sample))
        .collect())
}

const QUIET_SPAN_SAMPLES: usize = SAMPLE_RATE / 10;
const QUIET_SEARCH_SAMPLES: usize = 5 * SAMPLE_RATE;

/// Splits a clip into consecutive ranges of at most `max_samples`, cutting each
/// window at the middle of the quietest 100 ms in its last five seconds, so a
/// cut rarely lands mid-word. Every sample is covered exactly once.
pub fn chunk_ranges(samples: &[f32], max_samples: usize) -> Vec<Range<usize>> {
    let max_samples = max_samples.max(1);
    let mut ranges = Vec::new();
    let mut start = 0;
    while start < samples.len() {
        if samples.len() - start <= max_samples {
            ranges.push(start..samples.len());
            break;
        }
        let cut = start + quiet_cut(&samples[start..], max_samples);
        ranges.push(start..cut);
        start = cut;
    }
    ranges
}

fn quiet_cut(samples: &[f32], max_samples: usize) -> usize {
    let search = QUIET_SEARCH_SAMPLES.min(max_samples / 2).max(1);
    let span = QUIET_SPAN_SAMPLES.min(search);
    let window = &samples[max_samples - search..max_samples];
    (max_samples - search + quietest_span(window, span)).max(1)
}

/// The midpoint of the quietest `span` samples, the latest one on a tie.
fn quietest_span(samples: &[f32], span: usize) -> usize {
    let energy = |sample: f32| f64::from(sample) * f64::from(sample);
    let mut current: f64 = samples[..span].iter().copied().map(energy).sum();
    let mut quietest = current;
    let mut quietest_start = 0;
    for next in 1..=samples.len() - span {
        current += energy(samples[next + span - 1]) - energy(samples[next - 1]);
        if current <= quietest {
            quietest = current;
            quietest_start = next;
        }
    }
    quietest_start + span / 2
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn short_clips_are_padded_to_one_and_a_half_seconds_of_trailing_silence() {
        let mut clip = vec![0.5; 8_000];
        pad_to_minimum(&mut clip);
        assert_eq!(clip.len(), 24_000);
        assert!(clip[..8_000].iter().all(|&s| s == 0.5));
        assert!(clip[8_000..].iter().all(|&s| s == 0.0));

        let mut long = vec![0.5; 30_000];
        pad_to_minimum(&mut long);
        assert_eq!(long.len(), 30_000);
    }

    #[test]
    fn whisper_windows_are_capped_at_thirty_seconds() {
        assert_eq!(window_samples("whisper", 0), Some(480_000));
        assert_eq!(window_samples("whisper", 60_000), Some(480_000));
        assert_eq!(window_samples("whisper", 10_000), Some(160_000));
    }

    #[test]
    fn other_models_use_their_own_limit_or_none() {
        assert_eq!(window_samples("parakeet", 60_000), Some(960_000));
        assert_eq!(window_samples("parakeet", 0), None);
    }

    #[test]
    fn pcm_is_read_from_little_endian_f32_bytes() {
        let bytes: Vec<u8> = [1.0f32, -0.5, 0.25]
            .iter()
            .flat_map(|s| s.to_le_bytes())
            .collect();
        assert_eq!(pcm_from_le_bytes(&bytes), Ok(vec![1.0, -0.5, 0.25]));
    }

    #[test]
    fn pcm_bytes_that_are_not_whole_samples_are_rejected() {
        assert!(pcm_from_le_bytes(&[0, 0, 128]).is_err());
    }

    fn loud(seconds: f32) -> Vec<f32> {
        (0..(seconds * SAMPLE_RATE as f32) as usize)
            .map(|i| if i % 2 == 0 { 0.5 } else { -0.5 })
            .collect()
    }

    #[test]
    fn clips_within_the_window_are_one_chunk() {
        assert_eq!(chunk_ranges(&loud(10.0), 480_000), vec![0..160_000]);
    }

    #[test]
    fn long_clips_are_cut_in_the_quiet_near_the_end_of_each_window() {
        let mut clip = loud(27.0);
        clip.extend(vec![0.0; 16_000]);
        clip.extend(loud(42.0));

        let ranges = chunk_ranges(&clip, 480_000);

        let first_cut = ranges[0].end;
        assert!(
            (27 * 16_000..28 * 16_000).contains(&first_cut),
            "cut at {first_cut}"
        );
        assert_eq!(ranges.first().unwrap().start, 0);
        assert_eq!(ranges.last().unwrap().end, clip.len());
        for pair in ranges.windows(2) {
            assert_eq!(pair[0].end, pair[1].start);
        }
        assert!(ranges.iter().all(|r| !r.is_empty() && r.len() <= 480_000));
    }
}
