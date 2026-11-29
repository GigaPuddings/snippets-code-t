use base64::{engine::general_purpose, Engine as _};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::env;
use std::ffi::OsString;
use std::fs;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use tauri::Manager;

use std::os::windows::process::CommandExt;

#[derive(Debug, Clone, Serialize)]
pub struct OcrTextBlock {
    text: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    #[serde(rename = "fontSize")]
    font_size: f64,
    #[serde(rename = "lineHeight")]
    line_height: f64,
    angle: f64,
    confidence: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OcrRecognizeResult {
    pub full_text: String,
    pub text: String,
    pub confidence: Option<f64>,
    pub blocks: Vec<OcrTextBlock>,
    pub engine: String,
    pub language: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RapidOcrResourceStatus {
    pub plugin_id: String,
    pub resource_id: String,
    pub available: bool,
    pub source: Option<String>,
    pub path: Option<String>,
    pub searched_paths: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OcrLanguage {
    ChineseSimplified,
    ChineseTraditional,
    English,
    Japanese,
    Korean,
}

impl OcrLanguage {
    fn from_label(language: &str) -> Result<Self, String> {
        match language.trim().to_ascii_lowercase().as_str() {
            "zh" | "zh-cn" | "chinese" | "chinese_simplified" | "simplified" => {
                Ok(Self::ChineseSimplified)
            }
            "zh-tw" | "zh-hk" | "cht" | "traditional" | "chinese_traditional" => {
                Ok(Self::ChineseTraditional)
            }
            "en" | "eng" | "english" => Ok(Self::English),
            "ja" | "jp" | "jpn" | "japanese" => Ok(Self::Japanese),
            "ko" | "kr" | "kor" | "korean" => Ok(Self::Korean),
            other => Err(format!("不支持的 OCR 语言: {}", other)),
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::ChineseSimplified => "zh",
            Self::ChineseTraditional => "zh-tw",
            Self::English => "en",
            Self::Japanese => "ja",
            Self::Korean => "ko",
        }
    }

    fn rapidocr_rec_model(self) -> &'static str {
        match self {
            Self::ChineseSimplified => "rec_ch_PP-OCRv4_infer.onnx",
            Self::ChineseTraditional => "rec_chinese_cht_PP-OCRv3_infer.onnx",
            Self::English => "rec_en_PP-OCRv3_infer.onnx",
            Self::Japanese => "rec_japan_PP-OCRv3_infer.onnx",
            Self::Korean => "rec_korean_PP-OCRv3_infer.onnx",
        }
    }

    fn rapidocr_keys(self) -> &'static str {
        match self {
            Self::ChineseSimplified => "dict_chinese.txt",
            Self::ChineseTraditional => "dict_chinese_cht.txt",
            Self::English => "dict_en.txt",
            Self::Japanese => "dict_japan.txt",
            Self::Korean => "dict_korean.txt",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum OcrEngine {
    Auto,
    RapidOcr,
}

impl OcrEngine {
    fn from_option(engine: Option<String>) -> Result<Self, String> {
        match engine
            .as_deref()
            .unwrap_or("auto")
            .trim()
            .to_ascii_lowercase()
            .as_str()
        {
            "" | "auto" => Ok(Self::Auto),
            "rapidocr" | "rapid_ocr" | "rapid-ocr" => Ok(Self::RapidOcr),
            other => Err(format!("不支持的 OCR 引擎: {}", other)),
        }
    }
}

fn parse_language_hint(language: Option<String>) -> Result<Option<OcrLanguage>, String> {
    let Some(language) = language else {
        return Ok(None);
    };

    let normalized = language.trim().to_ascii_lowercase();
    if normalized.is_empty() || normalized == "auto" {
        return Ok(None);
    }

    OcrLanguage::from_label(&normalized).map(Some)
}

// One active recognition per window. A retry supersedes its predecessor, and
// closing the window signals every running sidecar before its temp PNG is removed.
struct ActiveOcrRequest {
    id: Option<String>,
    cancelled: Arc<AtomicBool>,
}
static OCR_RUNS: LazyLock<Mutex<HashMap<String, ActiveOcrRequest>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));
static OCR_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);

struct OcrRun {
    owner: String,
    cancelled: Arc<AtomicBool>,
    deadline: Instant,
}

impl OcrRun {
    fn start(owner: String, id: Option<String>) -> Self {
        let cancelled = Arc::new(AtomicBool::new(false));
        let mut runs = OCR_RUNS.lock().unwrap_or_else(|error| error.into_inner());
        if let Some(previous) = runs.insert(
            owner.clone(),
            ActiveOcrRequest {
                id,
                cancelled: cancelled.clone(),
            },
        ) {
            previous.cancelled.store(true, Ordering::Release);
        }
        Self {
            owner,
            cancelled,
            deadline: Instant::now() + Duration::from_secs(45),
        }
    }

    fn check(&self) -> Result<(), String> {
        if self.cancelled.load(Ordering::Acquire) {
            Err("OCR_CANCELLED: 识别已取消".into())
        } else if Instant::now() >= self.deadline {
            Err("OCR_TIMEOUT: 文字识别超时，请缩小选区后重试".into())
        } else {
            Ok(())
        }
    }
}

impl Drop for OcrRun {
    fn drop(&mut self) {
        let mut runs = OCR_RUNS.lock().unwrap_or_else(|error| error.into_inner());
        if runs
            .get(&self.owner)
            .is_some_and(|current| Arc::ptr_eq(&current.cancelled, &self.cancelled))
        {
            runs.remove(&self.owner);
        }
    }
}

pub fn cancel_for_window(owner: &str) {
    let mut runs = OCR_RUNS.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(run) = runs.remove(owner) {
        run.cancelled.store(true, Ordering::Release);
    }
}

pub fn cancel_request(owner: &str, id: &str) {
    let runs = OCR_RUNS.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(run) = runs.get(owner).filter(|run| run.id.as_deref() == Some(id)) {
        run.cancelled.store(true, Ordering::Release);
    }
}

struct TempImageGuard(PathBuf);

impl TempImageGuard {
    fn new(dir: &Path) -> Self {
        Self(dir.join(format!("snippets_ocr_{}.png", uuid::Uuid::new_v4())))
    }

    fn from_input(dir: &Path, bytes: &[u8]) -> Result<Self, String> {
        if image::guess_format(bytes).ok() == Some(image::ImageFormat::Png) {
            image::ImageReader::with_format(Cursor::new(bytes), image::ImageFormat::Png)
                .into_dimensions()
                .map_err(|error| format!("OCR PNG 解析失败: {}", error))?;
            let guard = Self::new(dir);
            fs::write(&guard.0, bytes)
                .map_err(|error| format!("OCR 临时 PNG 写入失败: {}", error))?;
            return Ok(guard);
        }
        let image = image::load_from_memory(bytes)
            .map_err(|error| format!("OCR 图片解析失败: {}", error))?;
        Self::save(dir, &image)
    }

    fn save(dir: &Path, image: &image::DynamicImage) -> Result<Self, String> {
        let guard = Self::new(dir);
        image
            .save_with_format(&guard.0, image::ImageFormat::Png)
            .map_err(|error| format!("OCR 临时 PNG 写入失败: {}", error))?;
        Ok(guard)
    }
}

impl Drop for TempImageGuard {
    fn drop(&mut self) {
        if let Err(error) = fs::remove_file(&self.0) {
            if error.kind() != std::io::ErrorKind::NotFound {
                log::warn!("OCR 临时图片清理失败: {}", error);
            }
        }
    }
}

fn ocr_temp_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|root| root.join("screenshot-ocr"))
        .map_err(|error| error.to_string())
}

