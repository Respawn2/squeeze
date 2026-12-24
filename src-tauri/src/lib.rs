use base64::Engine;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, State};

mod media;
mod tools;

static VERSION: OnceLock<(u32, u32)> = OnceLock::new();
static ENCODERS: OnceLock<HashSet<String>> = OnceLock::new();
const CANCELLED: &str = "__CANCEL__";

#[derive(Default)]
pub struct Runtime {
    cancel: AtomicBool,
    child: Mutex<Option<Child>>,
}

#[derive(Serialize, Clone)]
pub struct VideoInfo {
    duration: f64,
    width: u32,
    height: u32,
    text_subs: bool,
    size: u64,
    codec: String,
    pix_fmt: String,
    vfr: bool,
    rotated: bool,
    has_audio: bool,
}

#[derive(Deserialize, Clone)]
pub struct Job {
    index: usize,
    path: String,
    out: String,
    duration: f64,
    width: u32,
    height: u32,
    text_subs: bool,
    size: u64,
}

#[derive(Deserialize, Clone)]
pub struct Settings {
    quality: String, // lossless | visual | max
    codec: String,   // H.264 | H.265 | AV1
    preset: String,  // medium | slow | veryslow
    all_audio: bool,
    subs: bool,
    audio_kbps: u32,
    target_mb: Option<f64>,
}

fn find_bin(name: &str) -> Option<PathBuf> {
    let file = if cfg!(windows) { format!("{name}.exe") } else { name.to_string() };
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let local = dir.join(&file);
            if local.exists() {
                return Some(local);
            }
        }
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(&file)).find(|p| p.exists())
}

fn quiet(bin: &Path) -> Command {
    let mut c = Command::new(bin);
    c.stdout(Stdio::piped()).stderr(Stdio::null()).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

/// Понимает «6.1.1-3ubuntu5», «n7.1», «7.1-full_build».
fn parse_version(v: &str) -> Option<(u32, u32)> {
    let mut it = v.trim_start_matches('n').split(|c: char| !c.is_ascii_digit());
    let major = it.next()?.parse().ok()?;
    let minor = it.next().and_then(|x| x.parse().ok()).unwrap_or(0);
    Some((major, minor))
}

fn init_bins() {
    let Some(ff) = find_bin("ffmpeg") else { return };
    if let Ok(out) = quiet(&ff).arg("-version").output() {
        let text = String::from_utf8_lossy(&out.stdout);
        // Нераспознанная версия обычно означает свежую git-сборку
        let v = text.split_whitespace().nth(2).and_then(parse_version).unwrap_or((6, 0));
        let _ = VERSION.set(v);
    }
    if let Ok(out) = quiet(&ff).args(["-hide_banner", "-encoders"]).output() {
        let set = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|l| {
            let mut it = l.split_whitespace();
            if it.next()?.starts_with('V') { it.next().map(str::to_string) } else { None }
        })
        .collect();
        let _ = ENCODERS.set(set);
    }
}

fn cache_dir() -> PathBuf {
    std::env::var_os("XDG_CACHE_HOME")
    .map(PathBuf::from)
    .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache")))
    .unwrap_or_else(std::env::temp_dir)
}

/// Всегда возвращает имя несуществующего файла, поэтому исходник не пострадает.
fn out_name(path: &str) -> String {
    let p = Path::new(path);
    let full = p.file_stem().and_then(|s| s.to_str()).unwrap_or("video");
    let stem = full.find(" [squeezed").map_or(full, |i| &full[..i]);
    let dir = p.parent().unwrap_or(Path::new("."));
    let mut cand = dir.join(format!("{stem} [squeezed].mp4"));
    let mut i = 2;
    while cand.exists() {
        cand = dir.join(format!("{stem} [squeezed] {i}.mp4"));
        i += 1;
    }
    cand.to_string_lossy().into_owned()
}

