use std::fs::File;
use std::hash::{BuildHasher, Hasher, RandomState};
use std::io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

static BASE: OnceLock<Result<String, String>> = OnceLock::new();
static FILES: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

fn start() -> Result<String, String> {
    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let rnd = || RandomState::new().build_hasher().finish();
    let prefix = format!("/{:016x}{:016x}/", rnd(), rnd());
    let base = format!("http://127.0.0.1:{port}{prefix}");
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let prefix = prefix.clone();
            std::thread::spawn(move || {
                let _ = serve(stream, &prefix);
            });
        }
    });
    Ok(base)
}

fn mime(p: &Path) -> &'static str {
    let ext = p.extension().unwrap_or_default().to_string_lossy().to_lowercase();
    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "avi" => "video/x-msvideo",
        "ts" | "mts" => "video/mp2t",
        "mpg" | "mpeg" => "video/mpeg",
        _ => "application/octet-stream",
    }
}

fn parse_range(v: &str, len: u64) -> Option<(u64, u64)> {
    let (a, b) = v.trim().strip_prefix("bytes=")?.split_once('-')?;
    let last = len.checked_sub(1)?;
    if a.is_empty() {
        return Some((len.saturating_sub(b.parse().ok()?), last));
    }
    let end = if b.is_empty() { last } else { b.parse::<u64>().ok()?.min(last) };
    Some((a.parse().ok()?, end))
}

fn serve(mut stream: TcpStream, prefix: &str) -> io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?.take(16 * 1024));
    let mut first = String::new();
    reader.read_line(&mut first)?;
    let mut range = None;
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = line.split_once(':') {
            if k.eq_ignore_ascii_case("range") {
                range = Some(v.trim().to_string());
            }
        }
    }

    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("");
    let id = parts
        .next()
        .and_then(|t| t.strip_prefix(prefix))
        .and_then(|x| x.parse::<usize>().ok());
    let path = id.and_then(|i| FILES.lock().unwrap().get(i).cloned());
    let Some(path) = path.filter(|_| method == "GET" || method == "HEAD") else {
        return stream.write_all(
            b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
        );
    };

    let mut file = File::open(&path)?;
    let len = file.metadata()?.len();
    let asked = range.as_deref().and_then(|r| parse_range(r, len));
    let (from, to) = asked.unwrap_or((0, len.saturating_sub(1)));
    if len == 0 || from > to {
        return write!(
            stream,
            "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{len}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        );
    }
    let size = to - from + 1;
    let head = if asked.is_some() {
        format!("HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {from}-{to}/{len}\r\n")
    } else {
        "HTTP/1.1 200 OK\r\n".to_string()
    };
    write!(
        stream,
        "{head}Content-Type: {}\r\nContent-Length: {size}\r\nAccept-Ranges: bytes\r\nConnection: close\r\n\r\n",
        mime(&path)
    )?;
    if method == "GET" {
        file.seek(SeekFrom::Start(from))?;
        io::copy(&mut file.take(size), &mut stream)?;
    }
    Ok(())
}

#[tauri::command(async)]
pub fn media_url(path: String) -> Result<String, String> {
    let base = BASE.get_or_init(start).clone()?;
    let path = PathBuf::from(path);
    let mut files = FILES.lock().unwrap();
    let id = files.iter().position(|p| *p == path).unwrap_or_else(|| {
        files.push(path);
        files.len() - 1
    });
    Ok(format!("{base}{id}"))
}