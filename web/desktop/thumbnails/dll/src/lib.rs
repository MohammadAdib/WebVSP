//! File Explorer thumbnails for OpenVSP models (.vsp3), drawn by the WebVSP desktop app.
//!
//! A .vsp3 holds OpenVSP's parameters, not shapes: only OpenVSP can make the shapes from them. So
//! the picture is drawn by the app's vspthumb (`web/desktop/thumbnails/vspthumb.cjs`: OpenVSP
//! compiled to WebAssembly), run with the app's own Node (`ELECTRON_RUN_AS_NODE`), the model piped
//! in and a PNG piped back. The installer (`web/desktop/build/installer.nsh`) registers this DLL
//! for .vsp3 files and tells it where the app is: the `App` and `Script` values of its CLSID key.

use std::io::{Cursor, Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
mod com;

/// Straight-alpha BGRA, top-down rows.
pub struct Image {
    pub w: u32,
    pub h: u32,
    pub bgra: Vec<u8>,
}

/// Draws a `size`×`size` preview of a model with the app's vspthumb, given the app's executable
/// and vspthumb.cjs; gives up after `timeout`.
pub fn thumbnail(app: &Path, script: &Path, model: &[u8], size: u32, timeout: Duration) -> Result<Image, String> {
    let mut cmd = Command::new(app);
    cmd.arg(script).args(["-", "-"]).arg(size.to_string());
    cmd.env("ELECTRON_RUN_AS_NODE", "1");
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| format!("couldn't start {}: {e}", app.display()))?;

    // In and out at once, so neither side waits on a full pipe
    let mut stdin = child.stdin.take().ok_or("no stdin")?;
    let data = model.to_vec();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(&data); // it may stop reading early: a model it can't open
    });
    let mut stdout = child.stdout.take().ok_or("no stdout")?;
    let reader = std::thread::spawn(move || {
        let mut out = Vec::new();
        let _ = stdout.read_to_end(&mut out);
        out
    });

    let deadline = Instant::now() + timeout;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(15)),
            Ok(None) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("timed out".into());
            }
            Err(e) => return Err(e.to_string()),
        }
    };
    let _ = writer.join();
    let png = reader.join().map_err(|_| "reading the picture failed")?;
    if !status.success() {
        return Err(format!("vspthumb: {status}"));
    }
    decode(&png)
}

/// A PNG as straight-alpha BGRA.
fn decode(png: &[u8]) -> Result<Image, String> {
    let mut decoder = png::Decoder::new(Cursor::new(png));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; reader.output_buffer_size().ok_or("picture too large")?];
    let info = reader.next_frame(&mut buf).map_err(|e| e.to_string())?;
    let (w, h) = (info.width, info.height);
    let px = &buf[..info.buffer_size()];
    let bgra: Vec<u8> = match info.color_type {
        png::ColorType::Rgba => px.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect(),
        png::ColorType::Rgb => px.chunks_exact(3).flat_map(|p| [p[2], p[1], p[0], 255]).collect(),
        png::ColorType::GrayscaleAlpha => px.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        png::ColorType::Grayscale => px.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => return Err("indexed PNG".into()),
    };
    Ok(Image { w, h, bgra })
}