#[tauri::command(async)]
fn probe_video(path: String) -> Result<VideoInfo, String> {
    let ffprobe = find_bin("ffprobe").ok_or("ffprobe не найден")?;
    let out = quiet(&ffprobe)
    .args(["-v", "error", "-of", "json", "-show_format", "-show_streams", &path])
    .output()
    .map_err(|e| e.to_string())?;
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())?;
    let streams = v["streams"].as_array().ok_or("нет потоков")?;
    let video = streams
    .iter()
    .find(|s| s["codec_type"] == "video")
    .ok_or("нет видео")?;

    let fps = |k: &str| -> f64 {
        video[k]
        .as_str()
        .and_then(|x| x.split_once('/'))
        .and_then(|(a, b)| Some(a.parse::<f64>().ok()? / b.parse::<f64>().ok()?))
        .filter(|x| x.is_finite())
        .unwrap_or(0.0)
    };
    let (r, avg) = (fps("r_frame_rate"), fps("avg_frame_rate"));
    let rotated = video["tags"]["rotate"].as_str().is_some_and(|x| x != "0")
    || video["side_data_list"]
    .as_array()
    .is_some_and(|a| a.iter().any(|d| d["rotation"].as_f64().unwrap_or(0.0) != 0.0));
    let text_subs = streams.iter().any(|s| {
        s["codec_type"] == "subtitle"
        && ["subrip", "ass", "ssa", "mov_text", "webvtt", "text"]
        .contains(&s["codec_name"].as_str().unwrap_or(""))
    });

    Ok(VideoInfo {
        duration: v["format"]["duration"].as_str().and_then(|x| x.parse().ok()).unwrap_or(0.0),
       width: video["width"].as_u64().unwrap_or(0) as u32,
       height: video["height"].as_u64().unwrap_or(0) as u32,
       text_subs,
       size: std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0),
       codec: video["codec_name"].as_str().unwrap_or("").into(),
       pix_fmt: video["pix_fmt"].as_str().unwrap_or("").into(),
       vfr: r > 0.0 && avg > 0.0 && (r - avg).abs() / r > 0.01,
        rotated,
        has_audio: streams.iter().any(|s| s["codec_type"] == "audio"),
    })
}

#[tauri::command(async)]
fn make_thumb(path: String, duration: f64) -> Option<String> {
    use std::collections::hash_map::DefaultHasher;
    use std::hash::{Hash, Hasher};

    let ffmpeg = find_bin("ffmpeg")?;
    let mut h = DefaultHasher::new();
    path.hash(&mut h);
    std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0).hash(&mut h);
    let dir = cache_dir().join("squeeze/thumbs");
    let _ = std::fs::create_dir_all(&dir);
    let dst = dir.join(format!("{:016x}.png", h.finish()));

    if !dst.exists() {
        let ts = if duration > 0.3 { (duration * 0.1).clamp(0.15, 8.0) } else { 0.0 };
        let _ = quiet(&ffmpeg)
        .args([
            "-hide_banner", "-loglevel", "error", "-nostdin",
            "-ss", &format!("{ts:.2}"), "-i", &path, "-frames:v", "1",
              "-vf", "scale=192:108:force_original_aspect_ratio=increase,crop=192:108", "-y",
        ])
        .arg(&dst)
        .output();
    }
    let bytes = std::fs::read(&dst).ok()?;
    Some(format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

#[tauri::command]
fn reveal(path: String) {
    let p = Path::new(&path);
    let target = p.parent().unwrap_or(p);
    #[cfg(target_os = "linux")]
    let _ = Command::new("xdg-open").arg(target).spawn();
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").arg(target).spawn();
    #[cfg(target_os = "windows")]
    let _ = Command::new("explorer").arg(target).spawn();
}

fn encoder_name(codec: &str) -> &'static str {
    match codec {
        "H.265" => "libx265",
        "AV1" => "libsvtav1",
        _ => "libx264",
    }
}

