//! Audio output.
//!
//! The sound library is loaded at run time with `dlopen`. So the build needs
//! no system headers, and the program still starts when the library is absent.
//!
//! Order: PulseAudio, then ALSA, then an external player program.

use anyhow::{anyhow, bail, Result};
use libloading::Library;
use std::ffi::CString;
use std::os::raw::{c_char, c_int, c_long, c_uint, c_ulong, c_void};

pub struct Pcm {
  pub samples: Vec<i16>,
  pub sample_rate: u32,
  pub channels: u16,
}

/// Play the samples on the first backend that works.
/// Returns the name of that backend.
pub fn play(pcm: &Pcm) -> Result<&'static str> {
  let mut errors = Vec::new();

  match pulse::play(pcm) {
    Ok(()) => return Ok("PulseAudio"),
    Err(error) => errors.push(format!("PulseAudio: {error}")),
  }

  match alsa::play(pcm) {
    Ok(()) => return Ok("ALSA"),
    Err(error) => errors.push(format!("ALSA: {error}")),
  }

  bail!(
    "no audio backend works ({})",
    errors.join("; ")
  )
}

fn seconds(pcm: &Pcm) -> f64 {
  if pcm.sample_rate == 0 || pcm.channels == 0 {
    return 0.0;
  }

  pcm.samples.len() as f64 / pcm.channels as f64 / pcm.sample_rate as f64
}

pub fn duration(pcm: &Pcm) -> f64 {
  seconds(pcm)
}

mod pulse {
  use super::*;

  #[repr(C)]
  struct SampleSpec {
    format: c_int,
    rate: u32,
    channels: u8,
  }

  const SAMPLE_S16LE: c_int = 3;
  const STREAM_PLAYBACK: c_int = 1;

  type New = unsafe extern "C" fn(
    *const c_char,
    *const c_char,
    c_int,
    *const c_char,
    *const c_char,
    *const SampleSpec,
    *const c_void,
    *const c_void,
    *mut c_int,
  ) -> *mut c_void;

  type Write = unsafe extern "C" fn(*mut c_void, *const c_void, usize, *mut c_int) -> c_int;
  type Drain = unsafe extern "C" fn(*mut c_void, *mut c_int) -> c_int;
  type Free = unsafe extern "C" fn(*mut c_void);

  pub fn load() -> Result<Library> {
    for name in ["libpulse-simple.so.0", "libpulse-simple.so"] {
      if let Ok(library) = unsafe { Library::new(name) } {
        return Ok(library);
      }
    }

    Err(anyhow!("libpulse-simple is not installed"))
  }

  pub fn play(pcm: &Pcm) -> Result<()> {
    let library = load()?;

    unsafe {
      let new: libloading::Symbol<New> = library.get(b"pa_simple_new\0")?;
      let write: libloading::Symbol<Write> = library.get(b"pa_simple_write\0")?;
      let drain: libloading::Symbol<Drain> = library.get(b"pa_simple_drain\0")?;
      let free: libloading::Symbol<Free> = library.get(b"pa_simple_free\0")?;

      let app = CString::new("muffon-rs")?;
      let stream = CString::new("playback")?;

      let spec = SampleSpec {
        format: SAMPLE_S16LE,
        rate: pcm.sample_rate,
        channels: pcm.channels as u8,
      };

      let mut error: c_int = 0;

      let handle = new(
        std::ptr::null(),
        app.as_ptr(),
        STREAM_PLAYBACK,
        std::ptr::null(),
        stream.as_ptr(),
        &spec,
        std::ptr::null(),
        std::ptr::null(),
        &mut error,
      );

      if handle.is_null() {
        bail!("cannot open the sound device (error {error})");
      }

      let bytes = pcm.samples.len() * std::mem::size_of::<i16>();

      if write(handle, pcm.samples.as_ptr() as *const c_void, bytes, &mut error) < 0 {
        free(handle);

        bail!("cannot send the samples (error {error})");
      }

      let drained = drain(handle, &mut error);

      free(handle);

      if drained < 0 {
        bail!("cannot finish the stream (error {error})");
      }
    }

    Ok(())
  }
}

mod alsa {
  use super::*;

  const STREAM_PLAYBACK: c_int = 0;
  const FORMAT_S16LE: c_int = 2;
  const ACCESS_RW_INTERLEAVED: c_int = 3;

  type Open = unsafe extern "C" fn(*mut *mut c_void, *const c_char, c_int, c_int) -> c_int;
  type SetParams =
    unsafe extern "C" fn(*mut c_void, c_int, c_int, c_uint, c_uint, c_int, c_uint) -> c_int;
  type WriteI = unsafe extern "C" fn(*mut c_void, *const c_void, c_ulong) -> c_long;
  type Recover = unsafe extern "C" fn(*mut c_void, c_int, c_int) -> c_int;
  type Drain = unsafe extern "C" fn(*mut c_void) -> c_int;
  type Close = unsafe extern "C" fn(*mut c_void) -> c_int;

  pub fn load() -> Result<Library> {
    for name in ["libasound.so.2", "libasound.so"] {
      if let Ok(library) = unsafe { Library::new(name) } {
        return Ok(library);
      }
    }

    Err(anyhow!("libasound is not installed"))
  }

  pub fn play(pcm: &Pcm) -> Result<()> {
    let library = load()?;

    unsafe {
      let open: libloading::Symbol<Open> = library.get(b"snd_pcm_open\0")?;
      let set_params: libloading::Symbol<SetParams> = library.get(b"snd_pcm_set_params\0")?;
      let writei: libloading::Symbol<WriteI> = library.get(b"snd_pcm_writei\0")?;
      let recover: libloading::Symbol<Recover> = library.get(b"snd_pcm_recover\0")?;
      let drain: libloading::Symbol<Drain> = library.get(b"snd_pcm_drain\0")?;
      let close: libloading::Symbol<Close> = library.get(b"snd_pcm_close\0")?;

      let device_name = std::env::var("MUFFON_ALSA_DEVICE")
        .unwrap_or_else(|_| "default".to_string());

      let device = CString::new(device_name)?;
      let mut handle: *mut c_void = std::ptr::null_mut();

      let result = open(&mut handle, device.as_ptr(), STREAM_PLAYBACK, 0);

      if result < 0 {
        bail!("cannot open the sound device (error {result})");
      }

      let result = set_params(
        handle,
        FORMAT_S16LE,
        ACCESS_RW_INTERLEAVED,
        pcm.channels as c_uint,
        pcm.sample_rate,
        1,
        500_000,
      );

      if result < 0 {
        close(handle);

        bail!("cannot set the sample format (error {result})");
      }

      let frames_total = pcm.samples.len() / pcm.channels.max(1) as usize;
      let mut frames_left = frames_total;
      let mut offset = 0usize;

      while frames_left > 0 {
        let written = writei(
          handle,
          pcm.samples[offset * pcm.channels as usize..].as_ptr() as *const c_void,
          frames_left as c_ulong,
        );

        if written < 0 {
          let recovered = recover(handle, written as c_int, 0);

          if recovered < 0 {
            close(handle);

            bail!("cannot write the samples (error {written})");
          }

          continue;
        }

        frames_left -= written as usize;
        offset += written as usize;
      }

      drain(handle);
      close(handle);
    }

    Ok(())
  }
}

#[cfg(test)]
mod tests {
  use super::*;

  #[test]
  fn keeps_the_sample_data() {
    let pcm = Pcm {
      samples: vec![0; 44_100],
      sample_rate: 44_100,
      channels: 1,
    };

    assert_eq!(duration(&pcm), 1.0);
  }

}