fn is_generated_png(name: &str) -> bool {
    let Some(stem) = name
        .strip_prefix("snippets_ocr_")
        .and_then(|v| v.strip_suffix(".png"))
    else {
        return false;
    };
    let id = stem.strip_prefix("rotate180_").unwrap_or(stem);
    uuid::Uuid::parse_str(id)
        .is_ok_and(|parsed| parsed.get_version_num() == 4 && parsed.to_string() == id)
}

fn remove_ocr_file(path: &Path) {
    if let Err(error) = fs::remove_file(path) {
        if error.kind() != std::io::ErrorKind::NotFound {
            log::warn!("OCR 临时数据清理失败: {}", error);
        }
    }
}

// Called before any recognition starts in this single-instance app. Only remove
// files named by the OCR writer, never paths selected by the image save dialog.
pub fn cleanup_ocr_artifacts(app: &tauri::AppHandle) {
    if let Ok(dir) = app.path().app_log_dir() {
        remove_ocr_file(&dir.join("ocr-diagnostic.log"));
    }
    let shared = env::temp_dir();
    let legacy_log = shared.join("ocr-diagnostic.log");
    // The legacy implementation used a generic filename in shared temp when
    // app_log_dir failed. Confirm its signature before removing it.
    if let Ok(file) = fs::File::open(&legacy_log) {
        let mut header = vec![0; 512];
        if let Ok(size) = file.take(512).read(&mut header) {
            let header = String::from_utf8_lossy(&header[..size]);
            if header.starts_with('[')
                && (header.contains("] [backend] recognize_text_from_image start")
                    || header.contains("] [frontend] [RapidOCR]")
                    || header.contains("] [frontend] [OCR]"))
            {
                remove_ocr_file(&legacy_log);
            }
        }
    }
    for dir in ocr_temp_dir(app)
        .into_iter()
        .chain(std::iter::once(shared.clone()))
    {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if !entry.file_type().is_ok_and(|ty| ty.is_file())
                || !entry.file_name().to_str().is_some_and(is_generated_png)
            {
                continue;
            }
            // Shared temp can contain active requests from an older installation.
            if dir == shared
                && !entry
                    .metadata()
                    .and_then(|meta| meta.modified())
                    .ok()
                    .and_then(|modified| modified.elapsed().ok())
                    .is_some_and(|age| age >= Duration::from_secs(3600))
            {
                continue;
            }
            remove_ocr_file(&entry.path());
        }
    }
}

pub async fn recognize_text_from_image(
    app_handle: tauri::AppHandle,
    owner: String,
    request_id: Option<String>,
    image_data: String,
    engine: Option<String>,
    language: Option<String>,
) -> Result<OcrRecognizeResult, String> {
    let started = Instant::now();
    let engine = OcrEngine::from_option(engine)?;
    let language = parse_language_hint(language)?;
    let sidecar = find_rapidocr_candidate(&app_handle)
        .ok_or_else(|| "RAPIDOCR_UNAVAILABLE: RapidOCR sidecar 未配置".to_string())?;
    let temp_dir = ocr_temp_dir(&app_handle)?;
    let run = OcrRun::start(owner, request_id);
    let acquire = OCR_SLOTS.acquire();
    tokio::pin!(acquire);
    let slot = loop {
        run.check()?;
        tokio::select! {
            slot = &mut acquire => break slot.map_err(|_| "OCR 任务队列已关闭")?,
            _ = tokio::time::sleep(Duration::from_millis(100)) => {}
        }
    };
    let result = tokio::task::spawn_blocking(move || {
        let _slot = slot;
        run.check()?;
        let image_bytes = decode_image_data(&image_data)?;
        fs::create_dir_all(&temp_dir)
            .map_err(|error| format!("OCR 缓存目录创建失败: {}", error))?;
        let temp = TempImageGuard::from_input(&temp_dir, &image_bytes)?;
        drop(image_bytes);
        drop(image_data);
        run_rapidocr_sidecar(&sidecar.path, &temp.0, language, engine, &run)
    })
    .await
    .map_err(|error| format!("OCR 后端任务失败: {}", error))?;
    log::debug!(
        "OCR 识别完成 duration_ms={} success={}",
        started.elapsed().as_millis(),
        result.is_ok()
    );
    result
}

fn decode_image_data(image_data: &str) -> Result<Vec<u8>, String> {
    let raw = image_data
        .split_once(',')
        .map(|(_, data)| data)
        .unwrap_or(image_data)
        .trim();

    if raw.is_empty() {
        return Err("OCR 图片数据为空".to_string());
    }

    general_purpose::STANDARD
        .decode(raw)
        .or_else(|_| general_purpose::URL_SAFE.decode(raw))
        .map_err(|e| format!("OCR 图片 base64 解码失败: {}", e))
}

pub fn get_rapidocr_resource_status(
    app_handle: tauri::AppHandle,
) -> Result<RapidOcrResourceStatus, String> {
    let exe_names = rapidocr_exe_names();
    let roots = rapidocr_search_roots(&app_handle);
    let searched_paths = roots
        .iter()
        .flat_map(|(root, _)| {
            exe_names
                .iter()
                .map(move |exe_name| root.join(exe_name).display().to_string())
        })
        .collect::<Vec<_>>();

    let found = find_rapidocr_candidate(&app_handle);
    Ok(RapidOcrResourceStatus {
        plugin_id: "screenshot".to_string(),
        resource_id: "rapidocr".to_string(),
        available: found.is_some(),
        source: found.as_ref().map(|candidate| candidate.source.clone()),
        path: found
            .as_ref()
            .map(|candidate| candidate.path.display().to_string()),
        searched_paths,
    })
}

#[derive(Debug, Clone)]
struct RapidOcrCandidate {
    path: PathBuf,
    source: String,
}

fn find_rapidocr_candidate(app_handle: &tauri::AppHandle) -> Option<RapidOcrCandidate> {
    for env_key in ["SNIPPETS_RAPIDOCR_PATH", "RAPIDOCR_PATH"] {
        if let Ok(path) = env::var(env_key) {
            let candidate = PathBuf::from(path);

            if candidate.is_file() {
                return Some(RapidOcrCandidate {
                    path: candidate,
                    source: format!("env:{}", env_key),
                });
            }
        }
    }

    let exe_names = rapidocr_exe_names();
    let roots = rapidocr_search_roots(app_handle);

    for (root, source) in roots {
        for exe_name in exe_names {
            let candidate = root.join(exe_name);

            if candidate.is_file() {
                return Some(RapidOcrCandidate {
                    path: candidate,
                    source,
                });
            }
        }
    }

    None
}

fn rapidocr_exe_names() -> &'static [&'static str] {
    &[
        "RapidOCR-json.exe",
        "rapidocr.exe",
        "rapidocr-json.exe",
        "rapidocr_onnxruntime.exe",
        "rapidocr_openvino.exe",
    ]
}

