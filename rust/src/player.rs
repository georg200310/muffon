//! Audio: download a stream, decode it to PCM, and play it.

use anyhow::{anyhow, bail, Result};
use std::fs::File;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymphoniaError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub use crate::output::Pcm;

/// Download an audio stream into a temporary file.
pub fn download(url: &str, dest: &Path) -> Result<u64> {
  let agent = ureq::AgentBuilder::new()
    .timeout(Duration::from_secs(60))
    .build();

  let response = agent.get(url).call()?;

  let mut reader = response.into_reader();
  let mut file = File::create(dest)?;
  let copied = std::io::copy(&mut reader, &mut file)?;

  file.flush()?;

  if copied == 0 {
    bail!("the stream was empty");
  }

  Ok(copied)
}

/// Decode any supported file into 16-bit samples.
pub fn decode(src: &Path) -> Result<Pcm> {
  let file = File::open(src)?;

  let stream = MediaSourceStream::new(Box::new(file), Default::default());

  let mut hint = Hint::new();

  if let Some(extension) = src.extension().and_then(|value| value.to_str()) {
    hint.with_extension(extension);
  }

  let probed = symphonia::default::get_probe().format(
    &hint,
    stream,
    &FormatOptions {
      enable_gapless: true,
      ..Default::default()
    },
    &MetadataOptions::default(),
  )?;

  let mut format = probed.format;

  let track = format
    .default_track()
    .ok_or_else(|| anyhow!("the file has no audio track"))?;

  let track_id = track.id;
  let codec_params = track.codec_params.clone();

  if codec_params.codec == CODEC_TYPE_NULL {
    bail!("the codec is not supported");
  }

  let sample_rate = codec_params.sample_rate.unwrap_or(44_100);
  let channels = codec_params.channels.map(|value| value.count()).unwrap_or(2);

  let mut decoder =
    symphonia::default::get_codecs().make(&codec_params, &DecoderOptions::default())?;

  let mut samples: Vec<i16> = Vec::new();
  let mut buffer: Option<SampleBuffer<i16>> = None;
  let mut buffer_frames: u64 = 0;
  let mut decode_errors: u64 = 0;

  loop {
    let packet = match format.next_packet() {
      Ok(packet) => packet,
      Err(SymphoniaError::IoError(error)) if error.kind() == ErrorKind::UnexpectedEof => break,
      Err(SymphoniaError::ResetRequired) => break,
      Err(error) => return Err(error.into()),
    };

    if packet.track_id() != track_id {
      continue;
    }

    let audio = match decoder.decode(&packet) {
      Ok(audio) => audio,
      Err(SymphoniaError::DecodeError(_)) => {
        decode_errors += 1;

        continue;
      }
      Err(SymphoniaError::IoError(error)) if error.kind() == ErrorKind::UnexpectedEof => break,
      Err(error) => return Err(error.into()),
    };

    let audio_frames = audio.frames() as u64;

    if buffer.is_none() || audio_frames > buffer_frames {
      buffer = Some(SampleBuffer::<i16>::new(audio_frames, *audio.spec()));
      buffer_frames = audio_frames;
    }

    let buffer = buffer.as_mut().expect("buffer is set");

    buffer.copy_interleaved_ref(audio);

    samples.extend_from_slice(buffer.samples());
  }

  if decode_errors > 0 {
    eprintln!("warning: {decode_errors} damaged packets were skipped");
  }

  if samples.is_empty() {
    bail!("the file has no sound data");
  }

  Ok(Pcm {
    samples,
    sample_rate,
    channels: channels as u16,
  })
}

/// Write the samples into a WAV file, used when no sound library works.
pub fn write_wav(pcm: &Pcm, dest: &Path) -> Result<()> {
  let spec = hound::WavSpec {
    channels: pcm.channels,
    sample_rate: pcm.sample_rate,
    bits_per_sample: 16,
    sample_format: hound::SampleFormat::Int,
  };

  let mut writer = hound::WavWriter::create(dest, spec)?;

  for sample in &pcm.samples {
    writer.write_sample(*sample)?;
  }

  writer.finalize()?;

  Ok(())
}