fn build_args(job: &Job, cfg: &Settings, crf: i32, keep_subs: bool) -> Vec<String> {
    let lossless = crf == 0;
    let encoder = encoder_name(&cfg.codec);
    let odd = job.width % 2 != 0 || job.height % 2 != 0;
    let pix = match (encoder, lossless) {
        ("libx265", true) => "yuv444p10le",
        ("libx264", true) => "yuv444p",
        _ => "yuv420p",
    };

    let mut c: Vec<String> = Vec::new();
    let mut add = |items: &[&str]| c.extend(items.iter().map(|s| s.to_string()));

    add(&["-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-i", &job.path]);
    add(&["-map", "0:v:0", "-map", if cfg.all_audio { "0:a?" } else { "0:a:0?" }]);
    if keep_subs {
        add(&["-map", "0:s?", "-c:s", "mov_text"]);
    } else {
        add(&["-sn"]);
    }
    add(&["-map_metadata", "0", "-metadata:s:v:0", "rotate=0"]);

    let crf_s = crf.to_string();
    add(&["-c:v", encoder]);
    match encoder {
        "libx265" => add(&[
            "-preset", &cfg.preset, "-crf", &crf_s, "-tag:v", "hvc1", "-x265-params",
            if lossless { "log-level=error:lossless=1" } else { "log-level=error" },
        ]),
        "libsvtav1" => {
            let p = match cfg.preset.as_str() { "medium" => "6", "slow" => "4", _ => "2" };
            add(&["-preset", p, "-crf", &crf_s]);
        }
        _ => add(&["-preset", &cfg.preset, if lossless { "-qp" } else { "-crf" }, &crf_s]),
    }

    let mut vf: Vec<String> = Vec::new();
    if odd {
        vf.push("scale='trunc(iw/2)*2':'trunc(ih/2)*2':flags=lanczos".into());
    }
    if !lossless || odd {
        vf.push(format!("format={pix}"));
    }
    if !vf.is_empty() {
        add(&["-vf", &vf.join(",")]);
    }

    if VERSION.get().copied().unwrap_or((4, 4)) >= (5, 1) {
        add(&["-fps_mode", "passthrough"]);
    } else {
        add(&["-vsync", "0"]);
    }
    add(&["-c:a", "aac", "-b:a", &format!("{}k", cfg.audio_kbps), "-ac", "2"]);
    add(&["-movflags", "+faststart", "-progress", "pipe:1", "-nostats", &job.out]);
    c
}

#[allow(clippy::too_many_arguments)]
fn run_one(
    app: &AppHandle, rt: &Runtime, ff: &Path, job: &Job, cfg: &Settings,
    crf: i32, base: f64, span: f64,
) -> Result<u64, String> {
    let mut keep_subs = cfg.subs && job.text_subs;
    loop {
        if rt.cancel.load(Ordering::SeqCst) {
            return Err(CANCELLED.into());
        }
        let mut child = quiet(ff)
        .args(build_args(job, cfg, crf, keep_subs))
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
        let stdout = child.stdout.take().ok_or("нет stdout")?;
        let mut stderr = child.stderr.take().ok_or("нет stderr")?;
        // Читаем ошибки параллельно, чтобы ffmpeg не завис на полном буфере
        let errors = std::thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf);
            String::from_utf8_lossy(&buf).into_owned()
        });
        *rt.child.lock().unwrap() = Some(child);

        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if rt.cancel.load(Ordering::SeqCst) {
                if let Some(ch) = rt.child.lock().unwrap().as_mut() {
                    let _ = ch.kill();
                }
                break;
            }
            // Оба поля ffmpeg отдаёт в микросекундах
            let value = line
            .strip_prefix("out_time_us=")
            .or_else(|| line.strip_prefix("out_time_ms="));
            if let Some(us) = value.and_then(|x| x.trim().parse::<f64>().ok()) {
                if job.duration > 0.0 {
                    let pct = (us / 1e6 / job.duration).clamp(0.0, 1.0);
                    let _ = app.emit("compress://progress", base + pct * span);
                }
            }
        }

        let child = rt.child.lock().unwrap().take();
        let ok = child
        .and_then(|mut ch| ch.wait().ok())
        .is_some_and(|s| s.success());
        let err = errors.join().unwrap_or_default();

        if rt.cancel.load(Ordering::SeqCst) {
            return Err(CANCELLED.into());
        }
        if ok {
            return std::fs::metadata(&job.out).map(|m| m.len()).map_err(|e| e.to_string());
        }
        if keep_subs {
            keep_subs = false;
            continue;
        }
        return Err(err.trim().lines().last().unwrap_or("кодирование прервано").to_string());
    }
}