fn rapidocr_search_roots(app_handle: &tauri::AppHandle) -> Vec<(PathBuf, String)> {
    let mut roots = Vec::new();
    if let Ok(plugins_dir) = crate::app_config::resolve_plugin_packages_dir(app_handle) {
        for plugin_id in ["screenshot", "screenshot-rapidocr"] {
            let plugin_dir = plugins_dir.join(plugin_id);
            roots.push((
                plugin_dir.join("resources").join("rapidocr"),
                format!("plugin:{}:resources/rapidocr", plugin_id),
            ));
            roots.push((
                plugin_dir.join("rapidocr"),
                format!("plugin:{}:rapidocr", plugin_id),
            ));
            roots.push((
                plugin_dir.join("resources").join("rapidocr").join("bin"),
                format!("plugin:{}:resources/rapidocr/bin", plugin_id),
            ));
        }
    }
    if let Ok(resource_dir) = app_handle.path().resource_dir() {
        roots.push((resource_dir.clone(), "bundled:root".to_string()));
        roots.push((
            resource_dir.join("resources").join("rapidocr"),
            "bundled:resources/rapidocr".to_string(),
        ));
        roots.push((
            resource_dir.join("rapidocr"),
            "bundled:rapidocr".to_string(),
        ));
        roots.push((
            resource_dir.join("rapidocr").join("bin"),
            "bundled:rapidocr/bin".to_string(),
        ));
        roots.push((
            resource_dir.join("sidecars"),
            "bundled:sidecars".to_string(),
        ));
        roots.push((resource_dir.join("bin"), "bundled:bin".to_string()));
    }
    if let Ok(exe_path) = env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            roots.push((exe_dir.to_path_buf(), "exe:root".to_string()));
            roots.push((
                exe_dir.join("resources").join("rapidocr"),
                "exe:resources/rapidocr".to_string(),
            ));
            roots.push((exe_dir.join("rapidocr"), "exe:rapidocr".to_string()));
            roots.push((
                exe_dir.join("rapidocr").join("bin"),
                "exe:rapidocr/bin".to_string(),
            ));
            roots.push((exe_dir.join("sidecars"), "exe:sidecars".to_string()));
            roots.push((exe_dir.join("bin"), "exe:bin".to_string()));
        }
    }
    if let Ok(cwd) = env::current_dir() {
        roots.push((cwd.clone(), "dev:cwd".to_string()));
        roots.push((
            cwd.join("src-tauri").join("resources").join("rapidocr"),
            "dev:src-tauri/resources/rapidocr".to_string(),
        ));
        roots.push((
            cwd.join("src-tauri")
                .join("resources")
                .join("rapidocr")
                .join("bin"),
            "dev:src-tauri/resources/rapidocr/bin".to_string(),
        ));
        roots.push((
            cwd.join("src-tauri").join("sidecars"),
            "dev:src-tauri/sidecars".to_string(),
        ));
        roots.push((
            cwd.join("src-tauri").join("bin"),
            "dev:src-tauri/bin".to_string(),
        ));
        roots.push((
            cwd.join("resources").join("rapidocr"),
            "dev:resources/rapidocr".to_string(),
        ));
        roots.push((
            cwd.join("resources").join("rapidocr").join("bin"),
            "dev:resources/rapidocr/bin".to_string(),
        ));
        roots.push((cwd.join("rapidocr"), "dev:rapidocr".to_string()));
        roots.push((cwd.join("sidecars"), "dev:sidecars".to_string()));
        roots.push((cwd.join("bin"), "dev:bin".to_string()));
    }

    roots
}

fn run_rapidocr_sidecar(
    sidecar: &Path,
    image_path: &Path,
    language_hint: Option<OcrLanguage>,
    engine: OcrEngine,
    run: &OcrRun,
) -> Result<OcrRecognizeResult, String> {
    let primary_languages = build_primary_language_candidates(language_hint, engine);
    let fallback_languages =
        build_fallback_language_candidates(language_hint, engine, &primary_languages);

    let (mut result, mut best_score) =
        run_rapidocr_candidate_set(sidecar, image_path, language_hint, &primary_languages, run)?;
    if should_retry_transformed_image(&result, best_score) {
        run.check()?;
        if let Ok(original) = image::open(image_path) {
            let transform = ImageRetryTransform::Rotate180;
            let (width, height) = (original.width(), original.height());
            if let Ok(rotated) = TempImageGuard::save(
                image_path.parent().ok_or("缺少 OCR 缓存目录")?,
                &original.rotate180(),
            ) {
                if let Ok((mut retry, score)) = run_rapidocr_candidate_set(
                    sidecar,
                    &rotated.0,
                    language_hint,
                    &primary_languages,
                    run,
                ) {
                    if score > best_score + 25.0 {
                        remap_transformed_result_to_original(
                            &mut retry,
                            transform,
                            width as f64,
                            height as f64,
                        );
                        result = retry;
                        best_score = score;
                    }
                }
            }
        }
    }
    if should_try_fallback_language_candidates(&result, best_score)
        && !fallback_languages.is_empty()
    {
        run.check()?;
        if let Ok((fallback, score)) =
            run_rapidocr_candidate_set(sidecar, image_path, language_hint, &fallback_languages, run)
        {
            if score > best_score + 25.0 {
                result = fallback;
                best_score = score;
            }
        }
    }
    run.check()?;
    if is_final_ocr_result_low_quality(&result, best_score) {
        return Err(
            "OCR_RECOGNITION_LOW_QUALITY: OCR 识别质量过低，请重新选择更清晰或方向正确的文本区域"
                .into(),
        );
    }
    result.engine = "rapidocr".into();
    Ok(result)
}

fn run_rapidocr_candidate_set(
    sidecar: &Path,
    image_path: &Path,
    language_hint: Option<OcrLanguage>,
    candidate_languages: &[OcrLanguage],
    run: &OcrRun,
) -> Result<(OcrRecognizeResult, f64), String> {
    let mut candidates = Vec::new();
    let mut last_error = None;
    // Join in configured model order so ties are independent of process scheduling.
    for group in candidate_languages.chunks(2) {
        run.check()?;
        thread::scope(|scope| {
            let workers: Vec<_> = group
                .iter()
                .map(|&language| {
                    scope.spawn(move || {
                        run_rapidocr_language_candidate(sidecar, image_path, language, run)
                    })
                })
                .collect();
            for (&language, worker) in group.iter().zip(workers) {
                match worker.join().map_err(|_| "OCR 模型任务意外结束")? {
                    Ok((result, score)) => candidates.push((language, result, score)),
                    Err(error) => last_error = Some(error),
                }
            }
            Ok::<_, String>(())
        })?;
    }
    run.check()?;
    let best = candidates
        .iter()
        .reduce(|left, right| if right.2 > left.2 { right } else { left })
        .ok_or_else(|| last_error.unwrap_or_else(|| "RapidOCR 识别失败".to_string()))?;
    let mut selected = best;
    if language_hint.is_none() {
        if let Some(preferred) = select_cjk_preserving_auto_result(&candidates, &best.1) {
            selected = preferred;
        }
    }
    // Keep text, boxes and scores from the same model candidate.
    Ok((selected.1.clone(), selected.2))
}

fn select_cjk_preserving_auto_result<'a>(
    candidates: &'a [(OcrLanguage, OcrRecognizeResult, f64)],
    best_result: &OcrRecognizeResult,
) -> Option<&'a (OcrLanguage, OcrRecognizeResult, f64)> {
    let best_language = OcrLanguage::from_label(&best_result.language).ok()?;
    if best_language != OcrLanguage::English || reliable_cjk_char_count(best_result) > 0 {
        return None;
    }

    candidates
        .iter()
        .filter(|(language, result, score)| {
            matches!(
                language,
                OcrLanguage::ChineseSimplified
                    | OcrLanguage::ChineseTraditional
                    | OcrLanguage::Japanese
            ) && is_cjk_preserving_auto_candidate(result, *score, best_result)
        })
        .max_by(
            |(_, left_result, left_score), (_, right_result, right_score)| {
                cjk_preserving_candidate_rank(left_result, *left_score)
                    .partial_cmp(&cjk_preserving_candidate_rank(right_result, *right_score))
                    .unwrap_or(std::cmp::Ordering::Equal)
            },
        )
}