/// Find an external program that can play a WAV file.
pub fn find_player() -> Option<(String, Vec<&'static str>)> {
  let candidates: [(&str, Vec<&str>); 5] = [
    ("ffplay", vec!["-nodisp", "-autoexit", "-loglevel", "quiet"]),
    ("mpv", vec!["--no-video", "--really-quiet"]),
    ("paplay", vec![]),
    ("aplay", vec!["-q"]),
    ("afplay", vec![]),
  ];

  for (program, args) in candidates {
    if is_in_path(program) {
      return Some((program.to_string(), args));
    }
  }

  None
}

fn is_in_path(program: &str) -> bool {
  let paths = std::env::var_os("PATH").unwrap_or_default();

  std::env::split_paths(&paths).any(|dir| dir.join(program).is_file())
}

/// Play the samples. First with a sound library, then with an external player.
pub fn play(pcm: &Pcm, keep: bool) -> Result<()> {
  match crate::output::play(pcm) {
    Ok(backend) => {
      println!("played with {backend}");

      return Ok(());
    }
    Err(error) => {
      eprintln!("note: {error}");
    }
  }

  let wave = temp_path("wav");

  write_wav(pcm, &wave)?;

  if keep {
    println!("file: {}", wave.display());
  }

  let (program, args) = find_player().ok_or_else(|| {
    anyhow!(
      "no sound library and no player program found; the file is {}",
      wave.display()
    )
  })?;

  let status = Command::new(&program).args(&args).arg(&wave).status()?;

  if !status.success() {
    bail!("{program} stopped with {status}");
  }

  println!("played with {program}");

  Ok(())
}

/// Temporary file path with the given extension.
pub fn temp_path(extension: &str) -> PathBuf {
  static COUNTER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

  let sequence = COUNTER.fetch_add(1, std::sync::atomic::Ordering::Relaxed);

  let unique = format!(
    "muffon-rs-{}-{}-{sequence}.{extension}",
    std::process::id(),
    std::time::SystemTime::now()
      .duration_since(std::time::UNIX_EPOCH)
      .map(|value| value.as_millis())
      .unwrap_or_default()
  );

  std::env::temp_dir().join(unique)
}

#[cfg(test)]
mod tests {
  use super::*;

  fn write_sine(path: &Path) {
    let spec = hound::WavSpec {
      channels: 1,
      sample_rate: 44_100,
      bits_per_sample: 16,
      sample_format: hound::SampleFormat::Int,
    };

    let mut writer = hound::WavWriter::create(path, spec).unwrap();

    for index in 0..4_410 {
      let value =
        ((index as f32 * 2.0 * std::f32::consts::PI * 440.0 / 44_100.0).sin() * 10_000.0) as i16;

      writer.write_sample(value).unwrap();
    }

    writer.finalize().unwrap();
  }

  #[test]
  fn decodes_a_wav_to_pcm() {
    let source = temp_path("wav");

    write_sine(&source);

    let pcm = decode(&source).unwrap();

    assert_eq!(pcm.sample_rate, 44_100);
    assert_eq!(pcm.channels, 1);
    assert_eq!(pcm.samples.len(), 4_410);

    let _ = std::fs::remove_file(source);
  }

  #[test]
  fn writes_and_reads_back() {
    let source = temp_path("wav");
    let target = temp_path("wav");

    write_sine(&source);

    let pcm = decode(&source).unwrap();

    write_wav(&pcm, &target).unwrap();

    let back = decode(&target).unwrap();

    assert_eq!(back.samples, pcm.samples);
    assert_eq!(back.sample_rate, pcm.sample_rate);

    let _ = std::fs::remove_file(source);
    let _ = std::fs::remove_file(target);
  }

  #[test]
  fn reports_a_broken_file() {
    let path = temp_path("mp3");

    std::fs::write(&path, b"not audio").unwrap();

    assert!(decode(&path).is_err());

    let _ = std::fs::remove_file(path);
  }
}