/// Возвращает размер и CRF итогового файла.
fn encode(
    app: &AppHandle, rt: &Runtime, ff: &Path, job: &Job, cfg: &Settings, base: f64, span: f64,
) -> Result<(u64, i32), String> {
    let start = match cfg.quality.as_str() { "lossless" => 0, "max" => 20, _ => 16 };
    let limit = cfg.target_mb.filter(|x| *x > 0.0 && start != 0);
    let Some(limit) = limit else {
        return run_one(app, rt, ff, job, cfg, start, base, span).map(|size| (size, start));
    };

    let cap = (limit * 1024.0 * 1024.0) as u64;
    let (mut lo, mut hi) = (start, 40);
    let mut last = (0u64, -1);
    while lo < hi {
        let crf = (lo + hi) / 2;
        let _ = app.emit("compress://status", format!("Подбираем размер · CRF {crf}"));
        last = (run_one(app, rt, ff, job, cfg, crf, base, span)?, crf);
        if last.0 <= cap { hi = crf } else { lo = crf + 1 }
    }
    if last.1 != hi {
        last = (run_one(app, rt, ff, job, cfg, hi, base, span)?, hi);
    }
    if last.0 > cap {
        return Err(format!("не помещается в {limit} МБ даже при CRF {hi}"));
    }
    Ok(last)
}

fn compress_all(app: AppHandle, jobs: Vec<Job>, cfg: Settings) -> Result<(), String> {
    let ff = find_bin("ffmpeg").ok_or("ffmpeg не найден")?;
    let encoder = encoder_name(&cfg.codec);
    if ENCODERS.get().is_some_and(|set| !set.contains(encoder)) {
        return Err(format!("в твоей сборке ffmpeg нет кодировщика {encoder}"));
    }
    let state = app.state::<Runtime>();
    let rt: &Runtime = &state;
    rt.cancel.store(false, Ordering::SeqCst);
    let total = jobs.len();
    let span = 1.0 / total.max(1) as f64;

    for (n, mut job) in jobs.into_iter().enumerate() {
        if rt.cancel.load(Ordering::SeqCst) {
            break;
        }
        job.out = out_name(&job.path);
        let name = Path::new(&job.path).file_name().unwrap_or_default().to_string_lossy();
        let _ = app.emit("compress://status", format!("[{}/{}] {}", n + 1, total, name));
        let _ = app.emit("compress://row", (job.index, "кодирование…"));

        match encode(&app, rt, &ff, &job, &cfg, n as f64 * span, span) {
            Ok((out_size, crf)) => {
                let saved = (1.0 - out_size as f64 / job.size.max(1) as f64) * 100.0;
                let _ = app.emit("compress://done", serde_json::json!({
                    "index": job.index, "out_size": out_size,
                    "saved": saved.round() as i32, "crf": crf, "out": job.out
                }));
            }
            Err(e) => {
                let _ = std::fs::remove_file(&job.out);
                if e == CANCELLED {
                    let _ = app.emit("compress://row", (job.index, "отменено"));
                    break;
                }
                let _ = app.emit("compress://row", (job.index, "ошибка"));
                let _ = app.emit("compress://status", format!("Ошибка: {e}"));
            }
        }
        let _ = app.emit("compress://progress", (n + 1) as f64 * span);
    }
    Ok(())
}

#[tauri::command]
async fn start_compress(app: AppHandle, jobs: Vec<Job>, cfg: Settings) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || compress_all(app, jobs, cfg))
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
fn cancel(rt: State<'_, Runtime>) {
    rt.cancel.store(true, Ordering::SeqCst);
    if let Some(ch) = rt.child.lock().unwrap().as_mut() {
        let _ = ch.kill();
    }
}

#[tauri::command(async)]
fn ssim_check(orig: String, compressed: String) -> Option<f64> {
    let ff = find_bin("ffmpeg")?;
    let out = quiet(&ff)
    .args([
        "-hide_banner", "-nostdin", "-i", &orig, "-i", &compressed,
        "-lavfi", "[0:v:0][1:v:0]ssim", "-f", "null", "-",
    ])
    .stdout(Stdio::null())
    .stderr(Stdio::piped())
    .output()
    .ok()?;
    let s = String::from_utf8_lossy(&out.stderr);
    s.rsplit_once("All:")?.1.split_whitespace().next()?.parse().ok()
}

pub fn run() {
    init_bins();
    tauri::Builder::default()
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_opener::init())
    .manage(Runtime::default())
    .invoke_handler(tauri::generate_handler![
        probe_video, make_thumb, reveal, start_compress, cancel, ssim_check,
            tools::run_tool, tools::ffmpeg_info, tools::export_clip, media::media_url
    ])
    .run(tauri::generate_context!())
    .expect("ошибка запуска Squeeze");
}
