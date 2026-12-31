//! COM plumbing: an IThumbnailProvider that Explorer loads (in its isolated thumbnail process)
//! for .vsp3 files. Registered per user by the app's installer (web/desktop/build/installer.nsh),
//! which also writes where the app is: the `App` (WebVSP.exe) and `Script` (vspthumb.cjs) values of
//! the CLSID key. For tests, WEBVSP_THUMBS_APP and WEBVSP_THUMBS_SCRIPT take their place.

use std::ffi::c_void;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use windows::core::{implement, Interface, Ref, BOOL, GUID, HRESULT, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_POINTER, E_UNEXPECTED, ERROR_SUCCESS, HANDLE, WAIT_ABANDONED, WAIT_OBJECT_0};
use windows::Win32::Graphics::Gdi::{CreateDIBSection, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP};
use windows::Win32::System::Com::{IClassFactory, IClassFactory_Impl, IStream, STATFLAG_NONAME, STATSTG};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
use windows::Win32::System::Threading::{CreateSemaphoreW, ReleaseSemaphore, WaitForSingleObject};
use windows::Win32::UI::Shell::PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl};
use windows::Win32::UI::Shell::{IThumbnailProvider, IThumbnailProvider_Impl, WTSAT_ARGB, WTS_ALPHATYPE};

/// {F330165B-8E4F-4384-9F37-46CC1F961CB5}; installer.nsh registers it under this
pub const CLSID_PROVIDER: GUID = GUID::from_u128(0xf330165b_8e4f_4384_9f37_46cc1f961cb5);
const CLSID_KEY: &str = "Software\\Classes\\CLSID\\{F330165B-8E4F-4384-9F37-46CC1F961CB5}";
/// Models larger than this keep their icon. Models with meshes in them run to hundreds of MB (one
/// of 151 MB takes vspthumb about 5 s).
const MAX_BYTES: u64 = 512 << 20;
/// Pictures drawn at once, across Explorer's thumbnail processes: each is OpenVSP running.
const AT_ONCE: i32 = 2;
const TIMEOUT: Duration = Duration::from_secs(60);

// ------------------------------------------------------------------ provider
#[implement(IThumbnailProvider, IInitializeWithStream)]
struct Provider {
    model: Mutex<Option<Vec<u8>>>,
}

impl IInitializeWithStream_Impl for Provider_Impl {
    fn Initialize(&self, pstream: Ref<IStream>, _grfmode: u32) -> windows::core::Result<()> {
        let stream = pstream.ok()?;
        let mut slot = self.model.lock().map_err(|_| E_UNEXPECTED)?;
        if slot.is_some() {
            return Err(E_UNEXPECTED.into()); // already initialised
        }
        let mut st = STATSTG::default();
        let size = if unsafe { stream.Stat(&mut st, STATFLAG_NONAME) }.is_ok() { st.cbSize } else { 0 };
        if size > MAX_BYTES {
            return Err(E_FAIL.into());
        }
        let mut data = Vec::with_capacity(size as usize);
        let mut chunk = vec![0u8; 1 << 20];
        loop {
            let mut read = 0u32;
            let hr = unsafe { stream.Read(chunk.as_mut_ptr() as *mut c_void, chunk.len() as u32, Some(&mut read)) };
            if hr.is_err() {
                return Err(hr.into());
            }
            if read == 0 {
                break;
            }
            data.extend_from_slice(&chunk[..read as usize]);
            if data.len() as u64 > MAX_BYTES {
                return Err(E_FAIL.into());
            }
        }
        *slot = Some(data);
        Ok(())
    }
}

impl IThumbnailProvider_Impl for Provider_Impl {
    fn GetThumbnail(&self, cx: u32, phbmp: *mut HBITMAP, pdwalpha: *mut WTS_ALPHATYPE) -> windows::core::Result<()> {
        if phbmp.is_null() || pdwalpha.is_null() {
            return Err(E_POINTER.into());
        }
        let model = self.model.lock().map_err(|_| E_UNEXPECTED)?.take().ok_or(E_UNEXPECTED)?;
        let (app, script) = app().ok_or(E_FAIL)?;
        let img = {
            let _turn = Turn::take();
            // never let anything here take down Explorer's thumbnail process
            std::panic::catch_unwind(|| crate::thumbnail(&app, &script, &model, cx.clamp(16, 1024), TIMEOUT))
                .ok()
                .and_then(|r| r.ok())
                .ok_or(E_FAIL)?
        };
        unsafe {
            *phbmp = to_hbitmap(&img)?;
            *pdwalpha = WTSAT_ARGB;
        }
        Ok(())
    }
}

