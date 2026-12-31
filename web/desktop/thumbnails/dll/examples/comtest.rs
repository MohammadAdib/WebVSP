//! Exercises the built DLL exactly as Explorer does, without registering it:
//! DllGetClassObject → IClassFactory → IInitializeWithStream → IThumbnailProvider → HBITMAP.
//! cargo run --release --example comtest -- <path\to\webvsp_thumbs.dll> <model.vsp3> <out.png> [size]
//! with WEBVSP_THUMBS_APP (WebVSP.exe, or electron.exe) and WEBVSP_THUMBS_SCRIPT (vspthumb.cjs) set.

use std::ffi::c_void;
use windows::core::{Interface, GUID, HRESULT, HSTRING, PCSTR};
use windows::Win32::Graphics::Gdi::{DeleteObject, GetObjectW, DIBSECTION, HGDIOBJ};
use windows::Win32::System::Com::{CoInitializeEx, IClassFactory, COINIT_APARTMENTTHREADED, STGM_READ};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
use windows::Win32::UI::Shell::PropertiesSystem::IInitializeWithStream;
use windows::Win32::UI::Shell::{IThumbnailProvider, SHCreateStreamOnFileEx, WTS_ALPHATYPE};

const CLSID: GUID = GUID::from_u128(0xf330165b_8e4f_4384_9f37_46cc1f961cb5);
type GetClassObject = unsafe extern "system" fn(*const GUID, *const GUID, *mut *mut c_void) -> HRESULT;

fn main() -> windows::core::Result<()> {
    let a: Vec<String> = std::env::args().collect();
    let size: u32 = a.get(4).and_then(|s| s.parse().ok()).unwrap_or(256);
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        let dll = LoadLibraryW(&HSTRING::from(a[1].as_str()))?;
        let f: GetClassObject = std::mem::transmute(GetProcAddress(dll, PCSTR(b"DllGetClassObject\0".as_ptr())).expect("export"));
        let mut p = std::ptr::null_mut();
        f(&CLSID, &IClassFactory::IID, &mut p).ok()?;
        let factory = IClassFactory::from_raw(p);
        let init: IInitializeWithStream = factory.CreateInstance(None)?;
        let stream = SHCreateStreamOnFileEx(&HSTRING::from(a[2].as_str()), STGM_READ.0, 0, false, None)?;
        init.Initialize(&stream, STGM_READ.0)?;
        let thumb: IThumbnailProvider = init.cast()?;
        let mut hbmp = Default::default();
        let mut alpha = WTS_ALPHATYPE::default();
        let t = std::time::Instant::now();
        thumb.GetThumbnail(size, &mut hbmp, &mut alpha)?;
        let mut ds = DIBSECTION::default();
        GetObjectW(HGDIOBJ(hbmp.0), std::mem::size_of::<DIBSECTION>() as i32, Some(&mut ds as *mut _ as *mut c_void));
        let (w, h) = (ds.dsBm.bmWidth as u32, ds.dsBm.bmHeight.unsigned_abs());
        println!("HBITMAP {}x{} {}bpp alpha={} in {:?}", w, h, ds.dsBm.bmBitsPixel, alpha.0, t.elapsed());
        let px = std::slice::from_raw_parts(ds.dsBm.bmBits as *const u8, (w * h * 4) as usize);
        let rgba: Vec<u8> = px.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect();
        let mut enc = png::Encoder::new(std::fs::File::create(&a[3]).unwrap(), w, h);
        enc.set_color(png::ColorType::Rgba);
        enc.write_header().unwrap().write_image_data(&rgba).unwrap();
        let _ = DeleteObject(HGDIOBJ(hbmp.0));
    }
    Ok(())
}