fn is_cjk_preserving_auto_candidate(
    result: &OcrRecognizeResult,
    score: f64,
    best_result: &OcrRecognizeResult,
) -> bool {
    if reliable_cjk_char_count(result) < 2 {
        return false;
    }
    if !has_comparable_text_coverage(result, best_result) {
        return false;
    }
    let best_confidence = best_result.confidence.unwrap_or_default();
    if result
        .confidence
        .is_none_or(|score| score < 82.0 || score + 10.0 < best_confidence)
    {
        return false;
    }
    if score < 140.0 {
        return false;
    }

    let language = OcrLanguage::from_label(&result.language).unwrap_or(OcrLanguage::English);
    let breakdown = score_ocr_result_breakdown(result, language);
    breakdown.garbage_penalty + breakdown.latin_gibberish_penalty < 120.0
}

fn has_comparable_text_coverage(
    result: &OcrRecognizeResult,
    best_result: &OcrRecognizeResult,
) -> bool {
    let best_chars = non_whitespace_char_count(&best_result.full_text);
    if best_chars < 24 {
        return true;
    }

    let candidate_chars = non_whitespace_char_count(&result.full_text);
    let comparable_chars = candidate_chars as f64 >= best_chars as f64 * 0.55;
    let comparable_blocks = result.blocks.len() * 100 >= best_result.blocks.len().max(1) * 55;
    comparable_chars || comparable_blocks
}

fn non_whitespace_char_count(text: &str) -> usize {
    text.chars().filter(|ch| !ch.is_whitespace()).count()
}

fn cjk_preserving_candidate_rank(result: &OcrRecognizeResult, score: f64) -> f64 {
    reliable_cjk_char_count(result) as f64 * 100.0
        + result.confidence.unwrap_or_default() * 2.0
        + score
}

fn reliable_cjk_char_count(result: &OcrRecognizeResult) -> usize {
    result
        .blocks
        .iter()
        .filter(|block| block.confidence.is_some_and(|score| score >= 72.0))
        .map(|block| script_stats(&block.text).cjk_count)
        .sum()
}

#[derive(Debug, Clone, Copy)]
enum ImageRetryTransform {
    Rotate180,
}

fn remap_transformed_result_to_original(
    result: &mut OcrRecognizeResult,
    transform: ImageRetryTransform,
    original_width: f64,
    original_height: f64,
) {
    for block in &mut result.blocks {
        match transform {
            ImageRetryTransform::Rotate180 => {
                block.x = (original_width - block.x - block.width).max(0.0);
                block.y = (original_height - block.y - block.height).max(0.0);
            }
        }
    }

    // Box coordinates return to desktop space; text remains in the model’s upright reading order.
}

struct SidecarAttempt {
    label: &'static str,
    args: Vec<OsString>,
}

fn run_rapidocr_language_candidate(
    sidecar: &Path,
    image_path: &Path,
    language: OcrLanguage,
    run: &OcrRun,
) -> Result<(OcrRecognizeResult, f64), String> {
    let mut last_error = "没有可用调用协议".to_string();
    for attempt in build_rapidocr_attempts(image_path, language) {
        run.check()?;
        match run_sidecar_attempt(sidecar, &attempt, run) {
            Ok(output) if !output.trim().is_empty() => {
                let mut result = match parse_rapidocr_output(&output) {
                    Ok(result) => result,
                    Err(error) => {
                        last_error = error;
                        continue;
                    }
                };
                result.language = language.label().into();
                let score = score_ocr_result_breakdown(&result, language).total;
                return Ok((result, score));
            }
            Ok(_) => last_error = format!("{}: 未返回识别结果", attempt.label),
            Err(error) => last_error = format!("{}: {}", attempt.label, error),
        }
    }
    Err(format!(
        "RapidOCR {} 识别失败: {}",
        language.label(),
        last_error
    ))
}

fn build_language_candidates(
    language_hint: Option<OcrLanguage>,
    _engine: OcrEngine,
) -> Vec<OcrLanguage> {
    let mut candidates = Vec::new();

    if let Some(language_hint) = language_hint {
        candidates.push(language_hint);
        return candidates;
    }

    for language in [
        OcrLanguage::ChineseSimplified,
        OcrLanguage::English,
        OcrLanguage::Japanese,
        OcrLanguage::Korean,
        OcrLanguage::ChineseTraditional,
    ] {
        if !candidates.contains(&language) {
            candidates.push(language);
        }
    }

    candidates
}

fn build_primary_language_candidates(
    language_hint: Option<OcrLanguage>,
    engine: OcrEngine,
) -> Vec<OcrLanguage> {
    if let Some(language_hint) = language_hint {
        return vec![language_hint];
    }

    match engine {
        OcrEngine::Auto | OcrEngine::RapidOcr => {
            vec![OcrLanguage::ChineseSimplified, OcrLanguage::English]
        }
    }
}

fn build_fallback_language_candidates(
    language_hint: Option<OcrLanguage>,
    engine: OcrEngine,
    primary_languages: &[OcrLanguage],
) -> Vec<OcrLanguage> {
    if language_hint.is_some() {
        return Vec::new();
    }

    build_language_candidates(None, engine)
        .into_iter()
        .filter(|language| !primary_languages.contains(language))
        .collect()
}

struct OcrScoreBreakdown {
    total: f64,
    garbage_penalty: f64,
    script_mismatch_penalty: f64,
    latin_gibberish_penalty: f64,
}

fn score_ocr_result_breakdown(
    result: &OcrRecognizeResult,
    language: OcrLanguage,
) -> OcrScoreBreakdown {
    let text = result.full_text.trim();
    if text.is_empty() {
        return OcrScoreBreakdown {
            total: -10000.0,
            garbage_penalty: 0.0,
            script_mismatch_penalty: 0.0,
            latin_gibberish_penalty: 0.0,
        };
    }

    let compact_chars = text.chars().filter(|ch| !ch.is_whitespace()).count() as f64;
    let block_bonus = result.blocks.len() as f64 * 4.0;
    let confidence = result.confidence.unwrap_or_default();
    let confidence_bonus = confidence * 4.0;
    let readable_bonus = text_readability_score(text, language);
    let script_presence_bonus = text_script_presence_bonus(text, language);
    let garbage_penalty = text_garbage_penalty(text);
    let script_mismatch_penalty = text_script_mismatch_penalty(text, language);
    let competing_script_penalty = text_competing_script_penalty(text, language);
    let latin_gibberish_penalty = text_latin_gibberish_penalty(text);
    let low_confidence_penalty = if result.confidence.is_some() && confidence < 70.0 {
        (70.0 - confidence) * 4.0
    } else {
        0.0
    };

    let total = compact_chars * 0.6
        + block_bonus
        + confidence_bonus
        + readable_bonus
        + script_presence_bonus
        - garbage_penalty
        - script_mismatch_penalty
        - competing_script_penalty
        - latin_gibberish_penalty
        - low_confidence_penalty;

    OcrScoreBreakdown {
        total,
        garbage_penalty,
        script_mismatch_penalty,
        latin_gibberish_penalty,
    }
}

fn text_readability_score(text: &str, language: OcrLanguage) -> f64 {
    let total = text.chars().filter(|ch| !ch.is_whitespace()).count() as f64;
    if total <= 0.0 {
        return 0.0;
    }

    let mut matching = 0.0;
    for ch in text.chars() {
        if ch.is_whitespace() || ch.is_ascii_punctuation() || ch.is_ascii_digit() {
            matching += 1.0;
            continue;
        }

        if is_char_for_language(ch, language) {
            matching += 1.0;
        }
    }

    (matching / total) * 140.0
}

