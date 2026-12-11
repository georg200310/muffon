//! muffon-rs: a Rust rewrite of the muffon client.
//!
//! Commands:
//!   muffon-rs top [--country XX] [--limit N]
//!   muffon-rs search <query> [--limit N]
//!   muffon-rs play <number> [--keep]
//!   muffon-rs play-url <url> [--keep]

mod api;
mod model;
mod output;
mod player;

use anyhow::{anyhow, bail, Result};
use model::Track;
use std::path::PathBuf;

fn main() {
  if let Err(error) = run() {
    eprintln!("error: {error}");

    std::process::exit(1);
  }
}

fn run() -> Result<()> {
  let args: Vec<String> = std::env::args().skip(1).collect();

  let command = args
    .first()
    .map(String::as_str)
    .unwrap_or("help");

  match command {
    "top" => {
      let limit = flag_number(&args, "--limit", 20);
      let country = flag_value(&args, "--country");

      top(country.as_deref(), limit)
    }
    "search" => {
      let query = args
        .get(1)
        .filter(|value| !value.starts_with("--"))
        .ok_or_else(|| anyhow!("search needs a query"))?;

      let limit = flag_number(&args, "--limit", 20);

      search(query, limit)
    }
    "play" => {
      let target = args
        .get(1)
        .ok_or_else(|| anyhow!("play needs a number or a URL"))?;

      play(target, args.iter().any(|value| value == "--keep"))
    }
    "play-url" => {
      let url = args
        .get(1)
        .ok_or_else(|| anyhow!("play-url needs a URL"))?;

      play_url(url, args.iter().any(|value| value == "--keep"))
    }
    "--version" | "-V" => {
      println!("muffon-rs {}", api::VERSION);

      Ok(())
    }
    _ => {
      print_help();

      Ok(())
    }
  }
}

fn top(country: Option<&str>, limit: u32) -> Result<()> {
  let client = api::Client::new();

  let value = client.top_tracks(country, 1, limit)?;

  let tracks = Track::list_from(&value, "tracks");

  if tracks.is_empty() {
    bail!("the server returned no tracks");
  }

  save_last(&tracks)?;
  print_tracks(&tracks);

  Ok(())
}

fn search(query: &str, limit: u32) -> Result<()> {
  let client = api::Client::new();

  let value = client.search_tracks(query, 1, limit)?;

  let tracks = Track::list_from(&value, "tracks");

  if tracks.is_empty() {
    bail!("the server returned no tracks");
  }

  save_last(&tracks)?;
  print_tracks(&tracks);

  Ok(())
}

fn play(target: &str, keep: bool) -> Result<()> {
  if target.starts_with("http") {
    return play_url(target, keep);
  }

  let index: usize = target
    .parse()
    .map_err(|_| anyhow!("'{target}' is not a number and not a URL"))?;

  let tracks = load_last()?;

  let track = tracks
    .get(index.saturating_sub(1))
    .ok_or_else(|| anyhow!("there is no track number {index}; run a list first"))?;

  let link = match track.audio_link.clone() {
    Some(link) => link,
    None => {
      let client = api::Client::new();

      let value = client.track_with_audio(&track.source, &track.artist, &track.title)?;

      let track_value = value
        .get("data")
        .and_then(|value| value.get("track"))
        .or_else(|| value.get("track"))
        .ok_or_else(|| anyhow!("the server sent no track"))?;

      Track::from_value(track_value)
        .and_then(|track| track.audio_link)
        .ok_or_else(|| anyhow!("this track has no audio"))?
    }
  };

  println!("playing {} — {}", track.artist, track.title);

  play_url(&link, keep)
}

fn play_url(url: &str, keep: bool) -> Result<()> {
  let source = player::temp_path("audio");

  println!("downloading...");

  let size = player::download(url, &source)?;

  println!("downloaded {:.1} MB", size as f64 / 1_048_576.0);

  let pcm = player::decode(&source)?;

  println!(
    "decoded {:.1} s, {} Hz, {} channel(s), {} samples",
    output::duration(&pcm),
    pcm.sample_rate,
    pcm.channels,
    pcm.samples.len()
  );

  let result = player::play(&pcm, keep);

  if !keep {
    let _ = std::fs::remove_file(&source);
  }

  result
}

fn print_tracks(tracks: &[Track]) {
  for (index, track) in tracks.iter().enumerate() {
    let duration = track
      .duration
      .map(|value| format!(" [{}:{:02}]", value / 60, value % 60))
      .unwrap_or_default();

    println!("{:>3}. {}{duration}", index + 1, track.label());
  }

  println!("\nplay one with: muffon-rs play <number>");
}

fn cache_dir() -> PathBuf {
  let base = std::env::var_os("XDG_CACHE_HOME")
    .map(PathBuf::from)
    .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".cache")))
    .unwrap_or_else(std::env::temp_dir);

  base.join("muffon-rs")
}

fn state_path() -> PathBuf {
  cache_dir().join("last.json")
}

fn save_last(tracks: &[Track]) -> Result<()> {
  let items: Vec<serde_json::Value> = tracks
    .iter()
    .map(|track| {
      serde_json::json!({
        "title": track.title,
        "artist": { "name": track.artist },
        "album": track.album,
        "image": track.image,
        "duration": track.duration,
        "source": { "name": track.source, "id": track.source_id },
        "audio": { "present": track.audio_link.is_some(), "link": track.audio_link }
      })
    })
    .collect();

  std::fs::create_dir_all(cache_dir())?;
  std::fs::write(state_path(), serde_json::to_vec(&items)?)?;

  Ok(())
}

fn load_last() -> Result<Vec<Track>> {
  let text = std::fs::read_to_string(state_path())
    .map_err(|_| anyhow!("no list yet; run 'muffon-rs top' or 'muffon-rs search ...' first"))?;

  let value: serde_json::Value = serde_json::from_str(&text)?;

  Ok(Track::list_from(&serde_json::json!({ "tracks": value }), "tracks"))
}

fn flag_value(args: &[String], name: &str) -> Option<String> {
  args
    .iter()
    .position(|value| value == name)
    .and_then(|index| args.get(index + 1).cloned())
}

fn flag_number(args: &[String], name: &str, default: u32) -> u32 {
  flag_value(args, name)
    .and_then(|value| value.parse().ok())
    .unwrap_or(default)
}

fn print_help() {
  println!(
    "muffon-rs {}\n\
     \n\
     usage:\n\
     \x20 muffon-rs top [--country XX] [--limit N]\n\
     \x20 muffon-rs search <query> [--limit N]\n\
     \x20 muffon-rs play <number> [--keep]\n\
     \x20 muffon-rs play-url <url> [--keep]",
    api::VERSION
  );
}
