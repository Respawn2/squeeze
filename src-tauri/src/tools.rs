use super::{CANCELLED, Runtime, find_bin, quiet};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager};

#[derive(Deserialize)]
pub struct ToolJob {
    path: String,
    args: Vec<String>,
    ext: String,
    tag: String,
    duration: f64,
    frames: bool,
}

#[derive(Serialize)]
pub struct ToolResult {
    name: String,
    out: Option<String>,
    error: Option<String>,
}

/// Подбирает свободное имя рядом с исходником.
fn free_path(job: &ToolJob) -> PathBuf {
    let p = Path::new(&job.path);
    let stem = p.file_stem().unwrap_or_default().to_string_lossy();
    let dir = p.parent().unwrap_or(Path::new("."));
    let mut i = 1;
    loop {
        let num = if i == 1 { String::new() } else { format!(" {i}") };
        let ext = if job.frames { String::new() } else { format!(".{}", job.ext) };
        let path = dir.join(format!("{stem} [{}]{num}{ext}", job.tag));
        if !path.exists() {
            return path;
        }
        i += 1;
    }
}

fn exec(
    app: &AppHandle, rt: &Runtime, ff: &Path, job: &ToolJob, out: &Path, base: f64, span: f64,
) -> Result<(), String> {
    let mut cmd = quiet(ff);
    // -n: ffmpeg никогда не перезаписывает существующие файлы
    cmd.args(["-hide_banner", "-loglevel", "error", "-nostdin", "-n"])
    .args(["-progress", "pipe:1", "-nostats"])
    .args(&job.args)
    .stderr(Stdio::piped());
    if job.frames {
        cmd.current_dir(out).arg(format!("%06d.{}", job.ext));
    } else {
        cmd.arg(out);
    }

    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("нет stdout")?;
    let mut stderr = child.stderr.take().ok_or("нет stderr")?;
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
        let us = line.strip_prefix("out_time_us=").and_then(|x| x.trim().parse::<f64>().ok());
        if let Some(us) = us {
            if job.duration > 0.0 {
                let pct = (us / 1e6 / job.duration).clamp(0.0, 1.0);
                let _ = app.emit("compress://progress", base + pct * span);
            }
        }
    }

    let child = rt.child.lock().unwrap().take();
    let ok = child.and_then(|mut c| c.wait().ok()).is_some_and(|s| s.success());
    let err = errors.join().unwrap_or_default();
    if rt.cancel.load(Ordering::SeqCst) {
        return Err(CANCELLED.into());
    }
    if ok {
        return Ok(());
    }
    let lines: Vec<&str> = err.trim().lines().collect();
    let tail = lines[lines.len().saturating_sub(5)..].join("\n");
    Err(if tail.is_empty() { "ffmpeg завершился с ошибкой".into() } else { tail })
}

fn run_all(app: AppHandle, jobs: Vec<ToolJob>) -> Result<Vec<ToolResult>, String> {
    let ff = find_bin("ffmpeg").ok_or("ffmpeg не найден")?;
    let state = app.state::<Runtime>();
    let rt: &Runtime = &state;
    rt.cancel.store(false, Ordering::SeqCst);
    let total = jobs.len();
    let span = 1.0 / total.max(1) as f64;
    let mut results = Vec::new();

    for (n, job) in jobs.iter().enumerate() {
        if rt.cancel.load(Ordering::SeqCst) {
            break;
        }
        let name = Path::new(&job.path)
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
        let _ = app.emit("compress://status", format!("[{}/{}] {}", n + 1, total, name));
        let out = free_path(job);
        let made = if job.frames {
            std::fs::create_dir(&out).map_err(|e| e.to_string())
        } else {
            Ok(())
        };
        let result = match made {
            Ok(()) => {
                let r = exec(&app, rt, &ff, job, &out, n as f64 * span, span);
                if r.is_err() {
                    // Имя было свободно, поэтому удаляем только свой результат
                    let _ = if job.frames {
                        std::fs::remove_dir_all(&out)
                    } else {
                        std::fs::remove_file(&out)
                    };
                }
                r
            }
            Err(e) => Err(e),
        };
        results.push(match result {
            Ok(()) => ToolResult {
                name,
                out: Some(out.to_string_lossy().into_owned()),
                     error: None,
            },
            Err(e) => ToolResult {
                name,
                out: None,
                error: Some(if e == CANCELLED { "отменено".into() } else { e }),
            },
        });
        let _ = app.emit("compress://progress", (n + 1) as f64 * span);
    }
    Ok(results)
}

#[tauri::command]
pub async fn run_tool(app: AppHandle, jobs: Vec<ToolJob>) -> Result<Vec<ToolResult>, String> {
    tauri::async_runtime::spawn_blocking(move || run_all(app, jobs))
    .await
    .map_err(|e| e.to_string())?
}

/// Справочник: списки возможностей или справка по одному элементу.
#[tauri::command(async)]
pub fn ffmpeg_info(kind: String, name: String) -> Result<String, String> {
    let ff = find_bin("ffmpeg").ok_or("ffmpeg не найден")?;
    let single = match kind.as_str() {
        "encoders" => "encoder",
        "decoders" => "decoder",
        "filters" => "filter",
        "muxers" => "muxer",
        "demuxers" => "demuxer",
        "bsfs" => "bsf",
        "pix_fmts" | "protocols" | "hwaccels" => "",
        _ => return Err("неизвестный раздел".into()),
    };
    let mut cmd = quiet(&ff);
    cmd.arg("-hide_banner");
    if name.is_empty() || single.is_empty() {
        cmd.arg(format!("-{kind}"));
    } else {
        cmd.arg("-h").arg(format!("{single}={name}"));
    }
    let out = cmd.stderr(Stdio::piped()).output().map_err(|e| e.to_string())?;
    let bytes = if out.stdout.is_empty() { out.stderr } else { out.stdout };
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn export(app: AppHandle, job: ToolJob, out: String) -> Result<String, String> {
    let ff = find_bin("ffmpeg").ok_or("ffmpeg не найден")?;
    let mut target = PathBuf::from(out);
    if !target.extension().is_some_and(|e| e.eq_ignore_ascii_case(&job.ext)) {
        let mut full = target.into_os_string();
        full.push(format!(".{}", job.ext));
        target = PathBuf::from(full);
        // Для этого имени окно сохранения не спрашивало о замене
        if target.exists() {
            return Err("такой файл уже есть, выбери другое имя".into());
        }
    }
    if let (Ok(a), Ok(b)) = (target.canonicalize(), Path::new(&job.path).canonicalize()) {
        if a == b {
            return Err("нельзя сохранить поверх исходника".into());
        }
    }
    // Старый файл заменяется только после успешного экспорта
    let tmp = target.with_file_name(format!(".squeeze-{}.{}", std::process::id(), job.ext));
    let _ = std::fs::remove_file(&tmp);
    let state = app.state::<Runtime>();
    let rt: &Runtime = &state;
    rt.cancel.store(false, Ordering::SeqCst);
    let _ = app.emit("compress://progress", 0.0);
    let result = exec(&app, rt, &ff, &job, &tmp, 0.0, 1.0)
        .and_then(|_| std::fs::rename(&tmp, &target).map_err(|e| e.to_string()));
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(if e == CANCELLED { "отменено".into() } else { e });
    }
    let _ = app.emit("compress://progress", 1.0);
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn export_clip(app: AppHandle, job: ToolJob, out: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || export(app, job, out))
        .await
        .map_err(|e| e.to_string())?
}