fn text_script_presence_bonus(text: &str, language: OcrLanguage) -> f64 {
    let stats = script_stats(text);
    let compact = stats.compact_count as f64;
    if compact < 20.0 {
        return 0.0;
    }

    match language {
        OcrLanguage::ChineseSimplified | OcrLanguage::ChineseTraditional => {
            let cjk = stats.cjk_count as f64;
            if cjk < 8.0 {
                return 0.0;
            }

            let ratio = cjk / compact;
            80.0 + cjk.min(80.0) * 3.5 + ratio * 180.0
        }
        OcrLanguage::Japanese => {
            let cjk = stats.cjk_count as f64;
            let kana = stats.kana_count as f64;
            if cjk + kana < 8.0 {
                return 0.0;
            }
            70.0 + (cjk + kana).min(80.0) * 3.0
        }
        OcrLanguage::Korean => {
            let hangul = stats.hangul_count as f64;
            if hangul < 8.0 {
                return 0.0;
            }
            70.0 + hangul.min(80.0) * 3.0
        }
        OcrLanguage::English => 0.0,
    }
}

fn text_script_mismatch_penalty(text: &str, language: OcrLanguage) -> f64 {
    let mut meaningful = 0.0;
    let mut mismatched = 0.0;

    for ch in text.chars() {
        if ch.is_whitespace() || ch.is_ascii_punctuation() || ch.is_ascii_digit() {
            continue;
        }

        if !is_language_script_char(ch) {
            continue;
        }

        meaningful += 1.0;
        if !is_char_for_language(ch, language) {
            mismatched += 1.0;
        }
    }

    if meaningful < 16.0 {
        return 0.0;
    }

    let ratio = mismatched / meaningful;
    if ratio <= 0.28 {
        return 0.0;
    }

    let multiplier = if language == OcrLanguage::English {
        260.0
    } else {
        430.0
    };
    (ratio - 0.28) * multiplier
}

fn is_char_for_language(ch: char, language: OcrLanguage) -> bool {
    let code = ch as u32;
    match language {
        OcrLanguage::ChineseSimplified | OcrLanguage::ChineseTraditional => {
            matches!(code, 0x3400..=0x4DBF | 0x4E00..=0x9FFF)
        }
        OcrLanguage::English => ch.is_ascii_alphabetic(),
        OcrLanguage::Japanese => {
            matches!(code, 0x3040..=0x30FF | 0x3400..=0x4DBF | 0x4E00..=0x9FFF)
        }
        OcrLanguage::Korean => matches!(code, 0xAC00..=0xD7AF),
    }
}

fn is_language_script_char(ch: char) -> bool {
    let code = ch as u32;
    ch.is_ascii_alphabetic()
        || matches!(
            code,
            0x3040..=0x30FF | 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xAC00..=0xD7AF
        )
}

fn text_competing_script_penalty(text: &str, language: OcrLanguage) -> f64 {
    let stats = script_stats(text);
    let compact = stats.compact_count as f64;
    if compact < 20.0 {
        return 0.0;
    }

    match language {
        OcrLanguage::English => {
            let cjk = stats.cjk_count as f64;
            if cjk < 4.0 {
                return 0.0;
            }
            let ratio = cjk / compact;
            140.0 + cjk * 7.0 + ratio * 360.0
        }
        OcrLanguage::ChineseSimplified | OcrLanguage::ChineseTraditional => {
            let ascii_letters = stats.ascii_letter_count as f64;
            let cjk = stats.cjk_count as f64;
            if ascii_letters < 18.0 || cjk >= 4.0 {
                return 0.0;
            }
            let ratio = ascii_letters / compact;
            if ratio > 0.72 {
                120.0 + ratio * 160.0
            } else {
                0.0
            }
        }
        _ => 0.0,
    }
}

#[derive(Default)]
struct ScriptStats {
    compact_count: usize,
    cjk_count: usize,
    kana_count: usize,
    hangul_count: usize,
    ascii_letter_count: usize,
}

fn script_stats(text: &str) -> ScriptStats {
    let mut stats = ScriptStats::default();
    for ch in text.chars() {
        if ch.is_whitespace() {
            continue;
        }

        stats.compact_count += 1;
        if ch.is_ascii_alphabetic() {
            stats.ascii_letter_count += 1;
        }
        let code = ch as u32;
        if matches!(code, 0x3400..=0x4DBF | 0x4E00..=0x9FFF) {
            stats.cjk_count += 1;
        }
        if matches!(code, 0x3040..=0x30FF) {
            stats.kana_count += 1;
        }
        if matches!(code, 0xAC00..=0xD7AF) {
            stats.hangul_count += 1;
        }
    }
    stats
}

fn text_garbage_penalty(text: &str) -> f64 {
    let mut penalty = 0.0;
    let mut ascii_symbols = 0.0;
    let mut compact_chars = 0.0;

    for ch in text.chars() {
        if !ch.is_whitespace() {
            compact_chars += 1.0;
        }

        if ch == '\u{fffd}' {
            penalty += 40.0;
            continue;
        }

        if ch.is_control() && !ch.is_whitespace() {
            penalty += 20.0;
            continue;
        }

        if ch.is_ascii_punctuation()
            && !matches!(
                ch,
                '.' | ',' | ':' | ';' | '\'' | '"' | '-' | '(' | ')' | '[' | ']'
            )
        {
            ascii_symbols += 1.0;
            penalty += 3.0;
            continue;
        }

        let code = ch as u32;
        if !ch.is_whitespace()
            && !ch.is_ascii_punctuation()
            && !ch.is_ascii_digit()
            && !matches!(
                code,
                0x0041..=0x005A
                    | 0x0061..=0x007A
                    | 0x3040..=0x30FF
                    | 0x3400..=0x4DBF
                    | 0x4E00..=0x9FFF
                    | 0xAC00..=0xD7AF
            )
        {
            penalty += 6.0;
        }
    }

    if compact_chars > 0.0 {
        let symbol_ratio = ascii_symbols / compact_chars;
        if symbol_ratio > 0.12 {
            penalty += symbol_ratio * 260.0;
        }
    }

    penalty
}

fn text_latin_gibberish_penalty(text: &str) -> f64 {
    let ascii_letters = text.chars().filter(|ch| ch.is_ascii_alphabetic()).count();
    if ascii_letters < 32 {
        return 0.0;
    }

    let mut penalty = 0.0;
    let mut word_count = 0.0;
    let mut suspicious_words = 0.0;

    for raw_word in text.split(|ch: char| !ch.is_ascii_alphanumeric() && ch != '\'') {
        let word = raw_word.trim_matches('\'');
        if word.len() < 4 {
            continue;
        }

        word_count += 1.0;
        let lower = word.to_ascii_lowercase();
        let letters = lower.chars().filter(|ch| ch.is_ascii_alphabetic()).count();
        let digits = lower.chars().filter(|ch| ch.is_ascii_digit()).count();
        let vowels = lower
            .chars()
            .filter(|ch| matches!(ch, 'a' | 'e' | 'i' | 'o' | 'u'))
            .count();
        let max_consonant_run = max_ascii_consonant_run(&lower);
        let max_repeated_run = max_repeated_char_run(&lower);

        let mut suspicious = false;
        if letters >= 6 && vowels == 0 {
            penalty += 18.0;
            suspicious = true;
        }
        if letters >= 8 && (vowels as f64 / letters as f64) < 0.15 {
            penalty += 12.0;
            suspicious = true;
        }
        if max_consonant_run >= 6 {
            penalty += 16.0;
            suspicious = true;
        }
        if max_repeated_run >= 4 {
            penalty += 20.0;
            suspicious = true;
        }
        if digits > 0 && letters >= 3 {
            penalty += digits as f64 * 8.0;
            suspicious = true;
        }
        if letters >= 10 && lacks_common_english_shape(&lower) {
            penalty += 10.0;
            suspicious = true;
        }

        if suspicious {
            suspicious_words += 1.0;
        }
    }

    if word_count >= 4.0 {
        let suspicious_ratio = suspicious_words / word_count;
        if suspicious_ratio > 0.35 {
            penalty += suspicious_ratio * 180.0;
        }
    }

    penalty
}

