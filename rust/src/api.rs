//! HTTP client for the muffon server (`https://muffon.app/api/`).

use anyhow::{anyhow, Result};
use serde_json::Value;
use std::time::Duration;

pub const DEFAULT_BASE_URL: &str = "https://muffon.app/api/";
pub const VERSION: &str = "2.5.0";

pub struct Client {
  agent: ureq::Agent,
  base_url: String,
  token: String,
  language: String,
}

impl Client {
  pub fn new() -> Self {
    let base_url = std::env::var("MUFFON_SERVER_URL")
      .unwrap_or_else(|_| DEFAULT_BASE_URL.to_string());

    let base_url = if base_url.ends_with('/') {
      base_url
    } else {
      format!("{base_url}/")
    };

    Self {
      agent: ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(30))
        .user_agent(&format!("muffon-rs/{VERSION}"))
        .build(),
      base_url,
      token: std::env::var("MUFFON_TOKEN").unwrap_or_default(),
      language: std::env::var("MUFFON_LANGUAGE").unwrap_or_else(|_| "en".to_string()),
    }
  }

  /// Top tracks of Last.fm. The server route is `/lastfm/top/tracks`.
  pub fn top_tracks(&self, country: Option<&str>, page: u32, limit: u32) -> Result<Value> {
    let mut params: Vec<(&str, String)> = vec![
      ("page", page.to_string()),
      ("limit", limit.to_string()),
    ];

    if let Some(country) = country {
      params.push(("country", country.to_string()));
    }

    self.get("lastfm/top/tracks", &params)
  }

  /// Track search on Last.fm. The server route is `/lastfm/search/tracks`.
  pub fn search_tracks(&self, query: &str, page: u32, limit: u32) -> Result<Value> {
    self.get(
      "lastfm/search/tracks",
      &[
        ("query", query.to_string()),
        ("page", page.to_string()),
        ("limit", limit.to_string()),
      ],
    )
  }

  /// One track with an audio link. The server route is
  /// `/{source}/artists/{artist}/tracks/{title}/`.
  pub fn track_with_audio(&self, source: &str, artist: &str, title: &str) -> Result<Value> {
    let path = format!(
      "{source}/artists/{}/tracks/{}/",
      encode(artist),
      encode(title)
    );

    self.get(&path, &[("with_audio", "true".to_string())])
  }

  fn get(&self, path: &str, params: &[(&str, String)]) -> Result<Value> {
    let url = format!("{}{path}", self.base_url);

    let mut request = self.agent.get(&url);

    if !self.token.is_empty() {
      request = request.query("token", &self.token);
    }

    request = request
      .query("language", &self.language)
      .query("version", VERSION);

    for (key, value) in params {
      request = request.query(key, value);
    }

    let response = request.call();

    let response = match response {
      Ok(response) => response,
      Err(ureq::Error::Status(code, response)) => {
        let text = response.into_string().unwrap_or_default();

        return Err(anyhow!("server answered {code}: {text}"));
      }
      Err(error) => return Err(error.into()),
    };

    let text = response.into_string()?;

    let value: Value = serde_json::from_str(&text)?;

    Ok(value)
  }
}

/// Percent-encode a path segment, like `encodeURIComponent`.
pub fn encode(value: &str) -> String {
  let mut result = String::new();

  for byte in value.bytes() {
    let is_plain = byte.is_ascii_alphanumeric()
      || matches!(byte, b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')');

    if is_plain {
      result.push(byte as char);
    } else {
      result.push_str(&format!("%{byte:02X}"));
    }
  }

  result
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn encodes_path_segments() {
    assert_eq!(encode("Daft Punk"), "Daft%20Punk");
    assert_eq!(encode("a/b?c"), "a%2Fb%3Fc");
    assert_eq!(encode("Über"), "%C3%9Cber");
  }
}
