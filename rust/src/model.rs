//! Track data. The server sends JSON, so the reader stays tolerant:
//! it takes the first non-empty value it finds for each field.

use serde_json::Value;

#[derive(Debug, Clone, Default)]
pub struct Track {
  pub title: String,
  pub artist: String,
  pub album: Option<String>,
  pub image: Option<String>,
  pub duration: Option<u64>,
  pub source: String,
  pub source_id: String,
  pub audio_link: Option<String>,
}

impl Track {
  pub fn from_value(value: &Value) -> Option<Self> {
    let title = text(value, &["title", "name"])?;

    let artist = value
      .get("artist")
      .and_then(|v| text(v, &["name", "title"]))
      .or_else(|| {
        value
          .get("artists")
          .and_then(|v| v.as_array())
          .and_then(|items| items.first())
          .and_then(|v| text(v, &["name", "title"]))
      })
      .unwrap_or_default();

    let album = value
      .get("album")
      .and_then(|v| text(v, &["title", "name"]));

    let image = match value.get("image") {
      Some(Value::String(text)) => non_empty(text),
      Some(Value::Object(_)) => value
        .get("image")
        .and_then(|v| text(v, &["extrasmall", "small", "medium", "large", "original", "link"])),
      _ => None,
    };

    let duration = value
      .get("duration")
      .and_then(|v| v.as_u64())
      .filter(|v| *v > 0);

    let source_data = value.get("source");

    let source = source_data
      .and_then(|v| text(v, &["name"]))
      .unwrap_or_else(|| "lastfm".to_string());

    let source_id = source_data
      .and_then(|v| text(v, &["id"]))
      .unwrap_or_default();

    let audio_link = value
      .get("audio")
      .and_then(|audio| {
        let present = audio
          .get("present")
          .and_then(|v| v.as_bool())
          .unwrap_or(true);

        if present {
          text(audio, &["link"])
        } else {
          None
        }
      });

    Some(Self {
      title,
      artist,
      album,
      image,
      duration,
      source,
      source_id,
      audio_link,
    })
  }

  /// Read a list of tracks from `container[key]`, or from `container[wrapper][key]`.
  pub fn list_from(value: &Value, key: &str) -> Vec<Self> {
    let items = value
      .get(key)
      .and_then(|v| v.as_array())
      .or_else(|| {
        value
          .get("data")
          .and_then(|data| data.get(key))
          .and_then(|v| v.as_array())
      })
      .cloned()
      .unwrap_or_default();

    items.iter().filter_map(Self::from_value).collect()
  }

  pub fn label(&self) -> String {
    if self.artist.is_empty() {
      self.title.clone()
    } else {
      format!("{} — {}", self.artist, self.title)
    }
  }
}

fn non_empty(value: &str) -> Option<String> {
  if value.trim().is_empty() {
    None
  } else {
    Some(value.to_string())
  }
}

fn text(value: &Value, keys: &[&str]) -> Option<String> {
  keys
    .iter()
    .filter_map(|key| value.get(*key))
    .filter_map(|value| value.as_str())
    .filter_map(non_empty)
    .next()
}

#[cfg(test)]
mod tests {
  use super::*;
  use serde_json::json;

  #[test]
  fn reads_a_nested_track() {
    let value = json!({
      "title": "One More Time",
      "artist": { "name": "Daft Punk" },
      "album": { "title": "Discovery" },
      "duration": 320,
      "image": { "small": "https://img/small.jpg" },
      "source": { "name": "lastfm", "id": "abc" },
      "audio": { "present": true, "link": "https://cdn/track.mp3" }
    });

    let track = Track::from_value(&value).unwrap();

    assert_eq!(track.label(), "Daft Punk — One More Time");
    assert_eq!(track.album.as_deref(), Some("Discovery"));
    assert_eq!(track.image.as_deref(), Some("https://img/small.jpg"));
    assert_eq!(track.audio_link.as_deref(), Some("https://cdn/track.mp3"));
    assert_eq!(track.duration, Some(320));
  }

  #[test]
  fn skips_tracks_without_audio() {
    let value = json!({
      "title": "Silent",
      "artist": { "name": "Nobody" },
      "audio": { "present": false, "link": "https://cdn/none.mp3" }
    });

    assert!(Track::from_value(&value).unwrap().audio_link.is_none());
  }

  #[test]
  fn reads_a_list_inside_data() {
    let value = json!({
      "data": {
        "tracks": [
          { "title": "A", "artists": [{ "name": "X" }] },
          { "title": "B", "artist": { "name": "Y" } }
        ]
      }
    });

    let tracks = Track::list_from(&value, "tracks");

    assert_eq!(tracks.len(), 2);
    assert_eq!(tracks[0].label(), "X — A");
  }
}