fn max_ascii_consonant_run(text: &str) -> usize {
    let mut max_run = 0;
    let mut current = 0;
    for ch in text.chars() {
        if ch.is_ascii_alphabetic() && !matches!(ch, 'a' | 'e' | 'i' | 'o' | 'u') {
            current += 1;
            max_run = max_run.max(current);
        } else {
            current = 0;
        }
    }
    max_run
}

fn max_repeated_char_run(text: &str) -> usize {
    let mut previous: Option<char> = None;
    let mut max_run = 0;
    let mut current = 0;
    for ch in text.chars() {
        if Some(ch) == previous {
            current += 1;
        } else {
            current = 1;
            previous = Some(ch);
        }
        max_run = max_run.max(current);
    }
    max_run
}

fn lacks_common_english_shape(word: &str) -> bool {
    const COMMON_PATTERNS: [&str; 24] = [
        "th", "he", "in", "er", "an", "re", "on", "at", "en", "nd", "ti", "es", "or", "te", "of",
        "ed", "is", "it", "al", "ar", "st", "ng", "ion", "ing",
    ];
    !COMMON_PATTERNS.iter().any(|pattern| word.contains(pattern))
}

fn looks_like_readable_english(text: &str) -> bool {
    const COMMON_WORDS: [&str; 96] = [
        "a",
        "about",
        "after",
        "all",
        "also",
        "an",
        "and",
        "any",
        "are",
        "as",
        "at",
        "be",
        "been",
        "but",
        "by",
        "can",
        "data",
        "described",
        "for",
        "from",
        "has",
        "have",
        "in",
        "into",
        "is",
        "it",
        "known",
        "library",
        "makes",
        "more",
        "not",
        "of",
        "often",
        "on",
        "or",
        "query",
        "server",
        "state",
        "that",
        "the",
        "their",
        "there",
        "this",
        "to",
        "updating",
        "vue",
        "was",
        "web",
        "were",
        "which",
        "with",
        "your",
        "you",
        "application",
        "applications",
        "breeze",
        "caching",
        "fetching",
        "formerly",
        "missing",
        "synchronizing",
        "technical",
        "terms",
        "use",
        "using",
        "when",
        "where",
        "will",
        "would",
        "get",
        "set",
        "new",
        "old",
        "true",
        "false",
        "value",
        "values",
        "type",
        "types",
        "function",
        "component",
        "components",
        "framework",
        "latest",
        "docs",
        "guide",
        "overview",
        "learn",
        "start",
        "getting",
        "example",
        "examples",
        "option",
        "options",
        "return",
        "returns",
    ];

    let mut word_count = 0usize;
    let mut common_count = 0usize;

    for raw_word in text.split(|ch: char| !ch.is_ascii_alphabetic() && ch != '\'') {
        let word = raw_word.trim_matches('\'').to_ascii_lowercase();
        if word.len() < 2 {
            continue;
        }

        word_count += 1;
        if COMMON_WORDS.contains(&word.as_str()) {
            common_count += 1;
        }
    }

    if word_count < 6 {
        return false;
    }

    let common_ratio = common_count as f64 / word_count as f64;
    common_count >= 4 || (common_count >= 3 && common_ratio >= 0.12)
}

fn should_retry_transformed_image(result: &OcrRecognizeResult, score: f64) -> bool {
    if result.full_text.trim().chars().count() < 20 {
        return false;
    }

    if is_high_confidence_mixed_readable_result(result) {
        return false;
    }

    let language = OcrLanguage::from_label(&result.language).unwrap_or(OcrLanguage::English);
    let breakdown = score_ocr_result_breakdown(result, language);
    score < 260.0
        || result.confidence.is_some_and(|value| value < 72.0)
        || breakdown.garbage_penalty + breakdown.latin_gibberish_penalty > 160.0
        || breakdown.script_mismatch_penalty > 180.0
}

fn should_try_fallback_language_candidates(result: &OcrRecognizeResult, score: f64) -> bool {
    if result.full_text.trim().chars().count() < 20 {
        return false;
    }

    if is_high_confidence_mixed_readable_result(result) {
        return false;
    }

    let language = OcrLanguage::from_label(&result.language).unwrap_or(OcrLanguage::English);
    let breakdown = score_ocr_result_breakdown(result, language);
    score < 180.0
        || result.confidence.is_some_and(|value| value < 65.0)
        || breakdown.garbage_penalty + breakdown.latin_gibberish_penalty > 220.0
        || breakdown.script_mismatch_penalty > 240.0
}

fn is_final_ocr_result_low_quality(result: &OcrRecognizeResult, score: f64) -> bool {
    let char_count = result
        .full_text
        .trim()
        .chars()
        .filter(|ch| !ch.is_whitespace())
        .count();
    if char_count < 48 {
        return false;
    }

    let language = OcrLanguage::from_label(&result.language).unwrap_or(OcrLanguage::English);
    let breakdown = score_ocr_result_breakdown(result, language);
    let quality_penalty = breakdown.garbage_penalty
        + breakdown.script_mismatch_penalty
        + breakdown.latin_gibberish_penalty;

    if language == OcrLanguage::English {
        let readable_english = looks_like_readable_english(&result.full_text);
        return score < 90.0
            || breakdown.latin_gibberish_penalty > 180.0
            || (score < 180.0 && quality_penalty > 120.0 && !readable_english)
            || (result.confidence.is_some_and(|value| value < 45.0)
                && score < 140.0
                && !readable_english);
    }

    if is_high_confidence_mixed_readable_result(result) {
        return false;
    }

    score < 90.0 || (score < 180.0 && quality_penalty > 180.0)
}

fn is_high_confidence_mixed_readable_result(result: &OcrRecognizeResult) -> bool {
    let language = OcrLanguage::from_label(&result.language).unwrap_or(OcrLanguage::English);
    if !matches!(
        language,
        OcrLanguage::ChineseSimplified | OcrLanguage::ChineseTraditional
    ) {
        return false;
    }
    if result.confidence.is_none_or(|value| value < 86.0) {
        return false;
    }

    let stats = script_stats(&result.full_text);
    let has_cjk = stats.cjk_count >= 2;
    let readable_english = looks_like_readable_english(&result.full_text);
    if !has_cjk && !readable_english {
        return false;
    }

    let breakdown = score_ocr_result_breakdown(result, language);
    breakdown.garbage_penalty + breakdown.latin_gibberish_penalty < 90.0
}