/// The app and its vspthumb.cjs, as the installer registered them.
fn app() -> Option<(PathBuf, PathBuf)> {
    let get = |env: &str, name: &str| std::env::var_os(env).map(PathBuf::from).or_else(|| reg_value(CLSID_KEY, name).map(PathBuf::from));
    let app = get("WEBVSP_THUMBS_APP", "App")?;
    let script = get("WEBVSP_THUMBS_SCRIPT", "Script")?;
    (app.is_file() && script.is_file()).then_some((app, script))
}

/// A place among the AT_ONCE pictures drawn at once (a semaphore shared by Explorer's thumbnail
/// processes), held until dropped; drawing goes ahead without one after a while.
struct Turn(Option<HANDLE>);

impl Turn {
    fn take() -> Self {
        let name = wide("Local\\WebVSP-Thumbnails");
        let Ok(h) = (unsafe { CreateSemaphoreW(None, AT_ONCE, AT_ONCE, PCWSTR(name.as_ptr())) }) else { return Turn(None) };
        let w = unsafe { WaitForSingleObject(h, TIMEOUT.as_millis() as u32) };
        if w == WAIT_OBJECT_0 || w == WAIT_ABANDONED {
            Turn(Some(h))
        } else {
            unsafe { let _ = CloseHandle(h); }
            Turn(None)
        }
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        if let Some(h) = self.0 {
            unsafe {
                let _ = ReleaseSemaphore(h, 1, None);
                let _ = CloseHandle(h);
            }
        }
    }
}

fn to_hbitmap(img: &crate::Image) -> windows::core::Result<HBITMAP> {
    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: img.w as i32,
            biHeight: -(img.h as i32), // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut c_void = std::ptr::null_mut();
    let hbmp = unsafe { CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0)? };
    if bits.is_null() {
        return Err(E_FAIL.into());
    }
    unsafe { std::ptr::copy_nonoverlapping(img.bgra.as_ptr(), bits as *mut u8, img.bgra.len()) };
    Ok(hbmp)
}

// ------------------------------------------------------------------ class factory
#[implement(IClassFactory)]
struct Factory;

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, outer: Ref<windows::core::IUnknown>, riid: *const GUID, ppv: *mut *mut c_void) -> windows::core::Result<()> {
        if ppv.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *ppv = std::ptr::null_mut() };
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let unk: windows::core::IUnknown = Provider { model: Mutex::new(None) }.into();
        unsafe { unk.query(riid, ppv) }.ok()
    }

    fn LockServer(&self, _lock: BOOL) -> windows::core::Result<()> {
        Ok(())
    }
}

#[no_mangle]
extern "system" fn DllGetClassObject(rclsid: *const GUID, riid: *const GUID, ppv: *mut *mut c_void) -> HRESULT {
    if ppv.is_null() || rclsid.is_null() {
        return E_POINTER;
    }
    unsafe { *ppv = std::ptr::null_mut() };
    if unsafe { *rclsid } != CLSID_PROVIDER {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory.into();
    unsafe { factory.query(riid, ppv) }
}

#[no_mangle]
extern "system" fn DllCanUnloadNow() -> HRESULT {
    windows::Win32::Foundation::S_FALSE // tiny DLL; stays loaded for the life of the thumbnail process
}

// ------------------------------------------------------------------ registry
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn reg_value(key: &str, name: &str) -> Option<String> {
    let (k, n) = (wide(key), wide(name));
    let mut buf = vec![0u16; 4096];
    let mut len = (buf.len() * 2) as u32;
    let err = unsafe { RegGetValueW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr()), PCWSTR(n.as_ptr()), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut c_void), Some(&mut len)) };
    (err == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buf[..(len as usize / 2).saturating_sub(1)]))
}