fn build_rapidocr_attempts(image_path: &Path, language: OcrLanguage) -> Vec<SidecarAttempt> {
    let image_arg = OsString::from(image_path);
    let mut attempts = Vec::new();

    if let Ok(template) = env::var("SNIPPETS_RAPIDOCR_ARGS") {
        let args = parse_args_template(&template, image_path);
        if !args.is_empty() {
            attempts.push(SidecarAttempt {
                label: "env-template",
                args,
            });
        }
    }

    attempts.extend([
        SidecarAttempt {
            label: "RapidOCR-json --image_path",
            args: vec![
                "--models=models".into(),
                "--det=ch_PP-OCRv4_det_infer.onnx".into(),
                "--cls=ch_ppocr_mobile_v2.0_cls_infer.onnx".into(),
                OsString::from(format!("--rec={}", language.rapidocr_rec_model())),
                OsString::from(format!("--keys={}", language.rapidocr_keys())),
                OsString::from(format!("--image_path={}", image_path.to_string_lossy())),
                "--ensureAscii=1".into(),
            ],
        },
        SidecarAttempt {
            label: "--image --output-format json",
            args: vec![
                "--image".into(),
                image_arg.clone(),
                "--output-format".into(),
                "json".into(),
            ],
        },
        SidecarAttempt {
            label: "--image --format json",
            args: vec![
                "--image".into(),
                image_arg.clone(),
                "--format".into(),
                "json".into(),
            ],
        },
        SidecarAttempt {
            label: "--image --json",
            args: vec!["--image".into(), image_arg.clone(), "--json".into()],
        },
        SidecarAttempt {
            label: "--image",
            args: vec!["--image".into(), image_arg.clone()],
        },
        SidecarAttempt {
            label: "--image_path split",
            args: vec!["--image_path".into(), image_arg.clone()],
        },
        SidecarAttempt {
            label: "--img_path",
            args: vec!["--img_path".into(), image_arg.clone()],
        },
        SidecarAttempt {
            label: "-img --json",
            args: vec!["-img".into(), image_arg.clone(), "--json".into()],
        },
        SidecarAttempt {
            label: "-img",
            args: vec!["-img".into(), image_arg.clone()],
        },
        SidecarAttempt {
            label: "positional",
            args: vec![image_arg],
        },
    ]);

    attempts
}

fn parse_args_template(template: &str, image_path: &Path) -> Vec<OsString> {
    let image = image_path.to_string_lossy();
    split_command_args(template)
        .into_iter()
        .map(|arg| OsString::from(arg.replace("{image}", &image)))
        .collect()
}

fn split_command_args(input: &str) -> Vec<String> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;

    for ch in input.chars() {
        if escaped {
            current.push(ch);
            escaped = false;
            continue;
        }

        if ch == '\\' {
            escaped = true;
            continue;
        }

        match quote {
            Some(q) if ch == q => quote = None,
            Some(_) => current.push(ch),
            None if ch == '"' || ch == '\'' => quote = Some(ch),
            None if ch.is_whitespace() => {
                if !current.is_empty() {
                    args.push(std::mem::take(&mut current));
                }
            }
            None => current.push(ch),
        }
    }

    if !current.is_empty() {
        args.push(current);
    }

    args
}

fn run_sidecar_attempt(
    sidecar: &Path,
    attempt: &SidecarAttempt,
    run: &OcrRun,
) -> Result<String, String> {
    let mut command = Command::new(sidecar);
    command
        .args(&attempt.args)
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped());
    if let Some(dir) = sidecar.parent() {
        command.current_dir(dir);
    }
    let mut child = command
        .spawn()
        .map_err(|error| format!("启动失败: {}", error))?;
    let mut stdout = child.stdout.take().expect("piped stdout");
    // Drain the pipe while polling so large OCR results cannot deadlock the process.
    let reader = thread::spawn(move || {
        let mut bytes = Vec::new();
        stdout.read_to_end(&mut bytes).map(|_| bytes)
    });
    let status = loop {
        if let Err(error) = run.check() {
            break Err(error);
        }
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status),
            Ok(None) => thread::sleep(Duration::from_millis(35)),
            Err(error) => break Err(format!("读取 OCR 进程状态失败: {}", error)),
        }
    };
    if status.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    let bytes = reader
        .join()
        .map_err(|_| "读取 OCR 结果失败")?
        .map_err(|error| format!("读取 OCR 结果失败: {}", error))?;
    let status = status?;
    if !status.success() {
        return Err(format!("退出码 {:?}", status.code()));
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

fn looks_like_cli_help(output: &str) -> bool {
    let lower = output.to_ascii_lowercase();
    lower.contains("usage:")
        || lower.contains("options:")
        || lower.contains("required arguments")
        || (lower.contains("rapidocr") && lower.contains("--help"))
}

fn parse_rapidocr_output(stdout: &str) -> Result<OcrRecognizeResult, String> {
    if let Some(value) = extract_json_value(stdout) {
        if let Some(code) = value.get("code").and_then(Value::as_i64) {
            match code {
                100 => {}
                101 => return Ok(parse_rapidocr_json(&Value::Null)),
                other => return Err(format!("RapidOCR 返回错误码 {}", other)),
            }
        }
        return Ok(parse_rapidocr_json(&value));
    }
    if looks_like_cli_help(stdout) {
        return Err("RapidOCR 返回了命令帮助".into());
    }

    Ok(OcrRecognizeResult {
        full_text: stdout.to_string(),
        text: stdout.to_string(),
        confidence: None,
        blocks: Vec::new(),
        engine: "rapidocr".to_string(),
        language: "unknown".to_string(),
    })
}

fn extract_json_value(stdout: &str) -> Option<Value> {
    if let Ok(value) = serde_json::from_str::<Value>(stdout) {
        return Some(value);
    }

    for line in stdout.lines().rev() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        if let Ok(value) = serde_json::from_str::<Value>(trimmed) {
            return Some(value);
        }
    }

    // Some sidecars prefix pretty-printed JSON with diagnostics. Stream exactly
    // one object from a candidate line; scanning every pair of braces is quadratic.
    for (index, _) in stdout
        .match_indices(['{', '['])
        .filter(|(i, _)| *i == 0 || stdout.as_bytes()[i - 1] == b'\n')
        .take(16)
    {
        if let Some(Ok(value)) = serde_json::Deserializer::from_str(&stdout[index..])
            .into_iter::<Value>()
            .next()
        {
            return Some(value);
        }
    }

    None
}

fn parse_rapidocr_json(value: &Value) -> OcrRecognizeResult {
    let blocks = parse_blocks(value);
    let text_from_blocks = blocks
        .iter()
        .map(|block| block.text.as_str())
        .filter(|text| !text.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    let full_text = find_text_value(value)
        .filter(|text| !text.trim().is_empty())
        .unwrap_or(text_from_blocks);
    let confidence = find_confidence_value(value).or_else(|| average_confidence(&blocks));

    OcrRecognizeResult {
        full_text: full_text.clone(),
        text: full_text,
        confidence,
        blocks,
        engine: "rapidocr".to_string(),
        language: "unknown".to_string(),
    }
}

fn parse_blocks(value: &Value) -> Vec<OcrTextBlock> {
    let mut blocks = Vec::new();
    collect_blocks(value, &mut blocks);
    blocks
}

fn collect_blocks(value: &Value, blocks: &mut Vec<OcrTextBlock>) {
    match value {
        Value::Array(items) => {
            if let Some(block) = parse_tuple_block(items) {
                blocks.push(block);
                return;
            }
            for item in items {
                collect_blocks(item, blocks);
            }
        }
        Value::Object(map) => {
            if collect_split_rapidocr_arrays(value, blocks) {
                return;
            }

            let before = blocks.len();
            for key in [
                "blocks",
                "results",
                "result",
                "data",
                "ocr",
                "ocr_result",
                "ocrResult",
                "res",
                "items",
                "lines",
            ] {
                if let Some(nested) = map.get(key) {
                    collect_blocks(nested, blocks);
                    if blocks.len() > before {
                        return;
                    }
                }
            }
            if let Some(block) = parse_single_block(value) {
                blocks.push(block);
            }
        }
        _ => {}
    }
}

fn collect_split_rapidocr_arrays(value: &Value, blocks: &mut Vec<OcrTextBlock>) -> bool {
    let Some(texts) = get_first_array(value, &["rec_texts", "texts", "txts"]) else {
        return false;
    };
    let boxes = get_first_array(
        value,
        &["dt_boxes", "dt_polys", "boxes", "rec_boxes", "polys"],
    );
    let scores = get_first_array(value, &["rec_scores", "scores", "confs", "confidences"]);

    for (index, text_value) in texts.iter().enumerate() {
        let Some(text) = text_value.as_str().filter(|s| !s.trim().is_empty()) else {
            continue;
        };
        let rect = boxes
            .and_then(|items| items.get(index))
            .and_then(parse_rect_value)
            .unwrap_or((0.0, 0.0, 0.0, 0.0));
        let confidence = scores
            .and_then(|items| items.get(index))
            .and_then(Value::as_f64)
            .and_then(normalize_confidence);

        blocks.push(make_block(text.to_string(), rect, confidence));
    }

    true
}

fn get_first_array<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a Vec<Value>> {
    keys.iter()
        .find_map(|key| value.get(*key).and_then(Value::as_array))
}

fn parse_single_block(value: &Value) -> Option<OcrTextBlock> {
    match value {
        Value::Object(map) => {
            let text = get_string_field(
                value,
                &[
                    "text",
                    "label",
                    "rec_text",
                    "transcription",
                    "value",
                    "content",
                ],
            )?;
            if text.trim().is_empty() {
                return None;
            }

            let rect = [
                "bbox", "box", "points", "dt_box", "poly", "polygon", "position",
            ]
            .iter()
            .find_map(|key| map.get(*key).and_then(parse_rect_value))
            .or_else(|| parse_rect_value(value))
            .unwrap_or((0.0, 0.0, 0.0, 0.0));
            let confidence =
                get_number_field(value, &["confidence", "score", "prob", "rec_score", "conf"])
                    .and_then(normalize_confidence);

            Some(make_block(text, rect, confidence))
        }
        _ => None,
    }
}

fn parse_tuple_block(items: &[Value]) -> Option<OcrTextBlock> {
    let text = items
        .iter()
        .find_map(Value::as_str)
        .filter(|text| !text.trim().is_empty())?
        .to_string();
    let rect = items
        .iter()
        .find_map(parse_rect_value)
        .unwrap_or((0.0, 0.0, 0.0, 0.0));
    let confidence = items
        .iter()
        .find_map(Value::as_f64)
        .and_then(normalize_confidence);

    Some(make_block(text, rect, confidence))
}

fn make_block(text: String, rect: (f64, f64, f64, f64), confidence: Option<f64>) -> OcrTextBlock {
    let (_, _, _, height) = rect;
    OcrTextBlock {
        text,
        x: rect.0,
        y: rect.1,
        width: rect.2,
        height: rect.3,
        font_size: height.max(16.0) * 0.75,
        line_height: height.max(16.0),
        angle: 0.0,
        confidence,
    }
}

fn parse_rect_value(value: &Value) -> Option<(f64, f64, f64, f64)> {
    match value {
        Value::Object(map) => {
            if let (Some(x), Some(y), Some(width), Some(height)) = (
                map.get("x").and_then(Value::as_f64),
                map.get("y").and_then(Value::as_f64),
                map.get("width").and_then(Value::as_f64),
                map.get("height").and_then(Value::as_f64),
            ) {
                return Some((x, y, width.max(0.0), height.max(0.0)));
            }

            if let (Some(left), Some(top), Some(right), Some(bottom)) = (
                map.get("left").and_then(Value::as_f64),
                map.get("top").and_then(Value::as_f64),
                map.get("right").and_then(Value::as_f64),
                map.get("bottom").and_then(Value::as_f64),
            ) {
                return Some((left, top, (right - left).max(0.0), (bottom - top).max(0.0)));
            }

            if let (Some(x0), Some(y0), Some(x1), Some(y1)) = (
                map.get("x0").and_then(Value::as_f64),
                map.get("y0").and_then(Value::as_f64),
                map.get("x1").and_then(Value::as_f64),
                map.get("y1").and_then(Value::as_f64),
            ) {
                return Some((x0, y0, (x1 - x0).max(0.0), (y1 - y0).max(0.0)));
            }

            ["bbox", "box", "points", "poly", "polygon"]
                .iter()
                .find_map(|key| map.get(*key).and_then(parse_rect_value))
        }
        Value::Array(array) => parse_rect_array(array),
        _ => None,
    }
}

fn parse_rect_array(array: &[Value]) -> Option<(f64, f64, f64, f64)> {
    if array.len() >= 4 && array.iter().take(4).all(Value::is_number) {
        let x0 = array[0].as_f64().unwrap_or(0.0);
        let y0 = array[1].as_f64().unwrap_or(0.0);
        let x1 = array[2].as_f64().unwrap_or(x0);
        let y1 = array[3].as_f64().unwrap_or(y0);
        return Some((x0, y0, (x1 - x0).max(0.0), (y1 - y0).max(0.0)));
    }

    let points = array
        .iter()
        .filter_map(|point| {
            let point = point.as_array()?;
            if point.len() < 2 {
                return None;
            }
            Some((
                point[0].as_f64().unwrap_or(0.0),
                point[1].as_f64().unwrap_or(0.0),
            ))
        })
        .collect::<Vec<_>>();

    if points.is_empty() {
        return None;
    }

    let min_x = points.iter().map(|p| p.0).fold(f64::INFINITY, f64::min);
    let min_y = points.iter().map(|p| p.1).fold(f64::INFINITY, f64::min);
    let max_x = points.iter().map(|p| p.0).fold(f64::NEG_INFINITY, f64::max);
    let max_y = points.iter().map(|p| p.1).fold(f64::NEG_INFINITY, f64::max);

    Some((
        min_x,
        min_y,
        (max_x - min_x).max(0.0),
        (max_y - min_y).max(0.0),
    ))
}

fn get_string_field(value: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|key| value.get(*key).and_then(Value::as_str))
        .map(ToString::to_string)
}

fn get_number_field(value: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter()
        .find_map(|key| value.get(*key).and_then(Value::as_f64))
}

fn find_text_value(value: &Value) -> Option<String> {
    match value {
        Value::Object(map) => {
            for key in ["full_text", "fullText", "text", "txt"] {
                if let Some(text) = map.get(key).and_then(Value::as_str) {
                    return Some(text.to_string());
                }
            }

            if let Some(texts) = get_first_array(value, &["rec_texts", "texts", "txts"]) {
                let text = texts
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|text| !text.trim().is_empty())
                    .collect::<Vec<_>>()
                    .join("\n");
                if !text.is_empty() {
                    return Some(text);
                }
            }

            for key in ["result", "data", "ocr_result", "ocrResult"] {
                if let Some(text) = map.get(key).and_then(find_text_value) {
                    return Some(text);
                }
            }
            None
        }
        _ => None,
    }
}

fn find_confidence_value(value: &Value) -> Option<f64> {
    get_number_field(value, &["confidence", "score", "prob", "rec_score", "conf"])
        .and_then(normalize_confidence)
}

fn normalize_confidence(confidence: f64) -> Option<f64> {
    if (0.0..=1.0).contains(&confidence) {
        Some(confidence * 100.0)
    } else if (1.0..=100.0).contains(&confidence) {
        Some(confidence)
    } else {
        None
    }
}

fn average_confidence(blocks: &[OcrTextBlock]) -> Option<f64> {
    let (sum, count) = blocks
        .iter()
        .filter_map(|block| block.confidence)
        .fold((0.0, 0), |(sum, count), score| (sum + score, count + 1));
    (count > 0).then(|| sum / f64::from(count))
}
